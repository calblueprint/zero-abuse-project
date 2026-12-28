"""Verify scraping, traversal, access rules, and failures offline."""

import json
import os
import socket
import unittest
from datetime import datetime, timezone
from unittest.mock import patch

import requests

from scripts.models import Article
from scripts.scraper.article_detection import article_signal
from scripts.scraper.connectors import discover
from scripts.scraper.crawler import (
    crawl_site,
    discover_links,
    is_article_url,
    is_discovery_url,
    normalize_url,
    page_address,
    safe_message,
    scrape_pages,
)
from scripts.scraper.extractor import ExtractionError, extract_page
from scripts.scraper.fetcher import FetchError, UnsafeUrlError, fetch_page_result, is_valid_url
from scripts.scraper.scraper import scrape_url

ROOT = "https://site.test"


def public_dns(_hostname, port, **_kwargs):
    """Resolve fixture hostnames to a public address without using the network."""
    return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", port))]


def article(title="Fixture article", links=()):
    body = "This public report explains the evidence and findings in detail. " * 12
    anchors = "".join(f'<a href="{url}">Read more</a>' for url in links)
    return (
        f"<html><head><title>{title}</title></head><body><nav>Home Contact</nav>"
        f"<article><h1>{title}</h1><p>{body}</p>{anchors}</article>"
        "<footer>Copyright</footer></body></html>"
    )


def category(links=(), head=""):
    """A listing whose teasers total far more words than one article body needs."""
    cards = "".join(
        f'<article><h3><a href="{url}">Story</a></h3><p>{"A short teaser about it. " * 6}</p></article>'
        for url in [*links, *["https://other.test/story"] * 12]
    )
    return f"<html><head><title>National</title>{head}</head><body><h1>National</h1>{cards}</body></html>"


class FixtureSession:
    """Requests-compatible fixture client; unexpected network requests fail."""

    def __init__(self, pages, robots="User-agent: *\nAllow: /\n"):
        self.pages = {ROOT + "/robots.txt": robots, **pages}
        self.calls = []
        self.closed = False

    def close(self):
        self.closed = True

    def get(self, url, **kwargs):
        self.calls.append(url)
        if kwargs.get("allow_redirects") is not False:
            raise AssertionError("Redirects must be inspected before being followed")
        if kwargs.get("stream") is not True:
            raise AssertionError("Responses must be streamed so size limits can be enforced")
        value = self.pages[url]
        if isinstance(value, Exception):
            raise value
        status, headers, text = value if isinstance(value, tuple) else (
            200, {"Content-Type": "text/html"}, value,
        )
        response = requests.Response()
        response.status_code = status
        response.headers.update(headers)
        response.url = url
        response.encoding = requests.utils.get_encoding_from_headers(response.headers)
        response._content = text.encode("utf-8")
        response._content_consumed = True
        return response


class PublicNetworkTestCase(unittest.TestCase):
    """Provide deterministic public DNS for offline request tests."""

    def setUp(self):
        super().setUp()
        resolver = patch("scripts.scraper.fetcher.socket.getaddrinfo", side_effect=public_dns)
        resolver.start()
        self.addCleanup(resolver.stop)


