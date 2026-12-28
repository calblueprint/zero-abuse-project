"""Offline ingestion tests: no live database, provider, or website requests."""

import io
import json
import signal
import unittest
from contextlib import contextmanager, redirect_stdout
from datetime import datetime, timezone
from time import sleep
from types import SimpleNamespace
from unittest.mock import Mock, patch

from psycopg.pq import TransactionStatus

from scripts.ingestion import PostgresRepository, Source, ingest_source, ingest_url, run_daily
from scripts.ingestion.cache import article_hash, assessment_key
from scripts.ingestion.dedup import DedupResult
from scripts.ingestion.models import IngestionSummary, PageOutcome, ProcessedPage
from scripts.intelligence.embeddings import ItemEmbeddings, SimilarItem
from scripts.intelligence.matcher import MatchError, MatchResult
from scripts.intelligence.extractor import DEFAULT_MODEL, ExtractionError
from scripts.intelligence.models import ExtractionResult, IntelligenceItem, ScreeningDecision
from scripts.models import Article
from scripts.scraper import Candidate, FetchError
from scripts.scraper.models import CrawlFailure, CrawlResult, ScrapeResult
from tests.scraper.test_scraper import FixtureSession, ROOT, article as html_article, public_dns


def article(name):
    return Article(url=f"https://example.com/news/{name}", article_text=f"Article {name}")


def extraction(page):
    return ExtractionResult(article=page, relevance="relevant", relevance_reason="Child protection report.", intelligence=IntelligenceItem(
        title="Reported development", summary="Summary", description="Description",
        identifying_facts={"people": [], "organizations": [], "key_dates": [], "identifiers": []},
        exploitation_type=[], platform=["Discord", "Telegram"], technology=[],
        affected_population=[], offender_tactic=[], geography=[], intel_type=[],
        zap_program_relevance=[],
    ))


def no_match_embedder():
    """An embedder for flows where nothing similar exists yet."""
    embedder = Mock()
    embedder.embed_intelligence.return_value = ItemEmbeddings({}, {})
    return embedder


