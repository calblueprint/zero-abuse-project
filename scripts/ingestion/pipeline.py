"""Callable URL/source ingestion. Infrastructure errors before a run raise normally."""

import logging
import signal
from contextlib import ExitStack, contextmanager
from dataclasses import replace
from datetime import datetime, timezone

from scripts.intelligence.embeddings import Embedder, EmbeddingError, SimilaritySettings
from scripts.intelligence.extractor import (
    DEFAULT_MODEL, ExtractionError, client_from_environment, extract_intelligence,
)
from scripts.intelligence.matcher import MatchError, classify_match
from scripts.intelligence.merger import MergeError, merge_item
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
            client = client_from_environment()
            stack.callback(client.client.close)
        yield source, repository, client


def _failure(url: str, stage: str, exc: Exception) -> PageOutcome:
    # Keep provider/database exception details (which may include credentials or
    # article contents) out of summaries. Logs retain the traceback for diagnosis.
    logger.debug("Page failed at %s", stage, exc_info=True)
    expected = (ExtractionError, EmbeddingError, MatchError, MergeError)
    message = str(exc) if isinstance(exc, expected) else type(exc).__name__
    return PageOutcome(url, "failed", stage, message)


def _already_saved(url: str, stage: str) -> PageOutcome:
    # Another worker stored the same URL and content between our check and write.
    return PageOutcome(url, "skipped", stage, "Article already saved.", action="unchanged")


DEFAULT_SIMILARITY = SimilaritySettings()


def _cached_outcome(
    url: str, fingerprint: str, configuration: str, repository: Repository,
) -> PageOutcome | None:
    """The earlier decision for the same content and configuration, if it still holds."""
    cached = repository.get_processed_page(url)
    if (
        cached is None
        or cached.content_hash != fingerprint
        or cached.assessment_key != configuration
    ):
        return None
    if cached.relevance == "irrelevant":
        return PageOutcome(url, "irrelevant", "cache_check", cached.relevance_reason)
    # A relevant decision is reusable only while its saved item exists.
    if repository.article_exists(url):
        return PageOutcome(url, "skipped", "cache_check", "Unchanged article already processed.")
    return None


def process_article(
    article: Article, source_id: str, *, repository: Repository, client,
    model: str = DEFAULT_MODEL, screening_model: str | None = None,
    embedder: Embedder | None = None, similarity: SimilaritySettings = DEFAULT_SIMILARITY,
) -> PageOutcome:
    """Return one outcome; a bad article cannot abort the surrounding batch.

    A relevant article is matched against existing items: it is merged into the
    item reporting the same development, or becomes a new item when there is no
    match or the match is uncertain. ``embedder`` defaults to the extraction
    client's OpenAI-compatible connection.
    """
    url = str(article.url)
    stage = "cache_check"
    try:
        fingerprint = article_hash(article)
        configuration = assessment_key(model, screening_model)
        cached = _cached_outcome(url, fingerprint, configuration, repository)
        if cached is not None:
            return cached
        stage = "duplicate_check"
        existing = repository.find_existing_article(article)
        if existing.kind == "unchanged":
            return PageOutcome(
                url, "skipped", stage, "Article already saved with the same content.",
                existing.item_id, "unchanged",
            )
        if existing.kind == "duplicate_content":
            # The same text at another address needs no model call: link it.
            stage = "save"
            article_id = repository.record_article(
                source_id, article, item_id=existing.item_id, copy_from=existing.article_id,
                match_status="duplicate_content" if existing.item_id else "pending_review",
            )
            if article_id is None:
                return _already_saved(url, stage)
            return PageOutcome(url, "saved", stage, item_id=existing.item_id, action="linked_source")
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
        if existing.kind == "new" and repository.article_exists(url):
            # An item saved before articles were tracked: leave it as it is.
            outcome = PageOutcome(url, "skipped", "save", "Article already saved.")
        else:
            if embedder is None:
                embedder = Embedder(client.client)

            def merge_into(item_id: str, match_status: str, **match_details) -> PageOutcome:
                """Merge, re-embed, and attach the article."""
                nonlocal stage
                stage = "merge"
                merged = merge_item(
                    repository.get_item(item_id), result, client, model,
                    updated_source=match_status == "source_updated",
                )
                stage = "embedding"
                item_embeddings = embedder.embed_intelligence(merged)
                stage = "save"
                if repository.update_item(
                    item_id, source_id, result, merged, match_status=match_status,
                    embeddings=item_embeddings, **match_details,
                ) is None:
                    return _already_saved(url, stage)
                action = "updated_item" if match_status == "source_updated" else "matched_item"
                return PageOutcome(url, "saved", stage, item_id=item_id, action=action)

            # Matching gets its own bounded window after the assessment's.
            with _assessment_deadline():
                if existing.kind == "source_updated":
                    # Changed content at an attached URL belongs to that URL's item.
                    assert existing.item_id is not None
                    outcome = merge_into(existing.item_id, "source_updated")
                else:
                    stage = "embedding"
                    embeddings = embedder.embed_intelligence(result.intelligence)
                    stage = "similarity_search"
                    similar = repository.find_similar_items(embeddings, similarity)
                    stage = "match"
                    candidates = repository.get_candidate_items([item.item_id for item in similar])
                    match = classify_match(result, candidates, client=client, model=model)
                    details = {"candidates": similar, "reasoning": match.reasoning}
                    if match.decision == "match_found":
                        assert match.item_id is not None
                        outcome = merge_into(match.item_id, "matched", **details)
                    else:
                        stage = "save"
                        # Nothing in the app reviews uncertain matches yet, so an
                        # uncertain article becomes its own item rather than being
                        # held back unseen. Its record keeps the suggested item.
                        uncertain = match.decision == "uncertain"
                        # The article's own embeddings become the new item's embeddings.
                        item_id = repository.save_intelligence(
                            source_id, result, embeddings=embeddings, **details,
                            suggested_item_id=match.item_id if uncertain else None,
                        )
                        if item_id is None:
                            outcome = _already_saved(url, stage)
                        else:
                            outcome = PageOutcome(
                                url, "saved", stage,
                                "Saved as a new item: the match was uncertain." if uncertain else None,
                                item_id=item_id, action="created_item",
                            )
                    outcome = replace(outcome, match_decision=match.decision)
        # The write has already committed. A cache failure must not misreport it
        # as failed; the next run can retry the assessment.
        try:
            repository.record_processing(url, processed)
        except Exception:
            logger.debug("Could not cache saved article assessment", exc_info=True)
            outcome = replace(
                outcome,
                message="Processing cache write failed; next run may reassess this article.",
            )
        return outcome
    except _PageAssessmentTimedOut:
        return PageOutcome(
            url, "failed", stage,
            f"Model assessment exceeded {PAGE_ASSESSMENT_TIMEOUT_SECONDS:g}s; will retry if rediscovered.",
        )
    except Exception as exc:
        return _failure(url, stage, exc)