class CrawlerTests(PublicNetworkTestCase):
    def crawl(self, pages, **options):
        session = FixtureSession(pages, options.pop("robots", "User-agent: *\nAllow: /\n"))
        result = crawl_site(ROOT + "/blog", session=session, request_delay=0, **options)
        return result, session

    def test_source_mode_traverses_seed_without_returning_listing_as_article(self):
        result, _ = self.crawl({
            ROOT + "/blog": article(links=["/blog/a"]),
            ROOT + "/blog/a": article(),
        }, include_seed=False)
        self.assertEqual([str(page.url) for page in result.pages], [ROOT + "/blog/a"])
        self.assertEqual(result.visited_urls, [ROOT + "/blog", ROOT + "/blog/a"])

    def test_unexpected_extractor_failure_does_not_stop_next_page(self):
        from scripts.scraper.scraper import scrape_url as real_scrape

        def scrape(url, **kwargs):
            if url.endswith("/blog/bad"):
                raise RuntimeError("Unexpected parser error")
            return real_scrape(url, **kwargs)

        with patch("scripts.scraper.crawler.scrape_url", side_effect=scrape):
            result, _ = self.crawl({
                ROOT + "/blog": article(links=["/blog/bad", "/blog/good"]),
                ROOT + "/blog/good": article(),
            }, include_seed=False)
        self.assertEqual([str(page.url) for page in result.pages], [ROOT + "/blog/good"])
        self.assertEqual(result.failures[0].url, ROOT + "/blog/bad")

    def test_breadth_first_page_budget_and_duplicate_links(self):
        pages = {
            ROOT + "/blog": article(
                links=[
                    "/blog/a#heading",
                    "/blog/b",
                    "/blog/a",
                    "https://other.test/blog/x",
                    "/login",
                    "/blog/file.pdf",
                ]
            ),
            ROOT + "/blog/a": article(links=["/blog/c", "/blog/b"]),
            ROOT + "/blog/b": article(links=["/blog/d"]),
            ROOT + "/blog/c": article(links=["/blog/e"]),
        }
        result, session = self.crawl(pages, max_pages=4, max_depth=2)
        expected = [ROOT + path for path in ["/blog", "/blog/a", "/blog/b", "/blog/c"]]
        self.assertEqual(result.visited_urls, expected)
        self.assertEqual([str(page.url) for page in result.pages], expected[1:])
        self.assertEqual(session.calls, [ROOT + "/robots.txt", *expected])
        self.assertFalse(result.failures)
        self.assertNotIn("Copyright", result.pages[0].article_text)

    def test_article_limit_ignores_listings_failures_and_known_articles(self):
        pages = {
            ROOT + "/blog": article(links=["/tags/a", "/missing", "/known", "/new-1", "/new-2", "/new-3"]),
            ROOT + "/tags/a": category(),
            ROOT + "/missing": (404, {"Content-Type": "text/html"}, ""),
            **{ROOT + path: article() for path in ["/known", "/new-1", "/new-2", "/new-3"]},
        }
        result, session = self.crawl(
            pages, max_articles=2, is_new_article=lambda page: not str(page.url).endswith("/known"),
        )
        # The known article is returned, so a changed one is still noticed.
        self.assertEqual(
            [str(page.url) for page in result.pages],
            [ROOT + path for path in ["/known", "/new-1", "/new-2"]],
        )
        self.assertNotIn(ROOT + "/new-3", session.calls)

        result, _ = self.crawl(pages, max_articles=2)
        self.assertEqual([str(page.url) for page in result.pages], [ROOT + "/known", ROOT + "/new-1"])

    def test_page_limit_stops_a_crawl_that_finds_no_articles(self):
        pages = {ROOT + "/blog": article(links=[f"/tags/{n}" for n in range(9)])}
        pages.update({ROOT + f"/tags/{n}": category() for n in range(9)})
        result, _ = self.crawl(pages, max_pages=4)
        self.assertEqual((len(result.visited_urls), result.pages), (4, []))

    def test_listings_at_the_maximum_depth_are_not_requested(self):
        pages = {
            ROOT + "/blog": article(links=["/tags/a", "/story"]),
            ROOT + "/tags/a": category(links=["/tags/b", "/deep-story"]),
            ROOT + "/story": article("Story"),
            ROOT + "/deep-story": article("Deep story"),
        }
        result, session = self.crawl(pages, max_depth=2, diagnostics=True)
        self.assertEqual([page.title for page in result.pages], ["Story", "Deep story"])
        self.assertNotIn(ROOT + "/tags/b", session.calls)
        self.assertEqual(result.diagnostics[1]["link_counts"]["listing_too_deep"], 1)

    def test_depth_limit_and_custom_article_filter(self):
        pages = {
            ROOT + "/blog": article(links=["/features/story"]),
            ROOT + "/features/story": article(links=["/features/deeper"]),
        }
        result, _ = self.crawl(
            pages,
            max_depth=1,
            article_filter=lambda url: "/features/" in url,
        )
        self.assertEqual(len(result.pages), 1)
        result, _ = self.crawl(pages, max_depth=0)
        self.assertEqual(len(result.visited_urls), 1)

    def test_discovery_listing_reaches_articles_without_becoming_result(self):
        seed = ROOT + "/investigations/ncmec"
        listing = ROOT + "/newsroom/releases"
        story = ROOT + "/newsroom/releases/2026/09/story"
        session = FixtureSession({
            seed: article("Seed page", links=[listing]),
            listing: article("Release listing", links=[story]),
            story: article("Release story"),
        })

        result = crawl_site(seed, session=session, request_delay=0, max_depth=2)

        self.assertEqual(result.visited_urls, [seed, listing, story])
        self.assertEqual(
            [page.title for page in result.pages],
            ["Seed page", "Release story"],
        )
        self.assertFalse(result.failures)

    def test_discovery_page_extraction_failure_is_not_reported(self):
        seed = ROOT + "/investigations/ncmec"
        listing = ROOT + "/newsroom/releases"
        story = ROOT + "/newsroom/releases/2026/09/story"
        session = FixtureSession({
            seed: article("Seed page", links=[listing]),
            listing: f'<html><nav><a href="{story}">Release</a></nav></html>',
            story: article("Release story"),
        })

        result = crawl_site(seed, session=session, request_delay=0, max_depth=2)

        self.assertEqual([page.title for page in result.pages], ["Seed page", "Release story"])
        self.assertFalse(result.failures)

    def test_custom_follow_filter_can_traverse_source_specific_index(self):
        seed = ROOT + "/start"
        listing = ROOT + "/features"
        story = ROOT + "/features/story"
        session = FixtureSession({
            seed: article("Seed page", links=[listing]),
            listing: article("Feature listing", links=[story]),
            story: article("Feature story"),
        })

        result = crawl_site(
            seed,
            session=session,
            request_delay=0,
            max_depth=2,
            article_filter=lambda url: url.endswith("/story"),
            follow_filter=lambda url: url.endswith("/features"),
        )

        self.assertEqual(result.visited_urls, [seed, listing, story])
        self.assertEqual([page.title for page in result.pages], ["Feature story"])

    def test_broad_paths_and_category_pagination_are_discovered(self):
        result, _ = self.crawl({
            ROOT + "/blog": article(links=["/category/safety", "/help-for-survivors"]),
            ROOT + "/category/safety": article(links=["/category/safety?page=2"]),
            ROOT + "/help-for-survivors": article("Support resource"),
            ROOT + "/category/safety?page=2": article(links=["/unusual-slug"]),
            ROOT + "/unusual-slug": article("Guidance"),
        }, max_depth=3)
        self.assertEqual([page.title for page in result.pages], ["Support resource", "Guidance"])
        self.assertEqual(len(result.visited_urls), 5)
        self.assertFalse(result.failures)

    def test_query_variations_are_bounded(self):
        result, session = self.crawl({
            ROOT + "/blog": article(links=[f"/archive?page={n}" for n in range(10)]),
            **{ROOT + f"/archive?page={n}": article() for n in range(3)},
        }, max_query_variants=3)
        self.assertEqual(len(result.visited_urls), 4)
        self.assertEqual(result.pages, [])
        self.assertFalse(result.failures)

    def test_seed_can_explicitly_be_included(self):
        result, _ = self.crawl({ROOT + "/blog": article()}, include_seed=True)
        self.assertEqual([str(page.url) for page in result.pages], [ROOT + "/blog"])

    def test_unexpected_extraction_failure_does_not_abort_other_pages(self):
        pages = {
            ROOT + "/blog": article(links=["/broken", "/good"]),
            ROOT + "/good": article("Good resource"),
        }
        original = scrape_url

        def scrape(url, **options):
            if url.endswith("/broken"):
                raise ValueError("Bad parser output")
            return original(url, **options)

        with patch("scripts.scraper.crawler.scrape_url", side_effect=scrape):
            result, _ = self.crawl(pages)
        self.assertEqual([page.title for page in result.pages], ["Good resource"])
        self.assertEqual(result.failures[0].stage, "extract")

    def test_redirect_from_candidate_to_index_does_not_return_index(self):
        result, _ = self.crawl({
            ROOT + "/blog": article(links=["/old-story"]),
            ROOT + "/old-story": (302, {"Location": "/news"}, ""),
            ROOT + "/news": article("News listing"),
        })
        self.assertEqual(result.pages, [])

    def test_default_depth_reaches_document_through_listing(self):
        result, _ = self.crawl({
            ROOT + "/blog": article(links=["/tags/safety"]),
            ROOT + "/tags/safety": article(links=["/guide"]),
            ROOT + "/guide": article("Safety guide"),
        })
        self.assertEqual([page.title for page in result.pages], ["Safety guide"])

    def test_each_page_is_scraped_through_scrape_url(self):
        pages = {
            ROOT + "/blog": article(links=["/blog/story"]),
            ROOT + "/blog/story": article(),
        }
        with patch("scripts.scraper.crawler.scrape_url", wraps=scrape_url) as scrape:
            result, _ = self.crawl(pages)
        self.assertEqual([call.args[0] for call in scrape.call_args_list], result.visited_urls)
        self.assertEqual(len(result.pages), 1)

    def test_fetch_failure_counts_towards_budget_and_does_not_stop_crawl(self):
        pages = {
            ROOT + "/blog": article(links=["/blog/broken", "/blog/good"]),
            ROOT + "/blog/broken": requests.ConnectionError("fixture failure"),
            ROOT + "/blog/good": article(),
        }
        result, _ = self.crawl(pages, max_pages=3)
        self.assertEqual(len(result.pages), 1)
        self.assertEqual(result.failures[0].stage, "fetch")
        self.assertEqual(len(result.visited_urls), 3)

    def test_links_followed_even_when_seed_has_no_extractable_content(self):
        result, _ = self.crawl({
            ROOT + "/blog": '<html><body><nav><a href="/blog/story">Menu</a></nav></body></html>',
            ROOT + "/blog/story": article(),
        })
        self.assertFalse(result.failures)
        self.assertEqual([str(page.url) for page in result.pages], [ROOT + "/blog/story"])

    def test_robots_disallow_prevents_request_and_other_pages_continue(self):
        result, session = self.crawl({
            ROOT + "/blog": article(links=["/blog/private", "/blog/public"]),
            ROOT + "/blog/public": article(),
        }, robots="User-agent: *\nDisallow: /blog/private\n")
        self.assertNotIn(ROOT + "/blog/private", session.calls)
        self.assertEqual(result.failures[0].stage, "access")
        self.assertEqual(len(result.pages), 1)

    def test_robots_unavailable_fails_closed(self):
        session = FixtureSession({}, robots=(503, {}, "Unavailable"))
        result = crawl_site(ROOT + "/blog", session=session, request_delay=0)
        self.assertEqual(session.calls, [ROOT + "/robots.txt"])
        self.assertEqual(result.failures[0].stage, "access")

    def test_missing_robots_allows_crawl_and_rate_limit_blocks_it(self):
        for status, allowed in [(404, True), (429, False)]:
            with self.subTest(status=status):
                result, session = self.crawl(
                    {ROOT + "/blog": article()}, robots=(status, {}, ""),
                )
                self.assertEqual(ROOT + "/blog" in result.visited_urls and not result.failures, allowed)
                self.assertEqual(ROOT + "/blog" in session.calls, allowed)

    def test_redirect_final_url_is_used_for_relative_links(self):
        result, session = self.crawl({
            ROOT + "/blog": (302, {"Location": "/blog/"}, ""),
            ROOT + "/blog/": article(links=["story"]),
            ROOT + "/blog/story": article(),
        })
        self.assertEqual(str(result.pages[0].url), ROOT + "/blog/story")
        self.assertEqual(session.calls.count(ROOT + "/robots.txt"), 1)

    def test_redirect_cannot_cross_hostname_or_bypass_robots(self):
        for location in ["https://other.test/blog/story", "/private", ROOT + "/blog/../private"]:
            with self.subTest(location=location):
                result, session = self.crawl({
                    ROOT + "/blog": (302, {"Location": location}, ""),
                }, robots="User-agent: *\nDisallow: /private\n")
                self.assertEqual(result.failures[0].stage, "access")
                self.assertEqual(session.calls, [ROOT + "/robots.txt", ROOT + "/blog"])

    def test_redirect_to_queued_page_is_not_fetched_twice(self):
        result, session = self.crawl({
            ROOT + "/blog": article(links=["/blog/alias", "/blog/story"]),
            ROOT + "/blog/alias": (301, {"Location": "/blog/story"}, ""),
            ROOT + "/blog/story": article(),
        })
        self.assertEqual(session.calls.count(ROOT + "/blog/story"), 1)
        self.assertEqual(len(result.pages), 1)

    def test_crawl_delay_is_honored(self):
        session = FixtureSession(
            {ROOT + "/blog": article()},
            robots="User-agent: *\nCrawl-delay: 2\n",
        )
        with patch("scripts.scraper.crawler.time.sleep") as sleep:
            crawl_site(ROOT + "/blog", session=session, request_delay=0)
        self.assertTrue(any(call.args[0] > 1 for call in sleep.call_args_list))

    def test_non_html_content_is_recorded_as_failure(self):
        result, _ = self.crawl({
            ROOT + "/blog": (200, {"Content-Type": "application/pdf"}, "not HTML"),
        })
        self.assertEqual(result.failures[0].stage, "fetch")
        self.assertFalse(result.pages)

    def test_invalid_limits_and_urls(self):
        for kwargs in [
            {"max_pages": 0},
            {"max_articles": 0},
            {"max_depth": -1},
            {"request_delay": float("nan")},
            {"timeout": 0},
            {"max_response_bytes": 0},
            {"max_query_variants": 0},
        ]:
            with self.subTest(kwargs=kwargs), self.assertRaises(ValueError):
                crawl_site(ROOT, **kwargs)
        with self.assertRaises(ValueError):
            crawl_site("not-a-url")


