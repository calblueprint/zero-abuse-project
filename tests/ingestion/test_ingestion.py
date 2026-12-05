import copy
import json
import math
import unittest
from contextlib import contextmanager
from datetime import timezone
from types import SimpleNamespace
from unittest.mock import Mock, patch

from psycopg.pq import TransactionStatus

from scripts.ingestion import (
    PostgresRepository,
    Source,
    ingest_source,
    ingest_url,
    process_article,
)
from scripts.ingestion.dedup import DedupResult, article_identity
from scripts.intelligence.matcher import (
    NO_CANDIDATES,
    CandidateItem,
    MatchError,
    MatchResult,
)
from scripts.intelligence.merger import MergeError, StoredItem
from scripts.intelligence.embeddings import (
    EmbeddingError,
    ItemEmbeddings,
    SimilarItem,
    SimilaritySettings,
)
from scripts.intelligence.extractor import DEFAULT_MODEL, ExtractionError
from scripts.intelligence.models import ExtractionResult, Identifier, IntelligenceItem
from scripts.models import Article
from scripts.scraper.models import CrawlFailure, CrawlResult, ScrapeResult
from tests.scraper.test_scraper import FixtureSession, ROOT, article as html_article, public_dns


def article(name):
    return Article(url=f"https://example.com/news/{name}", article_text=f"Article {name}")


EMPTY_FACTS = {"people": [], "organizations": [], "key_dates": [], "identifiers": []}


def embeddings(title=(1.0, 0.0), summary=(0.0, 1.0)):
    return ItemEmbeddings(
        {"title": "Title text", "summary": "Summary text"},
        {"title": list(title), "summary": list(summary)},
    )


def extraction(page):
    return ExtractionResult(
        article=page,
        intelligence=IntelligenceItem(
            title="Reported development",
            summary="Summary",
            description="Description",
            identifying_facts=EMPTY_FACTS,
            exploitation_type=[],
            platform=["Discord", "Telegram"],
            technology=[],
            affected_population=[],
            offender_tactic=[],
            geography=[],
            intel_type=[],
            zap_program_relevance=[],
        ),
    )


