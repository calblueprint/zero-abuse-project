"""Callable URL/source ingestion. Infrastructure errors before a run raise normally."""

import logging
import os
import signal
from contextlib import ExitStack, contextmanager
from datetime import datetime, timezone

from scripts.intelligence.extractor import ExtractionError, create_client, extract_intelligence
from scripts.intelligence.screening import screen_article
from scripts.models import Article
from scripts.scraper import FetchError, crawl_site, discover, scrape_pages, scrape_url
from scripts.scraper.crawler import normalize_url
from scripts.scraper.models import CrawlFailure, CrawlResult

from .cache import article_hash, assessment_key
from .models import IngestionSummary, PageOutcome, ProcessedPage
from .repository import PostgresRepository, Repository

logger = logging.getLogger(__name__)
PAGE_ASSESSMENT_TIMEOUT_SECONDS = 30.0


class _PageAssessmentTimedOut(BaseException):
    """Escape the model client's retry handlers; caught at the page boundary."""


@contextmanager
def _assessment_deadline():
    """Bound synchronous model work in the POSIX main-thread ingestion runner."""
    if signal.getitimer(signal.ITIMER_REAL) != (0.0, 0.0):
        raise RuntimeError("Page assessment requires an unused real-time timer.")

    def expire(_signum, _frame):
        raise _PageAssessmentTimedOut()

    previous_handler = signal.signal(signal.SIGALRM, expire)
    try:
        signal.setitimer(signal.ITIMER_REAL, PAGE_ASSESSMENT_TIMEOUT_SECONDS)
        yield
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.signal(signal.SIGALRM, previous_handler)


@contextmanager
def _resources(source_id, repository, client, model, screening_model=None):
    if not model.strip():
        raise ValueError("Model must not be blank.")
    if screening_model is not None and not screening_model.strip():
        raise ValueError("Screening model must not be blank.")
    with ExitStack() as stack:
        if repository is None:
            repository = PostgresRepository.from_environment()
            stack.callback(repository.close)
        source = repository.get_source(source_id)
        if source.is_active is False:
            raise ValueError("Source is inactive.")
        if client is None:
            client = create_client(os.getenv("OPENAI_API_KEY"))
            stack.callback(client.client.close)
        yield source, repository, client


def _failure(url: str, stage: str, exc: Exception) -> PageOutcome:
    # Keep provider/database exception details (which may include credentials or
    # article contents) out of summaries. Logs retain the traceback for diagnosis.
    logger.debug("Page failed at %s", stage, exc_info=True)
    message = str(exc) if isinstance(exc, ExtractionError) else type(exc).__name__
    return PageOutcome(url, "failed", stage, message)


def process_article(
    article: Article, source_id: str, *, repository: Repository, client,
    model: str = "openrouter/free", screening_model: str | None = None,
) -> PageOutcome:
    """Return one outcome; a bad article cannot abort the surrounding batch."""
    url = str(article.url)
    stage = "cache_check"
    try:
        fingerprint = article_hash(article)
        configuration = assessment_key(model, screening_model)
        cached = repository.get_processed_page(url)
        if (
            cached is not None
            and cached.content_hash == fingerprint
            and cached.assessment_key == configuration
        ):
            if cached.relevance == "irrelevant":
                return PageOutcome(url, "irrelevant", stage, cached.relevance_reason)
            # A relevant decision is reusable only while its saved item exists.
            if repository.article_exists(url):
                return PageOutcome(url, "skipped", stage, "Unchanged article already processed.")
        stage = "screening"
        with _assessment_deadline():
            try:
                screening = screen_article(
                    article, client=client,
                    model=screening_model if screening_model is not None else model,
                )
            except ExtractionError:
                # A failed/invalid preview must never discard potentially useful text.
                logger.debug("Screening failed; continuing to full assessment", exc_info=True)
                screening = None
            if screening is None or screening.decision != "irrelevant":
                stage = "intelligence"
                result = extract_intelligence(article, client=client, model=model)
        if screening is not None and screening.decision == "irrelevant":
            stage = "cache_save"
            repository.record_processing(url, ProcessedPage(
                fingerprint, configuration, "irrelevant", screening.reason,
            ))
            return PageOutcome(url, "irrelevant", "screening", screening.reason)
        processed = ProcessedPage(
            fingerprint, configuration, result.relevance, result.relevance_reason,
        )
        if result.relevance == "irrelevant":
            stage = "cache_save"
            repository.record_processing(url, processed)
            return PageOutcome(url, "irrelevant", "relevance", result.relevance_reason)
        stage = "save"
        item_id = repository.save_intelligence(source_id, result)
        # The item transaction has already committed. A cache failure must not
        # misreport that save as failed; the next run can retry the assessment.
        message = None
        try:
            repository.record_processing(url, processed)
        except Exception:
            logger.debug("Could not cache saved article assessment", exc_info=True)
            message = "Processing cache write failed; next run may reassess this article."
        if item_id is None:
            return PageOutcome(url, "skipped", stage, message or "Article already saved.")
        return PageOutcome(url, "saved", stage, message, item_id=item_id)
    except _PageAssessmentTimedOut:
        return PageOutcome(
            url, "failed", stage,
            f"Model assessment exceeded {PAGE_ASSESSMENT_TIMEOUT_SECONDS:g}s; will retry if rediscovered.",
        )
    except Exception as exc:
        return _failure(url, stage, exc)