NOW = datetime(2026, 12, 12, tzinfo=timezone.utc)
XML = {"Content-Type": "application/rss+xml; charset=UTF-8"}
RSS = """<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Fixture</title><link>https://site.test</link>
<item><title>New &amp; relevant</title><link>/news/new</link>
  <description>&lt;p&gt;A &lt;b&gt;sextortion&lt;/b&gt; warning.&lt;/p&gt;</description>
  <pubDate>Thu, 10 Dec 2026 09:00:00 +0000</pubDate></item>
<item><title>Duplicate</title><link>https://site.test/news/new</link></item>
<item><title>Quarterly earnings</title><link>https://site.test/news/earnings</link>
  <pubDate>Thu, 10 Dec 2026 09:00:00 +0000</pubDate></item>
<item><title>Old sextortion story</title><link>https://site.test/news/old</link>
  <pubDate>Mon, 02 Nov 2026 09:00:00 +0000</pubDate></item>
</channel></rss>"""
ATOM = """<feed xmlns="http://www.w3.org/2005/Atom">
<entry><title>Atom entry</title><link rel="self" href="https://site.test/self"/>
  <link rel="alternate" href="https://site.test/news/atom"/>
  <summary>Short summary</summary><updated>2026-12-09T10:00:00Z</updated></entry></feed>"""
