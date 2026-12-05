"""Callable URL/source ingestion. Infrastructure errors before a run raise normally."""

import logging
import os
from contextlib import ExitStack, contextmanager
from dataclasses import replace
from datetime import datetime, timezone

from scripts.intelligence.embeddings import Embedder, EmbeddingError, SimilaritySettings
from scripts.intelligence.extractor import (
    ExtractionError,
    configured_model,
    create_client,
    extract_intelligence,
)
from scripts.intelligence.matcher import MatchError, classify_match
from scripts.intelligence.merger import MergeError, merge_item
from scripts.models import Article
from scripts.scraper import crawl_site, scrape_url
from scripts.scraper.crawler import normalize_url

from .models import IngestionSummary, PageOutcome
from .repository import PostgresRepository, Repository

logger = logging.getLogger(__name__)


@contextmanager
def _resources(source_id, repository, client, model):
    if not model.strip():
        raise ValueError("Model must not be blank.")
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
    expected = (ExtractionError, EmbeddingError, MatchError, MergeError)
    message = str(exc) if isinstance(exc, expected) else type(exc).__name__
    return PageOutcome(url, "failed", stage, message)


DEFAULT_SIMILARITY = SimilaritySettings()


def process_article(
    article: Article,
    source_id: str,
    *,
    repository: Repository,
    client,
    model: str | None = None,
    embedder: Embedder | None = None,
    similarity: SimilaritySettings = DEFAULT_SIMILARITY,
) -> PageOutcome:
    """Return one outcome; a bad article cannot abort the surrounding batch.

    ``embedder`` defaults to the extraction client's OpenAI-compatible connection.
    """
    model = configured_model() if model is None else model
    url = str(article.url)
    stage = "duplicate_check"
    try:
        existing = repository.find_existing_article(article)
        if existing.kind == "unchanged":
            return PageOutcome(
                url,
                "skipped",
                stage,
                "Article already saved with the same content.",
                existing.item_id,
                "unchanged",
            )
        if existing.kind == "duplicate_content":
            stage = "save"
            article_id = repository.record_article(
                source_id,
                article,
                item_id=existing.item_id,
                match_status=(
                    "duplicate_content" if existing.item_id else "pending_review"
                ),
                copy_from=existing.article_id,
            )
            if article_id is None:
                return _already_saved(url, stage)
            return PageOutcome(
                url, "saved", stage, item_id=existing.item_id, action="linked_source"
            )

        stage = "intelligence"
        result = extract_intelligence(article, client=client, model=model)
        if embedder is None:
            embedder = Embedder(client.client)

        def merge_into(item_id: str, match_status: str, **match_details) -> PageOutcome:
            """Merge, re-embed, and attach the article."""
            nonlocal stage
            stage = "merge"
            merged = merge_item(
                repository.get_item(item_id),
                result,
                client,
                model,
                updated_source=match_status == "source_updated",
            )
            stage = "embedding"
            item_embeddings = embedder.embed_intelligence(merged)
            stage = "save"
            if (
                repository.update_item(
                    item_id,
                    source_id,
                    result,
                    merged,
                    match_status=match_status,
                    embeddings=item_embeddings,
                    **match_details,
                )
                is None
            ):
                return _already_saved(url, stage)
            action = (
                "updated_item" if match_status == "source_updated" else "matched_item"
            )
            return PageOutcome(url, "saved", stage, item_id=item_id, action=action)

        if existing.kind == "source_updated":
            # Changed content at an attached URL belongs to that URL's item.
            assert existing.item_id is not None
            return merge_into(existing.item_id, "source_updated")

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
        elif match.decision == "uncertain":
            stage = "save"
            article_id = repository.record_pending(
                source_id,
                result,
                **details,
                suggested_item_id=match.item_id,
            )
            if article_id is None:
                return _already_saved(url, stage)
            outcome = PageOutcome(
                url,
                "saved",
                stage,
                "Stored for review: the match was uncertain.",
                action="pending_review",
            )
        else:
            # create a new intel item
            stage = "save"
            # The article's own embeddings become the new item's embeddings.
            item_id = repository.save_intelligence(
                source_id,
                result,
                embeddings=embeddings,
                **details,
            )
            if item_id is None:
                return _already_saved(url, stage)
            outcome = PageOutcome(
                url, "saved", stage, item_id=item_id, action="created_item"
            )
        return replace(outcome, match_decision=match.decision)
    except Exception as exc:
        return _failure(url, stage, exc)


def _already_saved(url: str, stage: str) -> PageOutcome:
    # Another worker stored the same URL and content between our check and write.
    return PageOutcome(
        url, "skipped", stage, "Article already saved.", action="unchanged"
    )


def ingest_url(
    article_url: str,
    source_id: str,
    *,
    repository: Repository | None = None,
    client=None,
    model: str | None = None,
    embedder: Embedder | None = None,
    similarity: SimilaritySettings = DEFAULT_SIMILARITY,
) -> IngestionSummary:
    """Scrape, extract, and save one URL. Does not update the source crawl timestamp.

    The page is always fetched: an already-saved URL may have changed content.
    """
    url = normalize_url(article_url)
    model = configured_model() if model is None else model
    with _resources(source_id, repository, client, model) as (_, repository, client):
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
                summary.pages.append(
                    process_article(
                        scraped.page,
                        source_id,
                        repository=repository,
                        client=client,
                        model=model,
                        embedder=embedder,
                        similarity=similarity,
                    )
                )
        except Exception as exc:
            summary.pages.append(_failure(url, stage, exc))
        return summary


def ingest_source(
    source_id: str,
    *,
    max_pages: int = 20,
    max_depth: int = 1,
    request_delay: float = 1.0,
    article_filter=None,
    follow_filter=None,
    repository: Repository | None = None,
    client=None,
    model: str | None = None,
    embedder: Embedder | None = None,
    similarity: SimilaritySettings = DEFAULT_SIMILARITY,
) -> IngestionSummary:
    """Finish a bounded crawl, then process each article independently.

    Invalid crawl options raise before requests start. After a crawl returns,
    last_crawled_at records completion of the attempt, including partial failures.
    Caller-supplied database and extraction clients remain open.
    """
    model = configured_model() if model is None else model
    with _resources(source_id, repository, client, model) as (source, repository, client):
        if not source.base_url:
            raise ValueError("Source has no base_url.")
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
            summary.pages.append(
                process_article(
                    article,
                    source_id,
                    repository=repository,
                    client=client,
                    model=model,
                    embedder=embedder,
                    similarity=similarity,
                )
            )
        try:
            repository.update_last_crawled_at(source_id, datetime.now(timezone.utc))
            summary.last_crawled_at_updated = True
        except Exception as exc:
            summary.run_errors.append(f"last_crawled_at update failed ({type(exc).__name__}).")
        return summary