class PipelineTests(unittest.TestCase):
    def setUp(self):
        self.repository = Mock()
        self.repository.get_source.return_value = Source("source-id", "https://example.com/news")
        self.repository.find_existing_article.return_value = DedupResult("new")
        self.repository.save_intelligence.return_value = "item-id"
        self.repository.find_similar_items.return_value = []
        self.repository.get_candidate_items.return_value = []
        self.client = Mock()
        self.embedder = Mock()
        self.embedder.embed_intelligence.return_value = embeddings()
        self.options = {
            "repository": self.repository,
            "client": self.client,
            "embedder": self.embedder,
        }

    @patch("scripts.ingestion.pipeline.extract_intelligence", side_effect=lambda page, **kw: extraction(page))
    @patch("scripts.ingestion.pipeline.scrape_url")
    def test_single_url_saves_without_updating_source_timestamp(self, scrape, extract):
        self.enterContext(patch.dict("os.environ", {"INTELLIGENCE_MODEL": ""}))
        page = article("a")
        scrape.return_value = ScrapeResult(str(page.url), "html", page)
        summary = ingest_url(str(page.url), "source-id", **self.options)
        self.assertEqual((summary.saved, summary.skipped, summary.failed), (1, 0, 0))
        extract.assert_called_once_with(page, client=self.client, model=DEFAULT_MODEL)
        self.repository.save_intelligence.assert_called_once()
        self.repository.update_last_crawled_at.assert_not_called()
        self.client.client.close.assert_not_called()
        self.repository.close.assert_not_called()
        self.assertEqual(summary.pages[0].item_id, "item-id")

    @patch("scripts.ingestion.pipeline.extract_intelligence")
    @patch("scripts.ingestion.pipeline.scrape_url")
    def test_unchanged_article_is_fetched_then_skipped_before_provider(
        self, scrape, extract
    ):
        # A saved URL is still fetched: only its content hash can show a change.
        page = article("a")
        scrape.return_value = ScrapeResult(str(page.url), "html", page)
        self.repository.find_existing_article.return_value = DedupResult(
            "unchanged", "item-id", "article-id"
        )
        summary = ingest_url(str(page.url), "source-id", **self.options)
        self.assertEqual(summary.skipped, 1)
        self.assertEqual(
            (summary.pages[0].action, summary.pages[0].item_id),
            ("unchanged", "item-id"),
        )
        scrape.assert_called_once()
        extract.assert_not_called()
        self.repository.find_existing_article.assert_called_once_with(page)

    @patch("scripts.ingestion.pipeline.extract_intelligence")
    def test_same_content_at_new_url_is_linked_without_provider(self, extract):
        page = article("syndicated")
        for item_id, status in [
            ("item-id", "duplicate_content"),
            (None, "pending_review"),
        ]:
            with self.subTest(item_id=item_id):
                self.repository.record_article.reset_mock()
                self.repository.find_existing_article.return_value = DedupResult(
                    "duplicate_content",
                    item_id,
                    "original-article",
                )
                outcome = process_article(page, "source-id", **self.options)
                self.assertEqual(
                    (outcome.status, outcome.action, outcome.item_id),
                    ("saved", "linked_source", item_id),
                )
                self.repository.record_article.assert_called_once_with(
                    "source-id",
                    page,
                    item_id=item_id,
                    match_status=status,
                    copy_from="original-article",
                )
        extract.assert_not_called()

    @patch("scripts.ingestion.pipeline.merge_item")
    @patch(
        "scripts.ingestion.pipeline.extract_intelligence",
        side_effect=lambda page, **kw: extraction(page),
    )
    def test_changed_content_at_saved_url_is_merged_into_its_item(self, extract, merge):
        page = article("edited")
        stored = self.stored_item("item-id")
        self.repository.get_item.return_value = stored
        merged = extraction(page).intelligence
        merge.return_value = merged
        self.embedder.embed_intelligence.return_value = embeddings(title=(0.6, 0.8))
        self.repository.find_existing_article.return_value = DedupResult(
            "source_updated", "item-id", "old-article"
        )
        self.repository.update_item.return_value = "new-article"
        outcome = process_article(page, "source-id", model="test-model", **self.options)
        self.assertEqual(
            (outcome.status, outcome.action, outcome.item_id),
            ("saved", "updated_item", "item-id"),
        )
        merge.assert_called_once_with(
            stored, extraction(page), self.client, "test-model", updated_source=True
        )
        # Only the merged item is embedded; the URL already belongs to the item.
        self.embedder.embed_intelligence.assert_called_once_with(merged)
        self.repository.update_item.assert_called_once_with(
            "item-id",
            "source-id",
            extraction(page),
            merged,
            match_status="source_updated",
            embeddings=embeddings(title=(0.6, 0.8)),
        )
        self.repository.find_similar_items.assert_not_called()
        self.repository.save_intelligence.assert_not_called()

    @staticmethod
    def stored_item(item_id):
        return StoredItem(item_id, "Coach arrested", "Summary", None, None, {})

    def classified(self, classify, decision, item_id=None):
        self.repository.find_similar_items.return_value = [
            SimilarItem("arrest-item", 0.8, {"facts": 0.8})
        ]
        details = [
            CandidateItem("arrest-item", "Coach arrested", "Summary", None, None, None)
        ]
        self.repository.get_candidate_items.return_value = details
        classify.return_value = MatchResult(
            decision, f"Reasoning for {decision}.", item_id
        )

    @patch("scripts.ingestion.pipeline.merge_item")
    @patch("scripts.ingestion.pipeline.classify_match")
    @patch(
        "scripts.ingestion.pipeline.extract_intelligence",
        side_effect=lambda page, **kw: extraction(page),
    )
    def test_match_found_merges_the_article_into_the_matched_item(
        self, extract, classify, merge
    ):
        page = article("conviction")
        self.classified(classify, "match_found", "arrest-item")
        stored = self.stored_item("arrest-item")
        self.repository.get_item.return_value = stored
        merged = extraction(page).intelligence
        merge.return_value = merged
        self.repository.update_item.return_value = "new-article"
        outcome = process_article(page, "source-id", **self.options)
        self.assertEqual(
            (outcome.status, outcome.action, outcome.item_id, outcome.match_decision),
            ("saved", "matched_item", "arrest-item", "match_found"),
        )
        self.repository.get_item.assert_called_once_with("arrest-item")
        merge.assert_called_once_with(
            stored, extraction(page), self.client, DEFAULT_MODEL, updated_source=False
        )
        self.repository.update_item.assert_called_once_with(
            "arrest-item",
            "source-id",
            extraction(page),
            merged,
            match_status="matched",
            embeddings=embeddings(),
            candidates=self.repository.find_similar_items.return_value,
            reasoning="Reasoning for match_found.",
        )
        self.repository.save_intelligence.assert_not_called()
        self.repository.record_pending.assert_not_called()

    @patch("scripts.ingestion.pipeline.classify_match")
    @patch(
        "scripts.ingestion.pipeline.extract_intelligence",
        side_effect=lambda page, **kw: extraction(page),
    )
    def test_uncertain_match_is_stored_for_review_without_an_item(
        self, extract, classify
    ):
        page = article("maybe")
        self.classified(classify, "uncertain", "arrest-item")
        self.repository.record_pending.return_value = "pending-article"
        outcome = process_article(page, "source-id", **self.options)
        self.assertEqual(
            (outcome.status, outcome.action, outcome.item_id, outcome.match_decision),
            ("saved", "pending_review", None, "uncertain"),
        )
        self.repository.record_pending.assert_called_once_with(
            "source-id",
            extraction(page),
            candidates=self.repository.find_similar_items.return_value,
            reasoning="Reasoning for uncertain.",
            suggested_item_id="arrest-item",
        )
        self.repository.save_intelligence.assert_not_called()
        self.repository.update_item.assert_not_called()

    @patch("scripts.ingestion.pipeline.classify_match")
    @patch(
        "scripts.ingestion.pipeline.extract_intelligence",
        side_effect=lambda page, **kw: extraction(page),
    )
    def test_no_match_creates_a_new_item_with_the_articles_embeddings(
        self, extract, classify
    ):
        page = article("different-case")
        self.classified(classify, "no_match")
        outcome = process_article(page, "source-id", **self.options)
        self.assertEqual(
            (outcome.action, outcome.item_id, outcome.match_decision),
            ("created_item", "item-id", "no_match"),
        )
        self.repository.save_intelligence.assert_called_once_with(
            "source-id",
            extraction(page),
            embeddings=embeddings(),
            candidates=self.repository.find_similar_items.return_value,
            reasoning="Reasoning for no_match.",
        )

    @patch(
        "scripts.ingestion.pipeline.merge_item",
        side_effect=MergeError("Model output failed validation for: summary."),
    )
    @patch("scripts.ingestion.pipeline.classify_match")
    @patch(
        "scripts.ingestion.pipeline.extract_intelligence",
        side_effect=lambda page, **kw: extraction(page),
    )
    def test_merge_failure_is_isolated_and_nothing_is_saved(
        self, extract, classify, merge
    ):
        self.classified(classify, "match_found", "arrest-item")
        outcome = process_article(article("a"), "source-id", **self.options)
        self.assertEqual((outcome.status, outcome.stage), ("failed", "merge"))
        self.assertIn("summary", outcome.message)
        self.repository.update_item.assert_not_called()

    @patch("scripts.ingestion.pipeline.crawl_site")
    @patch("scripts.ingestion.pipeline.classify_match")
    @patch(
        "scripts.ingestion.pipeline.extract_intelligence",
        side_effect=lambda page, **kw: extraction(page),
    )
    def test_summary_counts_pending_reviews_among_saved_pages(
        self, extract, classify, crawl
    ):
        crawl.return_value = CrawlResult(
            "https://example.com/news", pages=[article("a")]
        )
        self.classified(classify, "uncertain")
        summary = ingest_source("source-id", **self.options)
        self.assertEqual((summary.saved, summary.pending_review), (1, 1))
        self.assertEqual(summary.to_dict()["pending_review"], 1)

    @patch(
        "scripts.ingestion.pipeline.extract_intelligence",
        side_effect=lambda page, **kw: extraction(page),
    )
    def test_new_article_is_embedded_searched_and_saved_with_candidates(self, extract):
        page = article("new")
        candidates = [SimilarItem("similar-item", 0.81, {"title": 0.81})]
        self.repository.find_similar_items.return_value = candidates
        settings = SimilaritySettings(min_similarity=0.6)
        outcome = process_article(
            page, "source-id", similarity=settings, **self.options
        )
        self.assertEqual((outcome.status, outcome.action), ("saved", "created_item"))
        self.embedder.embed_intelligence.assert_called_once_with(
            extraction(page).intelligence
        )
        self.repository.find_similar_items.assert_called_once_with(
            embeddings(), settings
        )
        self.repository.get_candidate_items.assert_called_once_with(["similar-item"])
        self.repository.save_intelligence.assert_called_once_with(
            "source-id",
            extraction(page),
            embeddings=embeddings(),
            candidates=candidates,
            reasoning=NO_CANDIDATES.reasoning,
        )
        self.assertEqual(outcome.match_decision, "no_match")

    @patch("scripts.ingestion.pipeline.classify_match")
    @patch(
        "scripts.ingestion.pipeline.extract_intelligence",
        side_effect=lambda page, **kw: extraction(page),
    )
    def test_candidates_are_loaded_in_search_order_and_classified(
        self, extract, classify
    ):
        page = article("conviction")
        self.repository.find_similar_items.return_value = [
            SimilarItem("arrest-item", 0.8, {"facts": 0.8}),
            SimilarItem("deleted-item", 0.6, {"title": 0.6}),
        ]
        details = [
            CandidateItem("arrest-item", "Coach arrested", "Summary", None, None, None)
        ]
        self.repository.get_candidate_items.return_value = details
        classify.return_value = MatchResult("no_match", "Different defendant.")
        outcome = process_article(page, "source-id", model="test-model", **self.options)
        self.repository.get_candidate_items.assert_called_once_with(
            ["arrest-item", "deleted-item"]
        )
        classify.assert_called_once_with(
            extraction(page), details, client=self.client, model="test-model"
        )
        self.assertEqual(outcome.match_decision, "no_match")

    @patch(
        "scripts.ingestion.pipeline.classify_match",
        side_effect=MatchError(
            "OpenRouter rate limit reached (HTTP 429); retry later."
        ),
    )
    @patch(
        "scripts.ingestion.pipeline.extract_intelligence",
        side_effect=lambda page, **kw: extraction(page),
    )
    def test_match_failure_is_isolated_and_nothing_is_saved(self, extract, classify):
        self.repository.find_similar_items.return_value = [SimilarItem("a", 0.9)]
        outcome = process_article(article("a"), "source-id", **self.options)
        self.assertEqual((outcome.status, outcome.stage), ("failed", "match"))
        self.assertIn("rate limit", outcome.message)
        self.repository.save_intelligence.assert_not_called()

    @patch("scripts.ingestion.pipeline.extract_intelligence")
    def test_duplicates_are_not_embedded(self, extract):
        for result in (
            DedupResult("unchanged", "item-id", "a"),
            DedupResult("duplicate_content", "item-id", "a"),
        ):
            with self.subTest(kind=result.kind):
                self.repository.find_existing_article.return_value = result
                process_article(article("x"), "source-id", **self.options)
        self.embedder.embed_intelligence.assert_not_called()

    @patch(
        "scripts.ingestion.pipeline.extract_intelligence",
        side_effect=lambda page, **kw: extraction(page),
    )
    def test_embedding_and_search_failures_are_isolated_to_the_page(self, extract):
        self.embedder.embed_intelligence.side_effect = EmbeddingError(
            "OpenRouter rate limit reached (HTTP 429); retry later."
        )
        outcome = process_article(article("a"), "source-id", **self.options)
        self.assertEqual((outcome.status, outcome.stage), ("failed", "embedding"))
        self.assertIn("rate limit", outcome.message)

        self.embedder.embed_intelligence.side_effect = None
        self.repository.find_similar_items.side_effect = RuntimeError(
            "operator does not exist: vector <=> vector"
        )
        outcome = process_article(article("a"), "source-id", **self.options)
        # Database errors are summarized by type so details stay in the logs.
        self.assertEqual(
            (outcome.status, outcome.stage, outcome.message),
            ("failed", "similarity_search", "RuntimeError"),
        )
        self.repository.save_intelligence.assert_not_called()

    @patch("scripts.ingestion.pipeline.Embedder")
    @patch(
        "scripts.ingestion.pipeline.extract_intelligence",
        side_effect=lambda page, **kw: extraction(page),
    )
    def test_default_embedder_reuses_the_extraction_clients_connection(
        self, extract, embedder_class
    ):
        embedder_class.return_value.embed_intelligence.return_value = embeddings()
        process_article(
            article("a"), "source-id", repository=self.repository, client=self.client
        )
        embedder_class.assert_called_once_with(self.client.client)

    def test_write_races_are_reported_as_unchanged(self):
        self.repository.record_article.return_value = None
        self.repository.find_existing_article.return_value = DedupResult(
            "duplicate_content", "item-id", "a"
        )
        outcome = process_article(article("x"), "source-id", **self.options)
        self.assertEqual((outcome.status, outcome.action), ("skipped", "unchanged"))

    @patch("scripts.ingestion.pipeline.scrape_url")
    def test_single_scrape_failure_and_no_content_are_reported(self, scrape):
        for response in [RuntimeError("bad page"), ScrapeResult(str(article("a").url), "", None, "No text")]:
            with self.subTest(response=response):
                scrape.side_effect = [response]
                summary = ingest_url(str(article("a").url), "source-id", **self.options)
                self.assertEqual(summary.failed, 1)
                self.repository.save_intelligence.assert_not_called()

    @patch("scripts.ingestion.pipeline.crawl_site")
    @patch("scripts.ingestion.pipeline.extract_intelligence")
    def test_mixed_batch_continues_after_extraction_and_save_failures(self, extract, crawl):
        pages = [article(name) for name in ["existing", "bad-extract", "bad-save", "good"]]
        crawl.return_value = CrawlResult(
            "https://example.com/news", pages=pages,
            failures=[CrawlFailure("https://example.com/news/down", "fetch", "HTTP 500")],
            visited_urls=[str(page.url) for page in pages],
        )
        self.repository.find_existing_article.side_effect = lambda page: DedupResult(
            "unchanged" if str(page.url).endswith("/existing") else "new",
        )
        extract.side_effect = [ExtractionError("provider failed"), extraction(pages[2]), extraction(pages[3])]
        self.repository.save_intelligence.side_effect = [RuntimeError("insert failed"), "good-id"]
        summary = ingest_source("source-id", max_pages=5, max_depth=2, request_delay=0, **self.options)
        self.assertEqual((summary.saved, summary.skipped, summary.failed), (1, 1, 3))
        self.assertEqual(summary.pages[-1].item_id, "good-id")
        self.assertTrue(summary.last_crawled_at_updated)
        args, kwargs = crawl.call_args
        self.assertEqual(args, ("https://example.com/news",))
        self.assertEqual((kwargs["max_pages"], kwargs["max_depth"], kwargs["include_seed"]), (5, 2, False))
        timestamp = self.repository.update_last_crawled_at.call_args.args[1]
        self.assertEqual(timestamp.tzinfo, timezone.utc)
        self.assertEqual(summary.to_dict()["failed"], 3)
        json.dumps(summary.to_dict())

    @patch("scripts.ingestion.pipeline.crawl_site")
    @patch("scripts.ingestion.pipeline.extract_intelligence", side_effect=lambda page, **kw: extraction(page))
    def test_save_race_is_skipped_and_timestamp_failure_preserves_counts(self, extract, crawl):
        crawl.return_value = CrawlResult("https://example.com/news", pages=[article("a")])
        self.repository.save_intelligence.return_value = None
        self.repository.update_last_crawled_at.side_effect = RuntimeError("database unavailable")
        summary = ingest_source("source-id", **self.options)
        self.assertEqual((summary.saved, summary.skipped, summary.failed), (0, 1, 0))
        self.assertFalse(summary.last_crawled_at_updated)
        self.assertEqual(len(summary.run_errors), 1)

    @patch("scripts.ingestion.pipeline.crawl_site")
    def test_empty_and_all_failed_crawls_still_update_timestamp(self, crawl):
        for failures in [[], [CrawlFailure("https://example.com/news", "fetch", "Failed")]]:
            crawl.return_value = CrawlResult("https://example.com/news", failures=failures)
            summary = ingest_source("source-id", **self.options)
            self.assertTrue(summary.last_crawled_at_updated)
            self.assertEqual(summary.failed, len(failures))

    @patch("scripts.ingestion.pipeline.crawl_site", side_effect=ValueError("Invalid limits"))
    def test_invalid_crawl_does_not_update_timestamp(self, crawl):
        with self.assertRaises(ValueError):
            ingest_source("source-id", max_pages=0, **self.options)
        self.repository.update_last_crawled_at.assert_not_called()

    @patch("scripts.ingestion.pipeline.crawl_site")
    def test_invalid_sources_do_not_start_crawl(self, crawl):
        for source in [Source("source-id", None), Source("source-id", "https://example.com", False)]:
            self.repository.get_source.return_value = source
            with self.assertRaises(ValueError):
                ingest_source("source-id", **self.options)
        crawl.assert_not_called()
        self.repository.update_last_crawled_at.assert_not_called()

    @patch("scripts.ingestion.pipeline.create_client")
    @patch("scripts.ingestion.pipeline.PostgresRepository.from_environment")
    @patch("scripts.ingestion.pipeline.scrape_url", side_effect=RuntimeError("page failed"))
    def test_default_resources_are_closed_even_after_failure(self, scrape, repository, client):
        repository.return_value = self.repository
        client.return_value = self.client
        ingest_url(str(article("a").url), "source-id")
        self.repository.close.assert_called_once()
        self.client.client.close.assert_called_once()

    @patch("scripts.ingestion.pipeline.create_client", side_effect=ValueError("Missing key"))
    @patch("scripts.ingestion.pipeline.PostgresRepository.from_environment")
    def test_owned_database_closes_if_client_setup_fails(self, repository, client):
        repository.return_value = self.repository
        with self.assertRaises(ValueError):
            ingest_source("source-id")
        self.repository.close.assert_called_once()
        self.repository.update_last_crawled_at.assert_not_called()

    @patch("scripts.scraper.fetcher.socket.getaddrinfo", side_effect=public_dns)
    @patch("scripts.ingestion.pipeline.extract_intelligence", side_effect=lambda page, **kw: extraction(page))
    def test_real_bounded_crawler_feeds_articles_to_extraction_and_saving(self, extract, dns):
        from scripts.scraper import crawl_site as real_crawl

        self.repository.get_source.return_value = Source("source-id", ROOT + "/news")
        session = FixtureSession({
            ROOT + "/news": html_article(links=["/news/a", "/news/b"]),
            ROOT + "/news/a": html_article(links=["/news/deeper"]),
        })

        def crawl(url, **options):
            return real_crawl(url, session=session, **options)

        with patch("scripts.ingestion.pipeline.crawl_site", side_effect=crawl):
            summary = ingest_source(
                "source-id", max_pages=2, max_depth=1, request_delay=0, **self.options,
            )
        self.assertEqual(summary.saved, 1)
        self.assertEqual(summary.visited_urls, [ROOT + "/news", ROOT + "/news/a"])
        self.assertEqual(str(extract.call_args.args[0].url), ROOT + "/news/a")
        self.assertTrue(summary.last_crawled_at_updated)