SITEMAP_INDEX = """<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<sitemap><loc>https://site.test/sitemap-old.xml</loc><lastmod>2020-01-01</lastmod></sitemap>
<sitemap><loc>https://site.test/sitemap-new.xml</loc><lastmod>2026-12-11</lastmod></sitemap>
</sitemapindex>"""
SITEMAP = """<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<url><loc>https://site.test/news/older</loc><lastmod>2026-12-05</lastmod></url>
<url><loc>https://site.test/news/newest</loc><lastmod>2026-12-11T08:00:00+00:00</lastmod></url>
<url><loc>https://site.test/news/archived</loc><lastmod>2024-01-01</lastmod></url>
<url><loc>https://site.test/news/undated</loc></url>
<url><loc>https://site.test/news</loc><lastmod>2026-12-11</lastmod></url>
</urlset>"""


class ConnectorTests(PublicNetworkTestCase):
    def discover(self, method, pages, config=None, url=ROOT + "/source"):
        session = FixtureSession(pages)
        found = discover(method, url, config, request_delay=0, session=session, now=NOW)
        return found, session

    def test_feed_keeps_recent_matching_entries_once(self):
        found, _ = self.discover("feed", {ROOT + "/source": (200, XML, RSS)}, {"keywords": ["Sextortion"]})
        self.assertEqual([candidate.url for candidate in found], [ROOT + "/news/new"])
        self.assertEqual(found[0].title, "New & relevant")
        self.assertEqual(found[0].summary, "A sextortion warning.")
        self.assertEqual(found[0].published_at, datetime(2026, 12, 10, 9, tzinfo=timezone.utc))

    def test_atom_uses_the_alternate_link_and_no_filter_keeps_everything(self):
        found, _ = self.discover("feed", {ROOT + "/source": (200, XML, ATOM)})
        self.assertEqual([(c.url, c.summary) for c in found], [(ROOT + "/news/atom", "Short summary")])

    def test_sitemap_index_is_followed_to_recently_edited_articles(self):
        found, session = self.discover("sitemap", {
            ROOT + "/source": (200, XML, SITEMAP_INDEX),
            ROOT + "/sitemap-new.xml": (200, XML, SITEMAP),
            ROOT + "/sitemap-old.xml": (200, XML, "<urlset/>"),
        })
        self.assertEqual([c.url for c in found], [ROOT + "/news/newest", ROOT + "/news/older"])
        self.assertEqual({c.published_at for c in found}, {None})
        self.assertEqual(session.calls[:2], [ROOT + "/source", ROOT + "/sitemap-new.xml"])

    def test_doj_adapter_keeps_wanted_topics_or_keywords_with_full_text(self):
        def release(name, topic, body):
            return {
                "url": f"https://site.test/pr/{name}", "title": name, "teaser": "",
                "date": str(int(NOW.timestamp()) - 3600), "topic": topic, "body": f"<p>{body}</p>",
            }

        page = json.dumps({"results": [
            release("tagged", [{"name": "Project Safe Childhood"}], "Sentenced."),
            release("untagged", "", "Charged with child exploitation."),
            release("unrelated", [{"name": "Tax"}], "Tax fraud."),
        ]})
        api = ROOT + "/source?pagesize=50&sort=date&direction=DESC&page=0"
        found, session = self.discover("api", {api: (200, {"Content-Type": "application/json"}, page)}, {
            "adapter": "doj", "pages": 1,
            "topics": ["project safe childhood"], "keywords": ["child exploitation"],
        })
        self.assertEqual([c.title for c in found], ["tagged", "untagged"])
        self.assertEqual(found[1].text, "Charged with child exploitation.")
        self.assertEqual(found[0].tags, ("Project Safe Childhood",))
        self.assertEqual(session.calls, [api])

    def test_bad_settings_raise_before_requests_and_bad_responses_fail_the_fetch(self):
        for method, url, config in [
            ("listing", ROOT, {}), ("feed", None, {}), ("api", None, {"adapter": "unknown"}),
        ]:
            with self.assertRaises(ValueError):
                discover(method, url, config, session=FixtureSession({}))
        for method, headers, body, config in [
            ("api", {"Content-Type": "application/json"}, "<html>", {"adapter": "doj"}),
            ("feed", {"Content-Type": "text/html"}, RSS, {}),
            ("feed", XML, "", {}),
        ]:
            pages = {
                ROOT + "/source": (200, headers, body),
                ROOT + "/source?pagesize=50&sort=date&direction=DESC&page=0": (200, headers, body),
            }
            with self.assertRaises(FetchError):
                self.discover(method, pages, config)

    def test_listed_pages_are_scraped_under_robots_rules_without_following_links(self):
        session = FixtureSession({
            ROOT + "/news/a": article(links=["/news/linked"]),
            ROOT + "/news/empty": "<html><body></body></html>",
        }, robots="User-agent: *\nDisallow: /private/\n")
        result = scrape_pages(
            [ROOT + "/news/a", ROOT + "/private/b", ROOT + "/news/empty"],
            request_delay=0, session=session,
        )
        self.assertEqual([str(page.url) for page in result.pages], [ROOT + "/news/a"])
        self.assertEqual(
            [(failure.url, failure.stage) for failure in result.failures],
            [(ROOT + "/private/b", "access"), (ROOT + "/news/empty", "extract")],
        )
        self.assertNotIn(ROOT + "/news/linked", session.calls)