def ingest_url(
    article_url: str, source_id: str, *, repository: Repository | None = None,
    client=None, model: str = "openrouter/free", screening_model: str | None = None,
) -> IngestionSummary:
    """Scrape, extract, and save one URL. Does not update the source crawl timestamp."""
    url = normalize_url(article_url)
    with _resources(source_id, repository, client, model, screening_model) as (_, repository, client):
        summary = IngestionSummary(source_id)
        stage = "scrape"
        try:
            summary.visited_urls.append(url)
            scraped = scrape_url(url)
            if scraped.page is None:
                summary.pages.append(PageOutcome(
                    scraped.url, "failed", "extract",
                    scraped.extraction_error or "No extractable content.",
                ))
            else:
                summary.pages.append(process_article(
                    scraped.page, source_id, repository=repository, client=client, model=model,
                    screening_model=screening_model,
                ))
        except Exception as exc:
            summary.pages.append(_failure(url, stage, exc))
        return summary


def _collect(source, repository: Repository, max_pages: int, request_delay: float) -> CrawlResult:
    """Read the source's feed, sitemap, or API; return only articles not processed before."""
    result = CrawlResult(seed_url=source.collection_url or "")
    try:
        candidates = discover(
            source.collection_method, source.collection_url, source.collection_config,
            request_delay=request_delay,
        )
    except FetchError as exc:
        result.failures.append(CrawlFailure(result.seed_url, "fetch", str(exc)))
        return result
    new = [
        candidate for candidate in candidates
        if repository.get_processed_page(candidate.url) is None
    ][:max_pages]
    result.visited_urls = [candidate.url for candidate in new]
    summary_only = source.content_policy == "summary_only"
    to_scrape = {}
    for candidate in new:
        # A summary-only source's pages are never requested or read.
        text = (candidate.summary or candidate.title) if summary_only else candidate.text
        if text:
            result.pages.append(Article(
                url=candidate.url, article_text=text, title=candidate.title,
                meta_description=candidate.summary, published_at=candidate.published_at,
            ))
        elif not summary_only:
            to_scrape[candidate.url] = candidate
    if to_scrape:
        scraped = scrape_pages(list(to_scrape), request_delay=request_delay)
        result.failures.extend(scraped.failures)
        for page in scraped.pages:
            announced = to_scrape.get(str(page.url))
            if announced and announced.published_at and page.published_at is None:
                page = page.model_copy(update={"published_at": announced.published_at})
            result.pages.append(page)
    return result


def ingest_source(
    source_id: str, *, max_pages: int = 20, max_depth: int = 2,
    request_delay: float = 1.0, article_filter=None, follow_filter=None,
    repository: Repository | None = None, client=None, model: str = "openrouter/free",
    screening_model: str | None = None,
) -> IngestionSummary:
    """Collect a source by its ``collection_method``, then process each article independently.

    ``crawl`` (the default) walks the site from ``base_url``; ``feed``, ``sitemap``
    and ``api`` read ``collection_url`` and take at most ``max_pages`` new articles.
    Invalid crawl options raise before requests start. After a crawl returns,
    the timestamp and outcome are recorded together, including partial failures.
    Caller-supplied database and extraction clients remain open.
    """
    with _resources(source_id, repository, client, model, screening_model) as (source, repository, client):
        if source.collection_method != "crawl":
            crawled = _collect(source, repository, max_pages, request_delay)
        elif not source.base_url:
            raise ValueError("Source has no base_url.")
        else:
            crawled = crawl_site(
                source.base_url, max_pages=max_pages, max_depth=max_depth,
                request_delay=request_delay, article_filter=article_filter,
                follow_filter=follow_filter, include_seed=False,
            )
        summary = IngestionSummary(source_id, visited_urls=crawled.visited_urls)
        summary.pages.extend(
            PageOutcome(failure.url, "failed", failure.stage, failure.message)
            for failure in crawled.failures
        )
        for article in crawled.pages:
            summary.pages.append(process_article(
                article, source_id, repository=repository, client=client, model=model,
                screening_model=screening_model,
            ))
        try:
            summary.last_crawled_at_updated = repository.record_crawl_outcome(
                source_id, datetime.now(timezone.utc), succeeded=summary.failed == 0,
            )
        except Exception as exc:
            summary.run_errors.append(f"Crawl outcome update failed ({type(exc).__name__}).")
        return summary