ITEM_LABEL_COLUMNS = (
    "exploitation_type",
    "platform",
    "technology",
    "affected_population",
    "offender_tactic",
    "geography",
    "intel_type",
    "zap_relevance",
)


def item_columns(values):
    """Name the (title, tldr, 8 label columns, description, facts) parameters."""
    title, tldr, *labels, description, facts = values
    return {
        "title": title,
        "tldr": tldr,
        "description": description,
        "identifying_facts": facts,
        **dict(zip(ITEM_LABEL_COLUMNS, labels)),
    }


def cosine_distance(a, b):
    dot = sum(x * y for x, y in zip(a, b))
    norm = math.sqrt(sum(x * x for x in a)) * math.sqrt(sum(y * y for y in b))
    return 1 - dot / norm


class FakeDatabase:
    """In-memory stand-in for the tables PostgresRepository touches.

    Statements are routed by their leading SQL so the tests exercise the real
    queries' parameters and transaction boundaries without a live database.
    """

    def __init__(self):
        self.autocommit = True
        self.info = SimpleNamespace(transaction_status=TransactionStatus.IDLE)
        self.items, self.articles, self.locations, self.embeddings = {}, [], [], []
        self.events, self.calls = [], []
        self.fail_on = None

    @contextmanager
    def transaction(self):
        before = copy.deepcopy(
            (self.items, self.articles, self.locations, self.embeddings)
        )
        self.events.append("begin")
        try:
            yield
        except Exception:
            self.items, self.articles, self.locations, self.embeddings = before
            self.events.append("rollback")
            raise
        else:
            self.events.append("commit")

    def execute(self, sql, params=()):
        self.calls.append((sql, params))
        sql = " ".join(sql.split())
        if self.fail_on and self.fail_on in sql:
            self.fail_on = None
            raise RuntimeError("Simulated write failure")

        def one(row):
            return Mock(fetchone=lambda: row)

        def first(rows):
            return one(next(iter(rows), None))

        if "pg_advisory_xact_lock" in sql:
            return one(None)
        if sql.startswith(
            "SELECT 1 FROM item_articles WHERE url_key = %s AND content_hash"
        ):
            return first(
                (1,)
                for a in self.articles
                if (a["url_key"], a["content_hash"]) == params
            )
        if sql.startswith(
            "SELECT article_id, item_id FROM item_articles WHERE url_key = %s AND content_hash"
        ):
            return first(
                (a["article_id"], a["item_id"])
                for a in self.articles
                if (a["url_key"], a["content_hash"]) == params
            )
        if sql.startswith(
            "SELECT article_id, item_id FROM item_articles WHERE url_key = %s"
        ):
            return first(
                (a["article_id"], a["item_id"])
                for a in reversed(self.articles)
                if a["url_key"] == params[0]
            )
        if sql.startswith(
            "SELECT article_id, item_id FROM item_articles WHERE content_hash = %s"
        ):
            return first(
                (a["article_id"], a["item_id"])
                for a in self.articles
                if a["content_hash"] == params[0]
            )
        if sql.startswith("INSERT INTO itel_items"):
            item_id = f"item-{len(self.items) + 1}"
            self.items[item_id] = {
                "source_url": params[1],
                "source_urls": [],
                "published_at": params[2],
                **item_columns(params[3:]),
                "edited": False,
            }
            return one((item_id,))
        if sql.startswith("UPDATE itel_items SET source_urls"):
            url, item_id, _ = params
            if item_id in self.items and url not in self.items[item_id]["source_urls"]:
                self.items[item_id]["source_urls"].append(url)
            return one(None)
        if sql.startswith("UPDATE itel_items"):
            item_id = params[-1]
            if item_id not in self.items:
                return one(None)
            self.items[item_id].update(item_columns(params[:-1]), edited=True)
            return one((item_id,))
        if sql.startswith(
            "SELECT item_id, title, tldr, description, identifying_facts, published_at, exploitation_type"
        ):
            item = self.items.get(params[0])
            return one(
                item
                and (
                    params[0],
                    item["title"],
                    item["tldr"],
                    item["description"],
                    json.loads(item["identifying_facts"]),
                    item["published_at"],
                    *(item[column] for column in ITEM_LABEL_COLUMNS),
                )
            )
        if sql.startswith(
            "SELECT item_id, title, tldr, description, identifying_facts"
        ):
            rows = [
                (
                    item_id,
                    item["title"],
                    item["tldr"],
                    item["description"],
                    json.loads(item["identifying_facts"]),
                    item["published_at"],
                    item["geography"],
                )
                for item_id, item in self.items.items()
                if item_id in params[0]
            ]
            return Mock(fetchall=lambda: rows)
        if sql.startswith(
            "SELECT max(published_at) FROM item_articles WHERE item_id = %s"
        ):
            dates = [
                a["published_at"]
                for a in self.articles
                if a["item_id"] == params[0] and a["published_at"]
            ]
            return one((max(dates) if dates else None,))
        if sql.startswith("UPDATE item_articles SET match_status = 'superseded'"):
            item_id, key, article_id = params
            for row in self.articles:
                if (row["url_key"], row["match_status"]) == (
                    key,
                    "pending_review",
                ) and row["article_id"] != article_id:
                    row.update(match_status="superseded", item_id=item_id)
            return one(None)
        if sql.startswith("DELETE FROM item_locations"):
            self.locations = [loc for loc in self.locations if loc[0] != params[0]]
            return one(None)
        if sql.startswith("INSERT INTO item_locations"):
            self.locations.append(params)
            return one(None)
        if sql.startswith("INSERT INTO item_articles"):
            (
                item_id,
                source_id,
                url,
                key,
                content_hash,
                title,
                author,
                published,
                text,
                extraction,
                status,
                reasoning,
                candidates,
                copy_from,
            ) = params
            copied = next(
                (a for a in self.articles if a["article_id"] == copy_from), {}
            )
            article_id = f"article-{len(self.articles) + 1}"
            self.articles.append(
                {
                    "article_id": article_id,
                    "item_id": item_id,
                    "source_id": source_id,
                    "url": url,
                    "url_key": key,
                    "content_hash": content_hash,
                    "published_at": published,
                    "extraction": (
                        json.loads(extraction)
                        if extraction
                        else copied.get("extraction")
                    ),
                    "match_status": status,
                    "match_reasoning": reasoning or copied.get("match_reasoning"),
                    "match_candidates": (
                        json.loads(candidates)
                        if candidates
                        else copied.get("match_candidates")
                    ),
                }
            )
            return one((article_id,))
        if sql.startswith("DELETE FROM item_embeddings"):
            self.embeddings = [e for e in self.embeddings if e["item_id"] != params[0]]
            return one(None)
        if sql.startswith("INSERT INTO item_embeddings"):
            item_id, kind, content, vector = params
            self.embeddings.append(
                {
                    "item_id": item_id,
                    "kind": kind,
                    "content": content,
                    "vector": vector.to_list(),
                }
            )
            return one(None)
        if "FROM item_embeddings WHERE kind = %s" in sql:
            vector, kind, limit = params
            query = vector.to_list()
            rows = sorted(
                (
                    (e["item_id"], 1 - cosine_distance(query, e["vector"]))
                    for e in self.embeddings
                    if e["kind"] == kind
                ),
                key=lambda row: row[1],
                reverse=True,
            )[:limit]
            return Mock(fetchall=lambda: rows)
        raise AssertionError(f"Unexpected SQL: {sql}")