class CrawlDiagnosticsTests(PublicNetworkTestCase):
    def crawl(self, pages, robots="User-agent: *\nAllow: /\n", **options):
        session = FixtureSession(pages, robots)
        return crawl_site(ROOT + "/blog", session=session, request_delay=0, **options)

    def test_reports_page_details_and_link_decisions(self):
        result = self.crawl({
            ROOT + "/blog": """<html><head><title>News &amp; Updates</title></head><body>
                <a href='/blog/story?token=hidden'>Article</a>
                <a href='/login'>Excluded by policy</a>
                <a href='/resources'>Listing</a>
                <a href='https://other.example/news/story'>External</a></body></html>""",
            ROOT + "/blog/story?token=hidden": article("Story"),
            ROOT + "/resources": "<html><body></body></html>",
        }, diagnostics=True)
        seed = result.diagnostics[0]
        self.assertEqual((seed["page_kind"], seed["http_status"]), ("listing", 200))
        self.assertEqual(seed["page_title"], "News & Updates")
        self.assertEqual(
            seed["link_counts"],
            {"article": 1, "filtered_out": 1, "listing": 1, "outside_hostname": 1},
        )
        self.assertEqual(seed["link_samples"]["filtered_out"], ["site.test/login"])
        story = next(d for d in result.diagnostics if d.get("page") == "site.test/blog/story")
        self.assertEqual(story["page_kind"], "article_candidate")
        self.assertEqual(story["text_extraction"], "succeeded")
        self.assertNotIn("hidden", json.dumps(result.diagnostics))

    def test_records_failure_stage_for_blocked_page(self):
        result = self.crawl({}, robots="User-agent: *\nDisallow: /\n", diagnostics=True)
        self.assertEqual(result.diagnostics[0]["status"], "failed")
        self.assertEqual(result.diagnostics[0]["stage"], "access")

    def test_page_budget_reports_remaining_queue_and_capped_variants(self):
        links = "".join(f"<a href='/blog/story?v={n}'>Story</a>" for n in range(4))
        result = self.crawl({ROOT + "/blog": f"<html><body>{links}</body></html>"}, max_pages=1, diagnostics=True)
        self.assertEqual(result.diagnostics[0]["link_counts"], {"article": 3, "too_many_variants": 1})
        self.assertTrue(result.diagnostics[-1]["page_budget_reached"])
        self.assertEqual(result.diagnostics[-1]["queued_pages_remaining"], 3)
        self.assertFalse(result.diagnostics[-1]["article_limit_reached"])

    def test_diagnostics_off_by_default_and_crawl_unchanged(self):
        result = self.crawl({
            ROOT + "/blog": "<html><body><a href='/blog/story'>Story</a></body></html>",
            ROOT + "/blog/story": article("Story"),
        })
        self.assertEqual(result.diagnostics, [])
        self.assertEqual([str(page.url) for page in result.pages], [ROOT + "/blog/story"])

    def test_log_text_omits_credentials_queries_and_embedded_urls(self):
        self.assertEqual(
            page_address("https://user:password@example.com/news/story?key=secret#fragment"),
            "example.com/news/story",
        )
        self.assertEqual(page_address("http://[broken"), "[invalid URL]")
        secrets = {
            "DATABASE_URL": "postgresql://secret",
            "CRAWL_INTEL_API_KEY": "gemini-test-key", "SUPABASE_SECRET_KEY": "supabase-test-key",
        }
        with patch.dict(os.environ, secrets):
            result = safe_message(
                " ".join(secrets.values()) + " Failed https://example.com/?token=hidden HTTP 403"
            )
        for value in (*secrets.values(), "hidden"):
            self.assertNotIn(value, result)
        self.assertIn("HTTP 403", result)