def ingest_url(
    article_url: str, source_id: str, *, repository: Repository | None = None,
    client=None, model: str = DEFAULT_MODEL, screening_model: str | None = None,
    embedder: Embedder | None = None, similarity: SimilaritySettings = DEFAULT_SIMILARITY,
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
                    screening_model=screening_model, embedder=embedder, similarity=similarity,
                ))
        except Exception as exc:
            summary.pages.append(_failure(url, stage, exc))
        return summary


def _collect(source, repository: Repository, max_articles: int, request_delay: float) -> CrawlResult:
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
    ][:max_articles]
    # Tells an empty run apart: nothing announced, or nothing new among what was.
    result.diagnostics.append({
        "event": "collection", "method": source.collection_method,
        "announced": len(candidates), "new": len(new),
    })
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
    source_id: str, *, max_articles: int = 20, max_pages: int = 100, max_depth: int = 2,
    request_delay: float = 1.0, article_filter=None, follow_filter=None,
    repository: Repository | None = None, client=None, model: str = DEFAULT_MODEL,
    screening_model: str | None = None, embedder: Embedder | None = None,
    similarity: SimilaritySettings = DEFAULT_SIMILARITY,
    diagnostics: bool = False,
) -> IngestionSummary:
    """Collect a source by its ``collection_method``, then process each article independently.

    ``crawl`` (the default) walks the site from ``base_url``; ``feed``, ``sitemap``
    and ``api`` read ``collection_url``. Every method takes at most ``max_articles``
    new or changed articles, the ones that need a model call; a crawl also stops
    after requesting ``max_pages`` pages of any kind.
    Invalid crawl options raise before requests start. After a crawl returns,
    the timestamp and outcome are recorded together, including partial failures.
    Caller-supplied database and extraction clients remain open.
    """
    with _resources(source_id, repository, client, model, screening_model) as (source, repository, client):
        if source.collection_method != "crawl":
            crawled = _collect(source, repository, max_articles, request_delay)
        elif not source.base_url:
            raise ValueError("Source has no base_url.")
        else:
            configuration = assessment_key(model, screening_model)

            def is_new(article: Article) -> bool:
                """Whether process_article() would need a model call for this article."""
                try:
                    if _cached_outcome(
                        str(article.url), article_hash(article), configuration, repository,
                    ) is not None:
                        return False
                    return repository.find_existing_article(article).kind in {"new", "source_updated"}
                except Exception:
                    # process_article() reports the failure for this page.
                    logger.debug("Could not check for an earlier assessment", exc_info=True)
                    return True

            crawled = crawl_site(
                source.base_url, max_articles=max_articles, max_pages=max_pages,
                max_depth=max_depth, is_new_article=is_new,
                request_delay=request_delay, article_filter=article_filter,
                follow_filter=follow_filter, include_seed=False,
                diagnostics=diagnostics,
            )
        summary = IngestionSummary(
            source_id, visited_urls=crawled.visited_urls, diagnostics=crawled.diagnostics,
        )
        summary.pages.extend(
            PageOutcome(failure.url, "failed", failure.stage, failure.message)
            for failure in crawled.failures
        )
        for article in crawled.pages:
            summary.pages.append(process_article(
                article, source_id, repository=repository, client=client, model=model,
                screening_model=screening_model, embedder=embedder, similarity=similarity,
            ))
        try:
            summary.last_crawled_at_updated = repository.record_crawl_outcome(
                source_id, datetime.now(timezone.utc), succeeded=summary.failed == 0,
            )
        except Exception as exc:
            summary.run_errors.append(f"Crawl outcome update failed ({type(exc).__name__}).")
        return summary