class PipelineTests(unittest.TestCase):
    def setUp(self):
        self.screen = self.enterContext(patch(
            "scripts.ingestion.pipeline.screen_article",
            return_value=ScreeningDecision(decision="uncertain", reason="Needs full text."),
        ))
        self.repository = Mock()
        self.repository.get_source.return_value = Source("source-id", "https://example.com/news")
        self.repository.article_exists.return_value = False
        self.repository.get_processed_page.return_value = None
        self.repository.find_existing_article.return_value = DedupResult("new")
        self.repository.find_similar_items.return_value = []
        self.repository.get_candidate_items.return_value = []
        self.repository.save_intelligence.return_value = "item-id"
        self.repository.record_crawl_outcome.return_value = True
        self.client = Mock()
        self.options = {
            "repository": self.repository, "client": self.client,
            "embedder": no_match_embedder(),
        }

    @patch("scripts.ingestion.pipeline.extract_intelligence", side_effect=lambda page, **kw: extraction(page))
    @patch("scripts.ingestion.pipeline.scrape_url")
    def test_single_url_saves_without_updating_source_timestamp(self, scrape, extract):
        page = article("a")
        scrape.return_value = ScrapeResult(str(page.url), "html", page)
        summary = ingest_url(str(page.url), "source-id", **self.options)
        self.assertEqual((summary.saved, summary.skipped, summary.failed), (1, 0, 0))
        extract.assert_called_once_with(page, client=self.client, model=DEFAULT_MODEL)
        self.repository.save_intelligence.assert_called_once()
        self.repository.record_crawl_outcome.assert_not_called()
        self.client.client.close.assert_not_called()
        self.repository.close.assert_not_called()
        self.assertEqual(summary.pages[0].item_id, "item-id")

    @patch("scripts.ingestion.pipeline.extract_intelligence")
    @patch("scripts.ingestion.pipeline.scrape_url")
    def test_single_irrelevant_article_never_reaches_storage(self, scrape, extract):
        page = article("sports")
        scrape.return_value = ScrapeResult(str(page.url), "html", page)
        extract.return_value = ExtractionResult(
            article=page, relevance="irrelevant", relevance_reason="Sports results.", intelligence=None,
        )
        summary = ingest_url(str(page.url), "source-id", **self.options)
        self.assertEqual((summary.saved, summary.irrelevant, summary.failed), (0, 1, 0))
        self.assertEqual(summary.pages[0].message, "Sports results.")
        self.assertEqual(summary.to_dict()["irrelevant"], 1)
        self.repository.save_intelligence.assert_not_called()

    @patch("scripts.ingestion.pipeline.crawl_site")
    @patch("scripts.ingestion.pipeline.extract_intelligence")
    def test_batch_rejects_irrelevant_and_continues_to_relevant(self, extract, crawl):
        unrelated, relevant = article("unrelated"), article("relevant")
        crawl.return_value = CrawlResult("https://example.com", pages=[unrelated, relevant])
        extract.side_effect = [ExtractionResult(
            article=unrelated, relevance="irrelevant", relevance_reason="Unrelated crime.", intelligence=None,
        ), extraction(relevant)]
        summary = ingest_source("source-id", **self.options)
        self.assertEqual((summary.saved, summary.irrelevant, summary.failed), (1, 1, 0))
        self.assertEqual(
            [call.args for call in self.repository.save_intelligence.call_args_list],
            [("source-id", extraction(relevant))],
        )

    @patch("scripts.ingestion.pipeline.PAGE_ASSESSMENT_TIMEOUT_SECONDS", 0.2)
    @patch("scripts.ingestion.pipeline.crawl_site")
    @patch("scripts.ingestion.pipeline.extract_intelligence")
    def test_model_deadline_leaves_page_uncached_and_continues(self, extract, crawl):
        slow, fast = article("slow"), article("fast")
        crawl.return_value = CrawlResult("https://example.com", pages=[slow, fast])
        handler = signal.getsignal(signal.SIGALRM)

        def screen(page, **kwargs):
            if page == slow:
                sleep(0.05)
            return self.screen.return_value

        def assess(page, **kwargs):
            if page == slow:
                remaining, _ = signal.getitimer(signal.ITIMER_REAL)
                self.assertLess(remaining, 0.18)  # Screening used part of the same deadline.
                sleep(1)
            return extraction(page)

        self.screen.side_effect = screen
        extract.side_effect = assess
        summary = ingest_source("source-id", **self.options)
        self.assertEqual((summary.saved, summary.failed), (1, 1))
        self.assertEqual(summary.pages[0].stage, "intelligence")
        self.assertIn("exceeded 0.2s", summary.pages[0].message)
        self.assertEqual(
            [call.args for call in self.repository.save_intelligence.call_args_list],
            [("source-id", extraction(fast))],
        )
        self.repository.record_processing.assert_called_once()
        self.assertEqual(self.repository.record_processing.call_args.args[0], str(fast.url))
        self.assertFalse(self.repository.record_crawl_outcome.call_args.kwargs["succeeded"])
        self.assertEqual(signal.getitimer(signal.ITIMER_REAL), (0.0, 0.0))
        self.assertEqual(signal.getsignal(signal.SIGALRM), handler)

    @patch("scripts.ingestion.pipeline.extract_intelligence", side_effect=ExtractionError("Missing relevance decision"))
    @patch("scripts.ingestion.pipeline.scrape_url")
    def test_invalid_assessment_fails_without_saving(self, scrape, extract):
        page = article("invalid-assessment")
        scrape.return_value = ScrapeResult(str(page.url), "html", page)
        summary = ingest_url(str(page.url), "source-id", **self.options)
        self.assertEqual((summary.saved, summary.irrelevant, summary.failed), (0, 0, 1))
        self.repository.save_intelligence.assert_not_called()

    @patch("scripts.ingestion.pipeline.scrape_url")
    def test_existing_unchanged_url_skips_model_after_fetching(self, scrape):
        page = article("a")
        self.repository.article_exists.return_value = True
        self.repository.get_processed_page.return_value = ProcessedPage(
            article_hash(page), assessment_key(DEFAULT_MODEL),
            "relevant", "Child protection report.",
        )
        scrape.return_value = ScrapeResult(str(page.url), "html", page)
        with patch("scripts.ingestion.pipeline.extract_intelligence") as extract:
            summary = ingest_url(str(page.url), "source-id", **self.options)
        extract.assert_not_called()
        self.assertEqual(summary.skipped, 1)
        self.assertEqual(summary.pages[0].stage, "cache_check")
        scrape.assert_called_once()

    @patch("scripts.ingestion.pipeline.extract_intelligence")
    @patch("scripts.ingestion.pipeline.scrape_url")
    def test_redirect_to_saved_article_skips_provider(self, scrape, extract):
        page = article("final")
        self.repository.article_exists.return_value = True
        self.repository.get_processed_page.return_value = ProcessedPage(
            article_hash(page), assessment_key(DEFAULT_MODEL),
            "relevant", "Child protection report.",
        )
        scrape.return_value = ScrapeResult(str(page.url), "html", page)
        summary = ingest_url(str(article("old").url), "source-id", **self.options)
        self.assertEqual(summary.skipped, 1)
        extract.assert_not_called()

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
        self.repository.article_exists.side_effect = lambda url: url.endswith("/existing")
        self.repository.get_processed_page.side_effect = lambda url: (
            ProcessedPage(article_hash(pages[0]), assessment_key(DEFAULT_MODEL),
                          "relevant", "Child protection report.")
            if url.endswith("/existing") else None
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
        outcome = self.repository.record_crawl_outcome.call_args
        self.assertEqual(outcome.args[1].tzinfo, timezone.utc)
        self.assertFalse(outcome.kwargs["succeeded"])
        self.assertEqual(summary.to_dict()["failed"], 3)
        json.dumps(summary.to_dict())

    @patch("scripts.ingestion.pipeline.crawl_site")
    @patch("scripts.ingestion.pipeline.extract_intelligence", side_effect=lambda page, **kw: extraction(page))
    def test_save_race_is_skipped_and_timestamp_failure_preserves_counts(self, extract, crawl):
        crawl.return_value = CrawlResult("https://example.com/news", pages=[article("a")])
        self.repository.save_intelligence.return_value = None
        self.repository.record_crawl_outcome.side_effect = RuntimeError("database unavailable")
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
            self.assertEqual(
                self.repository.record_crawl_outcome.call_args.kwargs["succeeded"],
                not failures,
            )

    @patch("scripts.ingestion.pipeline.crawl_site", return_value=CrawlResult("https://example.com/news"))
    def test_saved_articles_without_a_cached_decision_do_not_count_toward_the_limit(self, crawl):
        ingest_source("source-id", **self.options)
        is_new = crawl.call_args.kwargs["is_new_article"]
        for kind, counts in {
            "unchanged": False, "duplicate_content": False, "source_updated": True, "new": True,
        }.items():
            with self.subTest(kind=kind):
                self.repository.find_existing_article.return_value = DedupResult(kind)
                self.assertEqual(is_new(article("a")), counts)

    @patch("scripts.ingestion.pipeline.crawl_site", side_effect=ValueError("Invalid limits"))
    def test_invalid_crawl_does_not_update_timestamp(self, crawl):
        with self.assertRaises(ValueError):
            ingest_source("source-id", max_pages=0, **self.options)
        self.repository.record_crawl_outcome.assert_not_called()

    @patch("scripts.ingestion.pipeline.crawl_site")
    def test_invalid_sources_do_not_start_crawl(self, crawl):
        for source in [Source("source-id", None), Source("source-id", "https://example.com", False)]:
            self.repository.get_source.return_value = source
            with self.assertRaises(ValueError):
                ingest_source("source-id", **self.options)
        crawl.assert_not_called()
        self.repository.record_crawl_outcome.assert_not_called()

    @patch("scripts.ingestion.pipeline.crawl_site")
    @patch("scripts.ingestion.pipeline.extract_intelligence", side_effect=lambda page, **kw: extraction(page))
    @patch("scripts.ingestion.pipeline.scrape_pages")
    @patch("scripts.ingestion.pipeline.discover")
    def test_feed_source_scrapes_only_new_links_up_to_the_article_limit(self, discover, scrape, extract, crawl):
        published = datetime(2026, 12, 10, tzinfo=timezone.utc)
        seen, new, extra = article("seen"), article("new"), article("extra")
        self.repository.get_source.return_value = Source(
            "source-id", "https://example.com", collection_method="feed",
            collection_url="https://example.com/feed", collection_config={"keywords": ["x"]},
        )
        discover.return_value = [
            Candidate(str(seen.url)), Candidate(str(new.url), published_at=published),
            Candidate(str(extra.url)),
        ]
        self.repository.get_processed_page.side_effect = lambda url: (
            ProcessedPage("hash", "key", "irrelevant", "Seen.") if url == str(seen.url) else None
        )
        scrape.return_value = CrawlResult(str(new.url), pages=[new])
        summary = ingest_source("source-id", max_articles=1, request_delay=0, **self.options)
        discover.assert_called_once_with(
            "feed", "https://example.com/feed", {"keywords": ["x"]}, request_delay=0,
        )
        scrape.assert_called_once_with([str(new.url)], request_delay=0)
        crawl.assert_not_called()
        self.assertEqual((summary.saved, summary.failed), (1, 0))
        self.assertEqual(summary.visited_urls, [str(new.url)])
        self.assertEqual(
            summary.diagnostics,
            [{"event": "collection", "method": "feed", "announced": 3, "new": 1}],
        )
        self.assertEqual(extract.call_args.args[0].published_at, published)
        self.assertTrue(self.repository.record_crawl_outcome.call_args.kwargs["succeeded"])

    @patch("scripts.ingestion.pipeline.extract_intelligence", side_effect=lambda page, **kw: extraction(page))
    @patch("scripts.ingestion.pipeline.scrape_pages")
    @patch("scripts.ingestion.pipeline.discover")
    def test_api_text_and_summary_only_sources_never_request_pages(self, discover, scrape, extract):
        discover.return_value = [
            Candidate("https://example.com/pr/a", "Title", "Feed summary", text="Full release text"),
            Candidate("https://example.com/pr/b"),
        ]
        for policy, expected in [("full_text", "Full release text"), ("summary_only", "Feed summary")]:
            self.repository.get_source.return_value = Source(
                "source-id", None, collection_method="api",
                collection_config={"adapter": "doj"}, content_policy=policy,
            )
            scrape.return_value = CrawlResult("", pages=[])
            extract.reset_mock()
            ingest_source("source-id", **self.options)
            self.assertEqual(extract.call_args_list[0].args[0].article_text, expected)
            self.assertEqual(extract.call_args_list[0].args[0].meta_description, "Feed summary")
        # Only the full-text source falls back to the page for an announcement without text.
        scrape.assert_called_once_with(["https://example.com/pr/b"], request_delay=1.0)

    @patch("scripts.ingestion.pipeline.discover", side_effect=FetchError("HTTP 503"))
    def test_unreachable_feed_is_recorded_as_a_failed_run(self, discover):
        self.repository.get_source.return_value = Source(
            "source-id", None, collection_method="feed", collection_url="https://example.com/feed",
        )
        summary = ingest_source("source-id", **self.options)
        self.assertEqual((summary.failed, summary.pages[0].stage), (1, "fetch"))
        self.assertFalse(self.repository.record_crawl_outcome.call_args.kwargs["succeeded"])

    def ingest_one(self, name="a"):
        """Run one relevant article through the pipeline; returns its outcome."""
        page = article(name)
        with patch("scripts.ingestion.pipeline.scrape_url", return_value=ScrapeResult(str(page.url), "html", page)), \
             patch("scripts.ingestion.pipeline.extract_intelligence", side_effect=lambda page, **kw: extraction(page)) as extract:
            summary = ingest_url(str(page.url), "source-id", **self.options)
        return summary.pages[0], summary, extract

    def test_known_text_is_skipped_or_linked_without_any_model_call(self):
        self.repository.record_article.return_value = "article-2"
        for existing, expected in [
            (DedupResult("unchanged", "item-1", "article-1"), ("skipped", "unchanged")),
            (DedupResult("duplicate_content", "item-1", "article-1"), ("saved", "linked_source")),
        ]:
            self.repository.find_existing_article.return_value = existing
            outcome, _, extract = self.ingest_one()
            self.assertEqual((outcome.status, outcome.action, outcome.item_id), (*expected, "item-1"))
            extract.assert_not_called()
            self.screen.assert_not_called()
        # The link copies the first article's extraction instead of repeating it.
        self.repository.record_article.assert_called_once()
        self.assertEqual(
            self.repository.record_article.call_args.kwargs,
            {"item_id": "item-1", "copy_from": "article-1", "match_status": "duplicate_content"},
        )
        self.repository.save_intelligence.assert_not_called()

    @patch("scripts.ingestion.pipeline.merge_item")
    @patch("scripts.ingestion.pipeline.classify_match")
    def test_match_decision_merges_into_the_item_or_creates_a_new_one(self, classify, merge):
        similar = [SimilarItem("item-1", 0.9, {"summary": 0.9})]
        self.repository.find_similar_items.return_value = similar
        self.repository.update_item.return_value = "article-id"
        merge.return_value = extraction(article("merged")).intelligence
        for decision, expected in [
            ("match_found", ("saved", "matched_item", "item-1")),
            ("uncertain", ("saved", "created_item", "item-id")),
            ("no_match", ("saved", "created_item", "item-id")),
        ]:
            classify.return_value = MatchResult(decision, "Same defendant.", "item-1" if decision != "no_match" else None)
            outcome, _, _ = self.ingest_one(decision)
            self.assertEqual((outcome.status, outcome.action, outcome.item_id), expected)
            self.assertEqual(outcome.match_decision, decision)
        # Each decision wrote exactly once, with the candidates and reasoning kept.
        details = {"candidates": similar, "reasoning": "Same defendant."}
        self.assertEqual(self.repository.update_item.call_args.kwargs["match_status"], "matched")
        self.repository.update_item.assert_called_once()
        # An uncertain article is not held back unseen: it is saved as its own
        # item, and its record marks the item the model suggested.
        self.repository.record_pending.assert_not_called()
        uncertain, no_match = [call.kwargs for call in self.repository.save_intelligence.call_args_list]
        self.assertEqual({**details, "suggested_item_id": "item-1"}, {k: uncertain[k] for k in (*details, "suggested_item_id")})
        self.assertEqual({**details, "suggested_item_id": None}, {k: no_match[k] for k in (*details, "suggested_item_id")})
        merge.assert_called_once()
        self.assertFalse(merge.call_args.kwargs["updated_source"])
        self.assertEqual(self.repository.record_processing.call_count, 3)

    @patch("scripts.ingestion.pipeline.merge_item")
    @patch("scripts.ingestion.pipeline.classify_match")
    def test_changed_text_at_an_attached_address_updates_its_item_without_matching(self, classify, merge):
        self.repository.find_existing_article.return_value = DedupResult("source_updated", "item-1", "article-1")
        self.repository.update_item.return_value = "article-2"
        merge.return_value = extraction(article("merged")).intelligence
        outcome, _, _ = self.ingest_one()
        self.assertEqual((outcome.status, outcome.action, outcome.item_id), ("saved", "updated_item", "item-1"))
        self.assertTrue(merge.call_args.kwargs["updated_source"])
        self.assertEqual(self.repository.update_item.call_args.kwargs["match_status"], "source_updated")
        classify.assert_not_called()
        self.repository.find_similar_items.assert_not_called()

    def test_item_saved_before_articles_were_tracked_is_left_alone(self):
        self.repository.article_exists.return_value = True
        outcome, _, extract = self.ingest_one()
        self.assertEqual((outcome.status, outcome.message), ("skipped", "Article already saved."))
        extract.assert_called_once()
        self.options["embedder"].embed_intelligence.assert_not_called()
        self.repository.save_intelligence.assert_not_called()
        self.repository.record_processing.assert_called_once()

    @patch("scripts.ingestion.pipeline.classify_match", side_effect=MatchError("Provider request failed."))
    def test_failed_match_saves_nothing_and_is_not_cached(self, classify):
        self.repository.find_similar_items.return_value = [SimilarItem("item-1", 0.9, {"title": 0.9})]
        outcome, _, _ = self.ingest_one()
        self.assertEqual((outcome.status, outcome.stage, outcome.message), ("failed", "match", "Provider request failed."))
        self.repository.save_intelligence.assert_not_called()
        self.repository.record_processing.assert_not_called()

    @patch("scripts.ingestion.pipeline.client_from_environment")
    @patch("scripts.ingestion.pipeline.PostgresRepository.from_environment")
    @patch("scripts.ingestion.pipeline.scrape_url", side_effect=RuntimeError("page failed"))
    def test_default_resources_are_closed_even_after_failure(self, scrape, repository, client):
        repository.return_value = self.repository
        client.return_value = self.client
        ingest_url(str(article("a").url), "source-id")
        self.repository.close.assert_called_once()
        self.client.client.close.assert_called_once()

    @patch("scripts.ingestion.pipeline.client_from_environment", side_effect=ValueError("Missing key"))
    @patch("scripts.ingestion.pipeline.PostgresRepository.from_environment")
    def test_owned_database_closes_if_client_setup_fails(self, repository, client):
        repository.return_value = self.repository
        with self.assertRaises(ValueError):
            ingest_source("source-id")
        self.repository.close.assert_called_once()
        self.repository.record_crawl_outcome.assert_not_called()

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


class DailyCrawlTests(unittest.TestCase):
    def run_batch(self, outcomes, method="crawl"):
        repository = Mock()
        repository.connection.execute.return_value.fetchall.return_value = [
            (str(index), f"Publisher {index}", method) for index in range(len(outcomes))
        ]
        output = io.StringIO()
        with patch.object(run_daily, "load_dotenv"), \
             patch.object(run_daily, "client_from_environment"), \
             patch.object(run_daily.PostgresRepository, "from_environment", return_value=repository), \
             patch.object(run_daily, "ingest_source", side_effect=outcomes) as ingest, \
             redirect_stdout(output):
            status = run_daily.main()
        events = [json.loads(line) for line in output.getvalue().splitlines()[1:]]
        repository.close.assert_called_once()
        self.assertEqual(ingest.call_count, len(outcomes))
        self.assertTrue(all(call.kwargs["diagnostics"] for call in ingest.call_args_list))
        return status, events, output.getvalue()

    def test_page_failure_logs_stage_and_continues_to_empty_source(self):
        failed = IngestionSummary("0", pages=[
            PageOutcome("https://example.com/private?token=hidden#secret", "failed", "access", "Blocked by robots.txt"),
        ], visited_urls=["https://example.com/private"])
        status, events, raw = self.run_batch([failed, IngestionSummary("1")])
        self.assertEqual(status, 1)
        failure = next(event for event in events if event["event"] == "page_failed")
        self.assertEqual(
            (failure["source_name"], failure["stage"], failure["message"], failure["page"]),
            ("Publisher 0", "access", "Blocked by robots.txt", "example.com/private"),
        )
        self.assertNotIn("hidden", raw)
        self.assertNotIn("https://example.com/private", raw)
        # Only the crawled source that found nothing gets the hint.
        hints = [event["source_id"] for event in events if event["event"] == "no_articles_discovered"]
        self.assertEqual(hints, ["1"])

    def test_feed_with_nothing_new_logs_its_collection_summary_without_a_warning(self):
        quiet = IngestionSummary("0", diagnostics=[
            {"event": "collection", "method": "feed", "announced": 10, "new": 0},
        ])
        status, events, _ = self.run_batch([quiet], method="feed")
        self.assertEqual(status, 0)
        collection = next(event for event in events if event["event"] == "collection")
        self.assertEqual((collection["source_name"], collection["announced"], collection["new"]), ("Publisher 0", 10, 0))
        self.assertFalse(any(event["event"] == "no_articles_discovered" for event in events))

    def test_exception_does_not_log_raw_details_or_stop_other_sources(self):
        status, events, raw = self.run_batch([
            RuntimeError("sensitive database credential"), IngestionSummary("1"),
        ])
        self.assertEqual(status, 1)
        self.assertNotIn("sensitive database credential", raw)
        self.assertTrue(any(event["event"] == "crawl_failed" for event in events))

    def test_run_errors_are_reported_as_failure(self):
        status, events, _ = self.run_batch([IngestionSummary("0", run_errors=["Outcome write failed"])])
        self.assertEqual(status, 1)
        completed = next(event for event in events if event["event"] == "crawl_completed")
        self.assertEqual(completed["run_errors"], ["Outcome write failed"])
        self.assertFalse(any(event["event"] == "no_articles_discovered" for event in events))


class TransactionConnection:
    """Exercise transaction boundaries with a deliberately failing second insert."""

    def __init__(self):
        self.autocommit = True
        self.info = SimpleNamespace(transaction_status=TransactionStatus.IDLE)
        self.rows = {}
        self.events = []
        self.calls = []
        self.fail_next_insert = False
        self.processed = {}
        self.articles = []

    @contextmanager
    def transaction(self):
        before = dict(self.rows)
        before_processed = dict(self.processed)
        self.events.append("begin")
        try:
            yield
        except Exception:
            self.rows = before
            self.processed = before_processed
            self.events.append("rollback")
            raise
        else:
            self.events.append("commit")

    def execute(self, sql, params):
        self.calls.append((sql, params))
        if "item_articles" in sql or "item_embeddings" in sql:
            if sql.startswith("INSERT INTO item_articles"):
                self.articles.append(params)
                return Mock(fetchone=lambda: ("article-id",))
            return Mock(fetchone=lambda: None, fetchall=lambda: [])
        if sql.startswith("UPDATE itel_items SET source_urls"):
            return Mock()
        if sql.startswith("SELECT source_id"):
            return Mock(fetchone=lambda: ("source-id", "https://example.com/news", True))
        if sql.startswith("SELECT content_hash"):
            record = self.processed.get(params[0])
            return Mock(fetchone=lambda: record)
        if sql.startswith("INSERT INTO processed_pages"):
            self.processed[params[0]] = params[1:]
            return Mock()
        if sql.startswith("SELECT 1"):
            return Mock(fetchone=lambda: (1,) if params[0] in self.rows else None)
        if sql.startswith("INSERT"):
            self.rows[params[1]] = params
            if self.fail_next_insert:
                self.fail_next_insert = False
                raise RuntimeError("Simulated insert failure")
            return Mock(fetchone=lambda: ("item-id",))
        return Mock()


class ProcessingCacheTests(unittest.TestCase):
    """Exercise repeated ingestion calls through the actual repository adapter."""

    def setUp(self):
        self.screen = self.enterContext(patch(
            "scripts.ingestion.pipeline.screen_article",
            return_value=ScreeningDecision(decision="uncertain", reason="Needs full text."),
        ))
        self.connection = TransactionConnection()
        self.repository = PostgresRepository(self.connection)
        self.page = article("cached")
        self.options = {
            "repository": self.repository, "client": Mock(), "embedder": no_match_embedder(),
        }
        self.relevance = "irrelevant"
        self.scrape = self.enterContext(patch(
            "scripts.ingestion.pipeline.scrape_url",
            side_effect=lambda url: ScrapeResult(str(self.page.url), "html", self.page),
        ))
        self.extract = self.enterContext(patch(
            "scripts.ingestion.pipeline.extract_intelligence", side_effect=self.assess,
        ))

    def assess(self, page, **options):
        if self.relevance == "relevant":
            return extraction(page)
        return ExtractionResult(
            article=page, relevance="irrelevant", relevance_reason="Unrelated content.", intelligence=None,
        )

    def ingest(self, **options):
        return ingest_url(str(self.page.url), "source-id", **self.options, **options)

    def change_text(self):
        self.page = self.page.model_copy(update={"article_text": "Updated child protection report."})

    def test_screen_rejection_is_cached_without_full_assessment(self):
        self.screen.return_value = ScreeningDecision(decision="irrelevant", reason="Sports results.")
        first = self.ingest()
        second = self.ingest()
        self.assertEqual(first.pages[0].stage, "screening")
        self.assertEqual(second.pages[0].stage, "cache_check")
        self.assertEqual((first.irrelevant, second.irrelevant), (1, 1))
        self.screen.assert_called_once()
        self.extract.assert_not_called()
        self.assertEqual(self.connection.rows, {})

    def test_metadata_change_invalidates_screen_rejection(self):
        self.screen.return_value = ScreeningDecision(decision="irrelevant", reason="Sports results.")
        self.ingest()
        self.page = self.page.model_copy(update={"meta_description": "Supporting survivors of childhood abuse."})
        self.screen.return_value = ScreeningDecision(decision="uncertain", reason="Needs full text.")
        self.relevance = "relevant"
        self.assertEqual(self.ingest().saved, 1)
        self.assertEqual(self.ingest().skipped, 1)
        self.assertEqual(self.screen.call_count, 2)
        self.extract.assert_called_once()

    def test_screen_failure_continues_to_full_assessment(self):
        self.screen.side_effect = ExtractionError("Screening unavailable")
        self.relevance = "relevant"
        self.assertEqual(self.ingest().saved, 1)
        self.extract.assert_called_once()

    def test_both_requests_failing_does_not_create_cache_entry(self):
        self.screen.side_effect = ExtractionError("Screening unavailable")
        self.extract.side_effect = ExtractionError("Full assessment unavailable")
        self.assertEqual(self.ingest().failed, 1)
        self.assertEqual(self.connection.processed, {})

    def test_screen_model_and_prompt_changes_invalidate_cache(self):
        self.screen.return_value = ScreeningDecision(decision="irrelevant", reason="Sports results.")
        self.ingest()
        self.ingest(screening_model="another-screening-model")
        with patch("scripts.ingestion.cache.SCREENING_PROMPT", "Revised conservative screen"):
            self.ingest(screening_model="another-screening-model")
        self.assertEqual(self.screen.call_count, 3)
        self.extract.assert_not_called()

    def test_blank_screening_model_is_rejected_before_fetching(self):
        with self.assertRaises(ValueError):
            self.ingest(screening_model="  ")
        self.scrape.assert_not_called()
        self.screen.assert_not_called()

    def test_unchanged_irrelevant_page_is_assessed_once_across_restarts(self):
        first = self.ingest()
        # Reopening a repository still finds the persisted decision.
        self.options["repository"] = PostgresRepository(self.connection)
        second = self.ingest()
        self.assertEqual((first.irrelevant, second.irrelevant), (1, 1))
        self.assertEqual(second.pages[0].stage, "cache_check")
        self.assertEqual(second.pages[0].message, "Unrelated content.")
        self.assertEqual(self.extract.call_count, 1)
        self.assertEqual(self.screen.call_count, 1)
        self.assertEqual(self.scrape.call_count, 2)
        self.assertEqual(self.connection.rows, {})

    def test_changed_rejected_content_can_become_relevant(self):
        self.ingest()
        self.change_text()
        self.relevance = "relevant"
        changed = self.ingest()
        unchanged = self.ingest()
        self.assertEqual((changed.saved, unchanged.skipped), (1, 1))
        self.assertEqual(self.extract.call_count, 2)
        record = self.repository.get_processed_page(str(self.page.url))
        self.assertEqual(record.relevance, "relevant")
        self.assertEqual(record.content_hash, article_hash(self.page))
        self.assertEqual(len(self.connection.processed), 1)

    def test_saved_page_is_reassessed_if_its_text_changes(self):
        self.relevance = "relevant"
        self.assertEqual(self.ingest().saved, 1)
        self.assertEqual(self.ingest().skipped, 1)
        self.change_text()
        self.relevance = "irrelevant"
        self.assertEqual(self.ingest().irrelevant, 1)
        self.assertEqual(self.ingest().pages[0].stage, "cache_check")
        self.assertEqual(self.extract.call_count, 2)
        # This change does not delete or rewrite existing library entries.
        self.assertEqual(len(self.connection.rows), 1)

    def test_changed_model_prompt_and_schema_invalidate_decisions(self):
        self.ingest()
        self.ingest(model="another-model")
        with patch("scripts.ingestion.cache.SYSTEM_PROMPT", "Revised relevance rubric"):
            self.ingest(model="another-model")
        with patch("scripts.ingestion.cache.ExtractedIntelligenceAssessment.model_json_schema", return_value={"revision": 2}):
            self.ingest(model="another-model")
        self.assertEqual(self.extract.call_count, 4)

    def test_model_failure_does_not_cache_and_can_be_retried(self):
        self.extract.side_effect = ExtractionError("Provider unavailable")
        self.assertEqual(self.ingest().failed, 1)
        self.assertEqual(self.connection.processed, {})
        self.extract.side_effect = self.assess
        self.assertEqual(self.ingest().irrelevant, 1)
        self.assertEqual(self.extract.call_count, 2)

    def test_failed_save_does_not_cache_relevant_decision(self):
        self.relevance = "relevant"
        self.connection.fail_next_insert = True
        self.assertEqual(self.ingest().failed, 1)
        self.assertEqual(self.connection.rows, {})
        self.assertEqual(self.connection.processed, {})
        self.assertEqual(self.ingest().saved, 1)
        self.assertEqual(self.extract.call_count, 2)

    def test_removed_saved_item_is_not_hidden_by_relevant_cache(self):
        self.relevance = "relevant"
        self.ingest()
        self.connection.rows.clear()
        self.assertEqual(self.ingest().saved, 1)
        self.assertEqual(self.extract.call_count, 2)

    def test_saved_item_remains_saved_if_cache_write_fails(self):
        self.relevance = "relevant"
        with patch.object(self.repository, "record_processing", side_effect=RuntimeError("Cache unavailable")):
            result = self.ingest()
        self.assertEqual((result.saved, result.failed), (1, 0))
        self.assertIn("cache write failed", result.pages[0].message)
        self.assertEqual(len(self.connection.rows), 1)
        self.assertEqual(self.connection.processed, {})

    def test_irrelevant_cache_write_failure_is_retryable(self):
        with patch.object(self.repository, "record_processing", side_effect=RuntimeError("Cache unavailable")):
            result = self.ingest()
        self.assertEqual(result.failed, 1)
        self.assertEqual(result.pages[0].stage, "cache_save")
        self.assertEqual(self.connection.processed, {})
        self.assertEqual(self.ingest().irrelevant, 1)
        self.assertEqual(self.extract.call_count, 2)

    def test_only_articles_needing_a_model_call_count_toward_the_limit(self):
        changed = self.page.model_copy(update={"article_text": "Rewritten text"})
        with patch("scripts.ingestion.pipeline.crawl_site") as crawl:
            crawl.return_value = CrawlResult("https://example.com/news")
            ingest_source("source-id", **self.options)
            is_new = crawl.call_args.kwargs["is_new_article"]
        self.assertTrue(is_new(self.page))
        self.ingest()
        self.assertFalse(is_new(self.page))
        self.assertTrue(is_new(changed))
        with patch.object(self.repository, "get_processed_page", side_effect=RuntimeError("Unavailable")):
            self.assertTrue(is_new(self.page))

    def test_source_ingestion_uses_the_same_cache(self):
        crawl = CrawlResult("https://example.com/news", pages=[self.page])
        with patch("scripts.ingestion.pipeline.crawl_site", return_value=crawl):
            first = ingest_source("source-id", **self.options)
            second = ingest_source("source-id", **self.options)
        self.assertEqual((first.irrelevant, second.irrelevant), (1, 1))
        self.assertEqual(self.extract.call_count, 1)
        self.assertTrue(second.last_crawled_at_updated)

    def test_existing_library_row_without_cache_is_assessed_once(self):
        self.relevance = "relevant"
        self.repository.save_intelligence("source-id", extraction(self.page))
        self.assertEqual(self.ingest().skipped, 1)
        self.assertEqual(self.ingest().pages[0].stage, "cache_check")
        self.assertEqual(self.extract.call_count, 1)

    def test_final_normalized_url_is_used_as_cache_key(self):
        self.ingest()
        record = self.repository.get_processed_page(str(self.page.url) + "#section")
        self.assertEqual(record.relevance, "irrelevant")
        self.assertEqual(len(self.connection.processed), 1)



class RepositoryTests(unittest.TestCase):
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

    def test_repository_refuses_irrelevant_results_before_transaction(self):
        connection = TransactionConnection()
        repository = PostgresRepository(connection)
        with self.assertRaises(ValueError):
            repository.save_intelligence("source-id", ExtractionResult(
                article=article("sports"), relevance="irrelevant",
                relevance_reason="Sports results.", intelligence=None,
            ))
        self.assertEqual(connection.calls, [])
        self.assertEqual(connection.events, [])

    def test_failed_save_rolls_back_only_its_transaction_and_next_save_works(self):
        connection = TransactionConnection()
        repository = PostgresRepository(connection)
        repository.save_intelligence("source-id", extraction(article("a")))
        connection.fail_next_insert = True
        with self.assertRaises(RuntimeError):
            repository.save_intelligence("source-id", extraction(article("b")))
        repository.save_intelligence("source-id", extraction(article("c")))
        self.assertEqual(set(connection.rows), {str(article("a").url), str(article("c").url)})
        self.assertEqual(connection.events, ["begin", "commit", "begin", "rollback", "begin", "commit"])

    def test_locations_are_saved_with_the_item_and_failure_rolls_everything_back(self):
        connection = TransactionConnection()
        repository = PostgresRepository(connection)
        result = extraction(article("location"))
        from scripts.intelligence.models import Geography, ExtractedLocation, StandardizedUSLocation
        result.intelligence.geography = [Geography(
            raw_extracted=ExtractedLocation(country_code="US", state="CA", city="Oakland", county=None, region=None),
            standardized=StandardizedUSLocation(country_code="US", state_code="CA", city="Oakland", county="Alameda", county_fips="06001", regions=["West", "West Coast"], status="resolved"),
        )]
        original = connection.execute
        def execute(sql, params):
            if "INSERT INTO item_locations" in sql:
                connection.calls.append((sql, params))
                raise RuntimeError("Location write failed")
            return original(sql, params)
        connection.execute = execute
        with self.assertRaisesRegex(RuntimeError, "Location write failed"):
            repository.save_intelligence("source-id", result)
        self.assertEqual(connection.rows, {})
        self.assertEqual(connection.events, ["begin", "rollback"])
        values = connection.calls[-1][1]
        self.assertEqual(values[2:7], ("US", "CA", "06001", "Alameda", "Oakland"))
        self.assertEqual(values[7], ["West", "West Coast"])
        self.assertEqual(json.loads(values[1])["city"], "Oakland")

    def test_save_preserves_classifications_and_rechecks_duplicate_under_lock(self):
        connection = TransactionConnection()
        repository = PostgresRepository(connection)
        result = extraction(article("a"))
        self.assertEqual(repository.save_intelligence("source-id", result), "item-id")
        self.assertIsNone(repository.save_intelligence("source-id", result))
        inserts = [
            (sql, values) for sql, values in connection.calls
            if sql.startswith("INSERT INTO itel_items")
        ]
        self.assertEqual(len(inserts), 1)
        # The item's first article is recorded with it, without the article's text.
        self.assertEqual(len(connection.articles), 1)
        self.assertNotIn(result.article.article_text, connection.articles[0])
        self.assertEqual(json.loads(inserts[0][1][6]), ["Discord", "Telegram"])
        self.assertIn("pg_advisory_xact_lock", connection.calls[0][0])


if __name__ == "__main__":
    unittest.main()