class ArticleDetectionTests(PublicNetworkTestCase):
    def test_declared_articles_are_accepted_even_when_short(self):
        for head in [
            '<meta property="article:published_time" content="2026-12-01">',
            '<script type="application/ld+json">{"@type": "NewsArticle"}</script>',
            '<script type="application/ld+json">{"@graph": [{"@type": ["Article", "WebPage"]}]}</script>',
        ]:
            with self.subTest(head=head):
                self.assertEqual(article_signal(f"<html><head>{head}</head><body>Hi</body></html>"), "metadata")

    def test_undeclared_article_is_recognized_by_its_body(self):
        website = '<meta property="og:type" content="website"></head>'
        self.assertEqual(article_signal(article().replace("</head>", website)), "body")

    def test_listings_are_rejected(self):
        entries = '[{"@type": "NewsArticle"}, {"@type": "NewsArticle"}]'
        for head in [
            "",
            '<meta property="og:type" content="website">',
            '<meta property="og:type" content="article">',
            '<meta property="article:published_time" content="">',
            '<meta property="og:type" content="article">'
            '<script type="application/ld+json">{"@type": ["WebPage", "CollectionPage"]}</script>',
            f'<script type="application/ld+json">{entries}</script>',
            f'<script type="application/ld+json">{{"@type": "ItemList", "itemListElement": {entries}}}</script>',
            '<script type="application/ld+json">{broken</script>',
        ]:
            with self.subTest(head=head):
                self.assertIsNone(article_signal(category(head=head)))

    def test_link_lists_and_empty_pages_are_rejected(self):
        links = "<p>" + '<a href="/a">Several words of link text</a> ' * 50 + "</p>"
        for html in ["", "<html></html>", f"<html><body>{links}</body></html>"]:
            self.assertIsNone(article_signal(html))

    def test_category_pages_are_followed_but_neither_returned_nor_reported(self):
        session = FixtureSession({
            ROOT + "/news": category(links=["/news/national/", "/news/press-releases"]),
            ROOT + "/news/national/": category(links=["/news/national/story"]),
            # Nothing extractable here: previously a false extraction failure.
            ROOT + "/news/press-releases": '<html><nav><a href="/direct-story">Release</a></nav></html>',
            ROOT + "/news/national/story": article("National story"),
            ROOT + "/direct-story": article("Direct story"),
        })
        result = crawl_site(ROOT + "/news", session=session, request_delay=0, diagnostics=True)
        self.assertEqual([page.title for page in result.pages], ["National story", "Direct story"])
        self.assertFalse(result.failures)
        kinds = {d["page"]: (d["page_kind"], d.get("article_signal")) for d in result.diagnostics if "page" in d}
        self.assertEqual(kinds["site.test/news"], ("listing", None))
        self.assertEqual(kinds["site.test/news/national/"], ("not_an_article", None))
        self.assertEqual(kinds["site.test/direct-story"], ("article_candidate", "body"))

    def test_declared_article_without_text_is_still_a_failure(self):
        session = FixtureSession({
            ROOT + "/news": category(links=["/news/story"]),
            ROOT + "/news/story":
                '<html><head><meta property="article:published_time" content="2026-12-01"></head></html>',
        })
        result = crawl_site(ROOT + "/news", session=session, request_delay=0)
        self.assertEqual([(f.url, f.stage) for f in result.failures], [(ROOT + "/news/story", "extract")])

    def test_custom_article_filter_is_trusted_without_checking_the_page(self):
        session = FixtureSession({ROOT + "/start": category()})
        result = crawl_site(
            ROOT + "/start", session=session, request_delay=0, article_filter=lambda url: True,
        )
        self.assertEqual(len(result.pages), 1)


