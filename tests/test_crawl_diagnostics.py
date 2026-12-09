import io
import json
import unittest
from unittest.mock import MagicMock, patch

import requests

from scripts.models import Article
from scripts.scraper.crawler import crawl_site
from scripts.scraper.diagnostics import page_address


def fake_extract(html, url):
    return Article(url=url, article_text="Article body")


class CrawlDiagnosticsTests(unittest.TestCase):
    def session(self, pages, robots="User-agent: *\nAllow: /"):
        session = MagicMock()

        def response(url, **kwargs):
            result = requests.Response()
            result.url = url
            result.status_code = 200
            text = robots if url.endswith("/robots.txt") else pages.get(url, "<html></html>")
            result.headers["Content-Type"] = "text/html; charset=utf-8"
            result.raw = io.BytesIO(text.encode())
            return result

        session.get.side_effect = response
        return session

    def crawl(self, session, **kwargs):
        with (
            patch("scripts.scraper.fetcher.ensure_public_url"),
            patch("scripts.scraper.crawler.ensure_public_url"),
            patch("scripts.scraper.scraper.extract_page", side_effect=fake_extract),
        ):
            return crawl_site(
                "https://example.com/news", session=session, request_delay=0,
                include_seed=False, **kwargs,
            )

    def test_reports_page_details_and_link_decisions(self):
        session = self.session({
            "https://example.com/news": """
                <title>News &amp; Updates</title>
                <a href='/news/story?token=hidden'>Article</a>
                <a href='/unusual-story'>Root article excluded by policy</a>
                <a href='/resources'>Listing</a>
                <a href='https://other.example/news/story'>External</a>
            """,
        })
        result = self.crawl(session, diagnostics=True)
        seed = result.diagnostics[0]
        self.assertEqual(seed["page_kind"], "listing")
        self.assertEqual(seed["http_status"], 200)
        self.assertEqual(seed["page_title"], "News & Updates")
        self.assertEqual(
            seed["link_counts"],
            {"article": 1, "filtered_out": 1, "listing": 1, "outside_hostname": 1},
        )
        self.assertEqual(seed["link_samples"]["filtered_out"], ["example.com/unusual-story"])
        story = next(d for d in result.diagnostics if d.get("page") == "example.com/news/story")
        self.assertEqual(story["page_kind"], "article_candidate")
        self.assertEqual(story["text_extraction"], "succeeded")
        self.assertNotIn("hidden", json.dumps(result.diagnostics))

    def test_records_failure_stage_for_blocked_page(self):
        session = self.session({}, robots="User-agent: *\nDisallow: /")
        result = self.crawl(session, diagnostics=True)
        self.assertEqual(result.diagnostics[0]["status"], "failed")
        self.assertEqual(result.diagnostics[0]["stage"], "access")

    def test_page_budget_reports_remaining_queue(self):
        session = self.session({"https://example.com/news": "<a href='/news/story'>Story</a>"})
        result = self.crawl(session, max_pages=1, diagnostics=True)
        self.assertTrue(result.diagnostics[-1]["page_budget_reached"])
        self.assertEqual(result.diagnostics[-1]["queued_pages_remaining"], 1)

    def test_diagnostics_off_by_default_and_crawl_unchanged(self):
        session = self.session({"https://example.com/news": "<a href='/news/story'>Story</a>"})
        result = self.crawl(session)
        self.assertEqual(result.diagnostics, [])
        self.assertEqual([str(page.url) for page in result.pages], ["https://example.com/news/story"])

    def test_page_address_omits_credentials_query_and_fragment(self):
        self.assertEqual(
            page_address("https://user:password@example.com/news/story?key=secret#fragment"),
            "example.com/news/story",
        )
        self.assertEqual(page_address("http://[broken"), "[invalid URL]")


if __name__ == "__main__":
    unittest.main()