class RepositoryTests(unittest.TestCase):
    def setUp(self):
        self.db = FakeDatabase()
        self.repository = PostgresRepository(self.db)

    def test_rejects_connections_that_cannot_commit_each_save_independently(self):
        cases = [(False, TransactionStatus.IDLE)] + [
            (True, status) for status in TransactionStatus if status != TransactionStatus.IDLE
        ]
        for autocommit, status in cases:
            with self.subTest(autocommit=autocommit, status=status):
                connection = Mock(
                    autocommit=autocommit,
                    info=SimpleNamespace(transaction_status=status),
                )
                with self.assertRaisesRegex(ValueError, "idle connection with autocommit=True"):
                    PostgresRepository(connection)
                connection.execute.assert_not_called()
                connection.commit.assert_not_called()
                connection.rollback.assert_not_called()
                connection.close.assert_not_called()
                self.assertEqual(connection.autocommit, autocommit)

    def test_new_item_records_its_first_article_version(self):
        page = article("a")
        item_id = self.repository.save_intelligence("source-id", extraction(page))
        [stored] = self.db.articles
        identity = article_identity(page)
        self.assertEqual(stored["item_id"], item_id)
        self.assertEqual(
            (stored["url_key"], stored["content_hash"]),
            (identity.url_key, identity.content_hash),
        )
        self.assertEqual(stored["match_status"], "new_item")
        self.assertEqual(stored["extraction"]["title"], "Reported development")
        self.assertEqual(self.db.items[item_id]["source_url"], identity.url)
        self.assertEqual(
            self.repository.find_existing_article(page),
            DedupResult("unchanged", item_id, "article-1"),
        )

    def test_dedup_routes_each_url_and_content_combination(self):
        original = Article(
            url="https://www.example.com/news/a/?utm_source=feed",
            article_text="Original text",
        )
        item_id = self.repository.save_intelligence("source-id", extraction(original))
        cases = {
            # Same URL after cleaning, same content modulo whitespace and case.
            "unchanged": Article(
                url="http://example.com/news/a#top", article_text="original   TEXT"
            ),
            "source_updated": Article(
                url="https://example.com/news/a", article_text="Edited text"
            ),
            "duplicate_content": Article(
                url="https://other.example/story", article_text="Original text"
            ),
            "new": Article(
                url="https://other.example/new", article_text="Different text"
            ),
        }
        for kind, page in cases.items():
            with self.subTest(kind=kind):
                result = self.repository.find_existing_article(page)
                self.assertEqual(result.kind, kind)
                self.assertEqual(result.item_id, None if kind == "new" else item_id)

    def test_item_lists_every_attached_source_url_once(self):
        first = article("first")
        item_id = self.repository.save_intelligence("source-id", extraction(first))
        matched = article("matched")
        self.repository.update_item(
            item_id,
            "source-id",
            extraction(matched),
            self.merged_state(matched),
            match_status="matched",
        )
        # Same text at another URL is attached as another source.
        linked = Article(
            url="https://other.example/copy", article_text=first.article_text
        )
        self.repository.record_article(
            "source-id", linked, item_id=item_id, match_status="duplicate_content"
        )
        # A changed version of an attached URL does not repeat it.
        edited = Article(url=first.url, article_text="Edited text")
        self.repository.update_item(
            item_id,
            "source-id",
            extraction(edited),
            self.merged_state(edited),
            match_status="source_updated",
        )
        # A pending article has no item, so no item lists it.
        self.repository.record_article(
            "source-id", article("pending"), item_id=None, match_status="pending_review"
        )

        item = self.db.items[item_id]
        self.assertEqual(
            item["source_urls"],
            [str(first.url), str(matched.url), "https://other.example/copy"],
        )
        # The original single source_url is unchanged for existing frontend code.
        self.assertEqual(item["source_url"], str(first.url))

    def test_pending_article_with_changed_content_is_processed_as_new(self):
        page = article("pending")
        self.repository.record_article(
            "source-id", page, item_id=None, match_status="pending_review"
        )
        edited = Article(url=page.url, article_text="Edited pending article")
        self.assertEqual(self.repository.find_existing_article(edited).kind, "new")

    def test_source_link_copies_the_original_extraction(self):
        item_id = self.repository.save_intelligence(
            "source-id", extraction(article("a"))
        )
        mirror = Article(
            url="https://mirror.example/a", article_text=article("a").article_text
        )
        self.repository.record_article(
            "source-id",
            mirror,
            item_id=item_id,
            match_status="duplicate_content",
            copy_from="article-1",
        )
        link = self.db.articles[-1]
        self.assertEqual(
            (link["item_id"], link["match_status"]), (item_id, "duplicate_content")
        )
        self.assertEqual(link["extraction"], self.db.articles[0]["extraction"])

    @staticmethod
    def merged_state(page, **changes):
        return extraction(page).intelligence.model_copy(update=changes)

    def test_get_item_loads_the_state_needed_for_merging(self):
        from datetime import datetime, timezone
        from scripts.intelligence.models import ExtractedLocation, Geography

        page = Article(
            url="https://example.com/news/a",
            article_text="A",
            published_at=datetime(2025, 3, 5, tzinfo=timezone.utc),
        )
        result = extraction(page)
        result.intelligence.geography = [
            Geography(
                raw_extracted=ExtractedLocation(
                    country_code="US",
                    state="OR",
                    city="Portland",
                    county=None,
                    region=None,
                )
            )
        ]
        item_id = self.repository.save_intelligence("source-id", result)
        stored = self.repository.get_item(item_id)
        self.assertEqual(
            (stored.item_id, stored.title, stored.summary, stored.description),
            (item_id, "Reported development", "Summary", "Description"),
        )
        self.assertEqual(stored.labels["platform"], ["Discord", "Telegram"])
        self.assertEqual(stored.labels["zap_program_relevance"], [])
        self.assertNotIn("geography", stored.labels)
        self.assertEqual(stored.geography[0]["raw_extracted"]["city"], "Portland")
        self.assertEqual(stored.identifying_facts, EMPTY_FACTS)
        self.assertEqual(stored.published_at, "2025-03-05")
        self.assertEqual(stored.latest_published_at, "2025-03-05")
        # A later article attached to the item moves the latest date forward.
        later = Article(
            url="https://example.com/news/b",
            article_text="B",
            published_at=datetime(2026, 2, 17, tzinfo=timezone.utc),
        )
        self.repository.update_item(
            item_id,
            "source-id",
            extraction(later),
            extraction(later).intelligence,
            match_status="matched",
        )
        self.assertEqual(
            self.repository.get_item(item_id).latest_published_at, "2026-02-17"
        )
        with self.assertRaisesRegex(ValueError, "no longer exists"):
            self.repository.get_item("missing")

    def test_update_item_stores_the_merged_state_and_attaches_the_article(self):
        from scripts.intelligence.models import ExtractedLocation, Geography

        item_id = self.repository.save_intelligence(
            "source-id", extraction(article("arrest")), embeddings=embeddings()
        )
        self.db.locations.append((item_id, "old-location"))
        page = article("conviction")
        merged = self.merged_state(
            page,
            title="Coach convicted",
            description="Merged description",
            geography=[
                Geography(
                    raw_extracted=ExtractedLocation(
                        country_code="CA",
                        state=None,
                        city=None,
                        county=None,
                        region=None,
                    )
                )
            ],
        )
        candidates = [SimilarItem(item_id, 0.9, {"facts": 0.9})]
        article_id = self.repository.update_item(
            item_id,
            "source-id",
            extraction(page),
            merged,
            match_status="matched",
            embeddings=embeddings(title=(0.6, 0.8)),
            candidates=candidates,
            reasoning="Same case.",
        )
        item = self.db.items[item_id]
        self.assertEqual(
            (item["title"], item["description"], item["edited"]),
            ("Coach convicted", "Merged description", True),
        )
        self.assertEqual(
            [loc[2] for loc in self.db.locations if loc[0] == item_id], ["CA"]
        )
        self.assertEqual(
            [
                round(x, 6)
                for x in {e["kind"]: e["vector"] for e in self.db.embeddings}["title"]
            ],
            [0.6, 0.8],
        )
        row = self.db.articles[-1]
        self.assertEqual(
            (
                row["article_id"],
                row["item_id"],
                row["match_status"],
                row["match_reasoning"],
            ),
            (article_id, item_id, "matched", "Same case."),
        )
        # The article row keeps the article's own extraction, not the merged item.
        self.assertEqual(row["extraction"]["title"], "Reported development")
        self.assertEqual(row["match_candidates"][0]["item_id"], item_id)
        # Repeating the same article version is a no-op.
        self.assertIsNone(
            self.repository.update_item(
                item_id,
                "source-id",
                extraction(page),
                merged,
                match_status="matched",
            )
        )

    def test_update_of_deleted_item_fails_without_partial_writes(self):
        page = article("a")
        with self.assertRaisesRegex(ValueError, "no longer exists"):
            self.repository.update_item(
                "missing",
                "source-id",
                extraction(page),
                self.merged_state(page),
                match_status="matched",
            )
        self.assertEqual(self.db.articles, [])
        self.assertEqual(self.db.events, ["begin", "rollback"])

    def test_uncertain_article_is_stored_without_an_item_and_marks_the_suggestion(self):
        candidates = [
            SimilarItem("item-a", 0.8, {"title": 0.8}),
            SimilarItem("item-b", 0.7, {"facts": 0.7}),
        ]
        article_id = self.repository.record_pending(
            "source-id",
            extraction(article("maybe")),
            candidates=candidates,
            reasoning="Similar but unnamed.",
            suggested_item_id="item-b",
        )
        row = self.db.articles[0]
        self.assertEqual(
            (
                row["article_id"],
                row["item_id"],
                row["match_status"],
                row["match_reasoning"],
            ),
            (article_id, None, "pending_review", "Similar but unnamed."),
        )
        self.assertEqual(
            [c["suggested"] for c in row["match_candidates"]], [False, True]
        )
        self.assertEqual(row["extraction"]["title"], "Reported development")
        self.assertEqual(self.db.items, {})
        self.assertEqual(self.db.embeddings, [])

    def test_newer_version_of_a_pending_url_supersedes_the_older_pending_row(self):
        page = article("story")
        self.repository.record_pending(
            "source-id", extraction(page), candidates=[], reasoning="Unsure."
        )
        edited = Article(url=page.url, article_text="Edited story")
        self.assertEqual(self.repository.find_existing_article(edited).kind, "new")

        # Still uncertain: the older row leaves the review queue, still unattached.
        self.repository.record_pending(
            "source-id", extraction(edited), candidates=[], reasoning="Unsure."
        )
        self.assertEqual(
            [(a["match_status"], a["item_id"]) for a in self.db.articles],
            [("superseded", None), ("pending_review", None)],
        )

        # Resolved by a later version: older pending rows join that version's item.
        final = Article(url=page.url, article_text="Final story")
        item_id = self.repository.save_intelligence("source-id", extraction(final))
        self.assertEqual(
            [(a["match_status"], a["item_id"]) for a in self.db.articles],
            [("superseded", None), ("superseded", item_id), ("new_item", item_id)],
        )

    def test_pending_rows_for_other_urls_are_untouched(self):
        self.repository.record_pending(
            "source-id", extraction(article("a")), candidates=[], reasoning="Unsure."
        )
        self.repository.save_intelligence("source-id", extraction(article("b")))
        self.assertEqual(self.db.articles[0]["match_status"], "pending_review")

    def test_failed_save_rolls_back_only_its_transaction_and_next_save_works(self):
        self.repository.save_intelligence("source-id", extraction(article("a")))
        self.db.fail_on = "INSERT INTO item_articles"
        with self.assertRaises(RuntimeError):
            self.repository.save_intelligence("source-id", extraction(article("b")))
        self.repository.save_intelligence("source-id", extraction(article("c")))
        self.assertEqual(
            [item["source_url"] for item in self.db.items.values()],
            [str(article("a").url), str(article("c").url)],
        )
        self.assertEqual(len(self.db.articles), 2)
        self.assertEqual(
            self.db.events, ["begin", "commit", "begin", "rollback", "begin", "commit"]
        )

    def test_locations_are_saved_with_the_item_and_failure_rolls_everything_back(self):
        from scripts.intelligence.models import (
            ExtractedLocation,
            Geography,
            StandardizedUSLocation,
        )

        result = extraction(article("location"))
        result.intelligence.geography = [Geography(
            raw_extracted=ExtractedLocation(country_code="US", state="CA", city="Oakland", county=None, region=None),
            standardized=StandardizedUSLocation(country_code="US", state_code="CA", city="Oakland", county="Alameda", county_fips="06001", regions=["West", "West Coast"], status="resolved"),
        )]
        self.db.fail_on = "INSERT INTO item_locations"
        with self.assertRaisesRegex(RuntimeError, "Simulated write failure"):
            self.repository.save_intelligence("source-id", result)
        self.assertEqual((self.db.items, self.db.articles), ({}, []))
        self.assertEqual(self.db.events, ["begin", "rollback"])
        values = self.db.calls[-1][1]
        self.assertEqual(values[2:7], ("US", "CA", "06001", "Alameda", "Oakland"))
        self.assertEqual(values[7], ["West", "West Coast"])
        self.assertEqual(json.loads(values[1])["city"], "Oakland")

    def test_description_and_identifying_facts_are_saved_and_updated(self):
        result = extraction(article("a"))
        result.intelligence.identifying_facts.identifiers = [
            Identifier(
                type="case number",
                value="3:25-cr-00012",
                jurisdiction="U.S. District Court for Oregon",
            )
        ]
        item_id = self.repository.save_intelligence("source-id", result)
        item = self.db.items[item_id]
        self.assertEqual(item["description"], "Description")
        self.assertEqual(
            json.loads(item["identifying_facts"])["identifiers"][0]["value"],
            "3:25-cr-00012",
        )
        self.assertEqual(
            self.db.articles[0]["extraction"]["identifying_facts"]["identifiers"][0][
                "jurisdiction"
            ],
            "U.S. District Court for Oregon",
        )

        page = Article(url=article("a").url, article_text="Edited text")
        merged = self.merged_state(page, description="Updated description")
        self.repository.update_item(
            item_id,
            "source-id",
            extraction(page),
            merged,
            match_status="source_updated",
        )
        item = self.db.items[item_id]
        self.assertEqual(item["description"], "Updated description")
        self.assertEqual(json.loads(item["identifying_facts"])["identifiers"], [])
        self.assertEqual(self.db.articles[-1]["match_status"], "source_updated")

    def test_new_item_stores_embeddings_and_candidate_scores(self):
        candidates = [SimilarItem("older-item", 0.71234, {"title": 0.71234})]
        item_id = self.repository.save_intelligence(
            "source-id",
            extraction(article("a")),
            embeddings=embeddings(),
            candidates=candidates,
        )
        self.assertEqual(
            [(e["item_id"], e["kind"], e["vector"]) for e in self.db.embeddings],
            [(item_id, "title", [1.0, 0.0]), (item_id, "summary", [0.0, 1.0])],
        )
        self.assertEqual(self.db.embeddings[0]["content"], "Title text")
        self.assertEqual(
            self.db.articles[0]["match_candidates"],
            [
                {
                    "item_id": "older-item",
                    "similarity": 0.7123,
                    "scores": {"title": 0.7123},
                    "suggested": False,
                },
            ],
        )

    def test_item_update_replaces_embeddings(self):
        item_id = self.repository.save_intelligence(
            "source-id", extraction(article("a")), embeddings=embeddings()
        )
        page = Article(url=article("a").url, article_text="Edited text")
        self.repository.update_item(
            item_id,
            "source-id",
            extraction(page),
            self.merged_state(page),
            match_status="source_updated",
            embeddings=embeddings(title=(0.6, 0.8)),
        )
        vectors = {e["kind"]: e["vector"] for e in self.db.embeddings}
        self.assertEqual(len(self.db.embeddings), 2)
        # pgvector stores float32, so compare at that precision.
        self.assertEqual([round(x, 6) for x in vectors["title"]], [0.6, 0.8])

    def test_embedding_failure_rolls_back_the_new_item(self):
        self.db.fail_on = "INSERT INTO item_embeddings"
        with self.assertRaises(RuntimeError):
            self.repository.save_intelligence(
                "source-id", extraction(article("a")), embeddings=embeddings()
            )
        self.assertEqual(
            (self.db.items, self.db.articles, self.db.embeddings), ({}, [], [])
        )

    def test_similarity_search_ranks_items_by_matching_kind(self):
        near = self.repository.save_intelligence(
            "source-id",
            extraction(article("near")),
            embeddings=embeddings(title=(0.9, 0.1), summary=(0.1, 0.9)),
        )
        far = self.repository.save_intelligence(
            "source-id",
            extraction(article("far")),
            embeddings=embeddings(title=(0.0, 1.0), summary=(1.0, 0.0)),
        )
        candidates = self.repository.find_similar_items(
            embeddings(), SimilaritySettings(min_similarity=0.5)
        )
        self.assertEqual([c.item_id for c in candidates], [near])
        self.assertAlmostEqual(candidates[0].scores["title"], 0.9939, places=4)
        self.assertNotIn(far, [c.item_id for c in candidates])
        # One query per embedding kind, each limited to top_k_per_kind.
        searches = [
            params
            for sql, params in self.db.calls
            if "FROM item_embeddings WHERE kind" in " ".join(sql.split())
        ]
        self.assertEqual(
            [(kind, limit) for _, kind, limit in searches],
            [("title", 10), ("summary", 10)],
        )
        self.assertEqual(searches[0][0].to_list(), [1.0, 0.0])

    def test_candidate_items_load_in_search_order_with_readable_locations(self):
        from datetime import datetime, timezone
        from scripts.intelligence.models import ExtractedLocation, Geography

        first = extraction(
            Article(
                url="https://example.com/news/first",
                article_text="First",
                published_at=datetime(2025, 3, 5, 12, tzinfo=timezone.utc),
            )
        )
        first.intelligence.geography = [
            Geography(
                raw_extracted=ExtractedLocation(
                    country_code="US",
                    state="OR",
                    city="Portland",
                    county=None,
                    region=None,
                )
            )
        ]
        first_id = self.repository.save_intelligence("source-id", first)
        second_id = self.repository.save_intelligence(
            "source-id", extraction(article("second"))
        )
        items = self.repository.get_candidate_items(
            [second_id, "deleted-item", first_id]
        )
        self.assertEqual([item.item_id for item in items], [second_id, first_id])
        self.assertEqual(items[1].published_at, "2025-03-05")
        self.assertEqual(items[1].locations, ["Portland, OR, US"])
        self.assertEqual(
            (items[1].title, items[1].summary, items[1].description),
            ("Reported development", "Summary", "Description"),
        )
        self.assertEqual(items[1].identifying_facts, EMPTY_FACTS)
        self.assertEqual(self.repository.get_candidate_items([]), [])

    def test_match_reasoning_is_stored_on_the_article_row(self):
        self.repository.save_intelligence(
            "source-id", extraction(article("a")), reasoning="No similar case."
        )
        self.assertEqual(self.db.articles[0]["match_reasoning"], "No similar case.")

    def test_save_preserves_classifications_and_rechecks_duplicate_under_lock(self):
        result = extraction(article("a"))
        self.assertEqual(
            self.repository.save_intelligence("source-id", result), "item-1"
        )
        self.assertIsNone(self.repository.save_intelligence("source-id", result))
        self.assertEqual(len(self.db.items), 1)
        self.assertEqual(
            json.loads(self.db.items["item-1"]["platform"]), ["Discord", "Telegram"]
        )
        writes = [
            sql
            for sql, _ in self.db.calls
            if "pg_advisory_xact_lock" in sql or "INSERT" in sql
        ]
        self.assertIn("pg_advisory_xact_lock", writes[0])


if __name__ == "__main__":
    unittest.main()