class LinkAndFetcherTests(PublicNetworkTestCase):
    def test_normalization_and_link_discovery(self):
        self.assertEqual(
            normalize_url("HTTPS://Site.Test:443/blog?a=1#section"),
            ROOT + "/blog?a=1",
        )
        html = '<a href="story#part">A</a><a href="story">B</a><a href="mailto:a@b.test">Mail</a>'
        self.assertEqual(discover_links(html, ROOT + "/blog/"), [ROOT + "/blog/story"])
        self.assertTrue(is_article_url(ROOT + "/news/story"))
        self.assertTrue(is_article_url(ROOT + "/2025/10/story"))
        self.assertFalse(is_article_url(ROOT + "/news/tags/topic"))
        self.assertFalse(is_article_url(ROOT + "/news/file.pdf"))
        self.assertTrue(is_article_url(ROOT + "/story-linked-from-home"))
        for path in [
            "/about", "/contact", "/contact-us", "/en/donate/", "/footer/contactus",
            "/footer/privacypolicy", "/terms_and_conditions",
        ]:
            self.assertFalse(is_article_url(ROOT + path), path)
        self.assertTrue(is_discovery_url(ROOT + "/newsroom/releases"))
        self.assertTrue(is_discovery_url(ROOT + "/about/news"))
        self.assertFalse(is_discovery_url(ROOT + "/about"))

    def test_encoding_detection(self):
        session = FixtureSession({ROOT + "/story": "<html><body>Unicode: café …</body></html>"})
        self.assertIn("café …", fetch_page_result(ROOT + "/story", session=session).html)

    def test_fetcher_closes_owned_session_only(self):
        session = FixtureSession({ROOT + "/story": article()})
        fetch_page_result(ROOT + "/story", session=session)
        self.assertFalse(session.closed)
        with patch("scripts.scraper.fetcher.requests.Session", return_value=session):
            fetch_page_result(ROOT + "/story")
        self.assertTrue(session.closed)

    def test_redirect_limit_is_a_fetch_error(self):
        session = FixtureSession({ROOT + "/loop": (302, {"Location": "/loop"}, "")})
        with self.assertRaises(FetchError):
            fetch_page_result(ROOT + "/loop", session=session, max_redirects=1)

    def test_private_and_credentialed_urls_are_rejected(self):
        self.assertFalse(is_valid_url("https://user:secret@site.test/story"))
        for url in [
            "http://127.0.0.1/admin",
            "http://169.254.169.254/latest/meta-data",
            "http://[::1]/admin",
            "http://localhost/admin",
        ]:
            with self.subTest(url=url), self.assertRaises(UnsafeUrlError):
                fetch_page_result(url, session=FixtureSession({}))

    def test_hostname_resolving_to_private_address_is_rejected_before_request(self):
        session = FixtureSession({ROOT + "/story": article()})
        private_dns = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("10.0.0.2", 443))]
        with patch("scripts.scraper.fetcher.socket.getaddrinfo", return_value=private_dns):
            with self.assertRaises(UnsafeUrlError):
                fetch_page_result(ROOT + "/story", session=session)
        self.assertFalse(session.calls)

    def test_redirect_to_private_address_is_rejected_before_request(self):
        session = FixtureSession({
            ROOT + "/story": (302, {"Location": "http://127.0.0.1/admin"}, ""),
        })
        with self.assertRaises(UnsafeUrlError):
            fetch_page_result(ROOT + "/story", session=session)
        self.assertEqual(session.calls, [ROOT + "/story"])

    def test_response_size_limit_uses_header_and_streamed_bytes(self):
        declared = FixtureSession({
            ROOT + "/declared": (
                200,
                {"Content-Type": "text/html", "Content-Length": "100"},
                "short",
            ),
        })
        with self.assertRaises(FetchError):
            fetch_page_result(ROOT + "/declared", session=declared, max_response_bytes=10)

        streamed = FixtureSession({ROOT + "/streamed": "<html>too large</html>"})
        with self.assertRaises(FetchError):
            fetch_page_result(ROOT + "/streamed", session=streamed, max_response_bytes=10)


class ScraperTests(PublicNetworkTestCase):
    def test_success_returns_html_content_and_final_url(self):
        html = article("Final article")
        session = FixtureSession({
            ROOT + "/old": (302, {"Location": "/story"}, ""),
            ROOT + "/story": html,
        })
        checked = []
        result = scrape_url(ROOT + "/old", session=session, before_request=checked.append)
        self.assertEqual(checked, [ROOT + "/old", ROOT + "/story"])
        self.assertEqual(result.url, ROOT + "/story")
        self.assertEqual(result.html, html)
        self.assertEqual(str(result.page.url), result.url)
        self.assertEqual(result.page.title, "Final article")
        self.assertIsNone(result.extraction_error)

    def test_extraction_failure_preserves_html_for_links(self):
        html = '<html><body><nav><a href="/blog/story">Menu</a></nav></body></html>'
        session = FixtureSession({ROOT + "/blog": html})
        result = scrape_url(ROOT + "/blog", session=session)
        self.assertEqual(result.html, html)
        self.assertIsNone(result.page)
        self.assertTrue(result.extraction_error)
        self.assertEqual(discover_links(result.html, result.url), [ROOT + "/blog/story"])

    def test_request_and_non_html_failures_raise_fetch_error(self):
        responses = [
            requests.ConnectionError("fixture failure"),
            (200, {"Content-Type": "application/pdf"}, "PDF"),
        ]
        for response in responses:
            with self.subTest(response=response), self.assertRaises(FetchError):
                scrape_url(ROOT + "/story", session=FixtureSession({ROOT + "/story": response}))


class ArticleContractTests(unittest.TestCase):
    def test_extractor_returns_shared_article_contract(self):
        body = " ".join(["Original article text."] * 40)
        extracted = json.dumps({
            "text": body,
            "title": "Article title",
            "author": "Example Author",
            "date": "2025-10-03T12:30:00Z",
            "sitename": "Example Publisher",
        })
        with patch(
            "scripts.scraper.extractor.trafilatura.extract",
            return_value=extracted,
        ) as extract:
            result = extract_page("<html>fixture</html>", ROOT + "/news/story")

        self.assertIsInstance(result, Article)
        self.assertEqual(result.article_text, body)
        self.assertEqual(result.source, "Example Publisher")
        self.assertEqual(result.published_at.isoformat(), "2025-10-03T12:30:00+00:00")
        self.assertEqual(extract.call_count, 1)
        self.assertTrue(extract.call_args.kwargs["fast"])

    def test_meta_description_is_extracted_from_html(self):
        html = article("Useful guidance").replace(
            "</head>", '<meta name="description" content="Resources for survivors of childhood abuse."></head>',
        )
        page = extract_page(html, ROOT + "/guidance")
        self.assertEqual(page.meta_description, "Resources for survivors of childhood abuse.")

    def test_meta_description_is_preserved_by_both_extraction_paths(self):
        extracted = json.dumps({"text": "Substantial content " * 100, "excerpt": "Publisher description."})
        for outputs in [[extracted], [None, extracted]]:
            with self.subTest(outputs=outputs), patch(
                "scripts.scraper.extractor.trafilatura.extract", side_effect=outputs,
            ):
                page = extract_page("<html>fixture</html>", ROOT + "/guide")
                self.assertEqual(page.meta_description, "Publisher description.")

    def test_substantial_fallback_article_is_accepted(self):
        fallback = json.dumps({
            "text": "Substantial article evidence " * 50,
            "title": "Fallback article",
        })
        with patch(
            "scripts.scraper.extractor.trafilatura.extract",
            side_effect=[None, fallback],
        ) as extract:
            result = extract_page("<html>fixture</html>", ROOT + "/news/story")

        self.assertEqual(result.title, "Fallback article")
        self.assertEqual([call.kwargs["fast"] for call in extract.call_args_list], [True, False])

    def test_short_fallback_navigation_is_rejected(self):
        fallback = json.dumps({"text": "Home About Contact News"})
        with patch(
            "scripts.scraper.extractor.trafilatura.extract",
            side_effect=[None, fallback, fallback],
        ):
            with self.assertRaisesRegex(ExtractionError, "No meaningful main content"):
                extract_page("<html>fixture</html>", ROOT + "/news/story")

    def test_short_teaser_is_replaced_by_the_first_slower_reading_with_a_full_body(self):
        teaser = json.dumps({"text": "Teaser for another story.", "title": "Teaser"})
        body = " ".join(["The full article body."] * 40)
        full = json.dumps({"text": body, "title": "Article"})
        for slower, expected, readings in [
            ([full], body, [(True, True), (False, True)]),
            ([teaser, full], body, [(True, True), (False, True), (False, False)]),
            ([teaser, None], "Teaser for another story.", [(True, True), (False, True), (False, False)]),
        ]:
            with patch(
                "scripts.scraper.extractor.trafilatura.extract", side_effect=[teaser, *slower],
            ) as extract:
                result = extract_page("<html>fixture</html>", ROOT + "/news/story")
            self.assertEqual(result.article_text, expected)
            self.assertEqual(result.title, "Article" if expected == body else "Teaser")
            self.assertEqual(
                [(call.kwargs["fast"], call.kwargs["favor_precision"]) for call in extract.call_args_list],
                readings,
            )

    def test_invalid_fallback_metadata_fails_safely(self):
        with patch(
            "scripts.scraper.extractor.trafilatura.extract",
            side_effect=[None, "not-json"],
        ):
            with self.assertRaisesRegex(ExtractionError, "invalid metadata"):
                extract_page("<html>fixture</html>", ROOT + "/news/story")

    def test_published_date_is_declared_or_labelled_never_guessed(self):
        def page(body):
            return f"<html><body><article>{body}</article></body></html>"

        for extracted_date, body, expected in [
            # A declared date wins over a label in the text.
            ("2026-12-01", "<p>Published: Fri 11 Dec 2026</p>", "2026-12-01"),
            (None, "<p>Published:&nbsp;&nbsp;Fri 11 Dec 2026</p><p>Report from 3 June 2022.</p>", "2026-12-11"),
            (None, "<span>Posted on December 9, 2026</span>", "2026-12-09"),
            # Dates in running text, and a bare year, are not publication dates.
            (None, "<p>The law passed on 3 June 2022. Published in 2019 by the team.</p>", None),
        ]:
            extracted = json.dumps({"text": "Useful article text.", "date": extracted_date})
            with patch(
                "scripts.scraper.extractor.trafilatura.extract", return_value=extracted,
            ) as extract:
                result = extract_page(page(body), ROOT + "/news/story")
            published = result.published_at.date().isoformat() if result.published_at else None
            self.assertEqual(published, expected)
            self.assertEqual(
                extract.call_args.kwargs["date_extraction_params"],
                {"original_date": True, "extensive_search": False},
            )

    def test_unparseable_date_does_not_discard_valid_article(self):
        extracted = json.dumps({"text": "Useful article text.", "date": "not-a-date"})
        with patch("scripts.scraper.extractor.trafilatura.extract", return_value=extracted):
            result = extract_page("<html>fixture</html>", ROOT + "/news/story")
        self.assertIsNone(result.published_at)


if __name__ == "__main__":
    unittest.main()
