"""Via URL: defensive URL validation, pinned fetching, and persistence.

Offline only. A local fixture server stands in for public sites; tests inject a
resolver for synthetic hostnames and, for that server alone, an address policy
that admits loopback. No real DNS, websites, providers, or databases are used.
"""
import dataclasses
import gzip
import ipaddress
import json
import os
import socket
import subprocess
import sys
import threading
import time
import unittest
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import Mock, patch

from scripts.documents import safe_fetch
from scripts.documents.extract import DocumentError
from scripts.documents.safe_fetch import (
    UnsafeDestinationError, UrlImportError, fetch_article_html, is_public_address,
    parse_target, resolve_public,
)
from scripts.documents.cli import DocumentMetadata, ingest_document
from scripts.documents.url_cli import UrlImportRequest, attach_url_source, ingest_url_import
from scripts.ingestion.repository import IMPORTED_LINKS_SOURCE_ID, UPLOADED_DOCUMENTS_SOURCE_ID, PostgresRepository
from scripts.intelligence.models import IntelligenceItem
from scripts.scraper.models import FetchedPage
from tests.documents.test_persistence import UPLOADER, DocumentConnection
from tests.intelligence.test_intelligence_unit import valid_intelligence

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = "93.184.215.14"
ARTICLE = (
    "<html><head><title>Synthetic report</title>"
    "<meta name='description' content='A synthetic fixture.'></head><body><article>"
    + "<p>" + "Synthetic investigation text for an offline fixture. " * 40 + "</p>"
    + "<a href='http://next.example.org/other'>Another article</a></article></body></html>"
)


def records(*addresses):
    return lambda host, port, **kw: [
        (socket.AF_INET6 if ":" in a else socket.AF_INET, socket.SOCK_STREAM, 6, "", (a, port))
        for a in addresses
    ]


class UrlValidationTests(unittest.TestCase):
    def test_rejects_unsafe_schemes_credentials_ports_and_hosts(self):
        unsafe = [
            "ftp://news.example.org/a", "file:///etc/passwd", "javascript:alert(1)",
            "data:text/html,hi", "gopher://news.example.org/", "//news.example.org/a",
            "https://user:secret@news.example.org/", "https://user@news.example.org/",
            "https://:@news.example.org/", "https://news.example.org@evil.example.com/",
            "http://news.example.org:8080/", "https://news.example.org:80/",
            "http://news.example.org:443/", "https://news.example.org:0/",
            "https://news.example.org:99999/",
            "http://localhost/", "http://LOCALHOST./", "http://app.localhost/",
            "http://db.internal/", "http://printer.local/", "http://router.home.arpa/",
            "http://intranet/", "http://2130706433/", "http://0x7f.1/", "http://127.1/",
            "http://017700000001/", "http://127.0.0.1/", "http://10.0.0.5/",
            "http://172.16.0.1/", "http://192.168.1.1/", "http://169.254.169.254/latest/",
            "http://100.64.0.1/", "http://0.0.0.0/", "http://224.0.0.1/",
            "http://255.255.255.255/", "http://198.18.0.1/", "http://[::1]/",
            "http://[::ffff:127.0.0.1]/", "http://[fe80::1]/", "http://[fd00::1]/",
            "http://[64:ff9b::a00:1]/", "http://[2002:a00:1::]/", "http://[::]/",
            "https://news.example.org/a b", "https://news.example.org/\r\nX: y",
            "https://news.example.org\\@evil.example.com/", "https://" + "a" * 2050 + ".org/",
            "", "   ", None,
        ]
        for url in unsafe:
            with self.subTest(url=url), self.assertRaises(UrlImportError):
                parse_target(url)

    def test_accepts_public_urls_and_normalizes_them(self):
        target = parse_target("  HTTPS://News.Example.org:443/story?id=7#comments ")
        self.assertEqual(target.url, "https://news.example.org/story?id=7")
        self.assertEqual((target.host, target.port, target.request_target), ("news.example.org", 443, "/story?id=7"))
        self.assertEqual(parse_target("http://bücher.example/").host, "xn--bcher-kva.example")
        self.assertEqual(parse_target(f"http://{PUBLIC}/a").host, PUBLIC)
        self.assertEqual(parse_target("http://[2606:4700::1111]/").host_header, "[2606:4700::1111]")

    def test_address_policy(self):
        for value in ("127.0.0.1", "10.1.1.1", "169.254.1.1", "::1", "::ffff:10.0.0.1",
                      "fe80::1", "fc00::1", "100.64.1.1", "192.0.0.8", "2001:db8::1", "ff02::1"):
            with self.subTest(value=value):
                self.assertFalse(is_public_address(ipaddress.ip_address(value)))
        for value in (PUBLIC, "1.1.1.1", "2606:4700::1111"):
            self.assertTrue(is_public_address(ipaddress.ip_address(value)))

    def test_every_dns_answer_must_be_public(self):
        target = parse_target("https://news.example.org/")
        self.assertEqual(resolve_public(target, records(PUBLIC, PUBLIC)), [PUBLIC])
        for answers in [(PUBLIC, "10.0.0.1"), ("::ffff:127.0.0.1",), ("169.254.169.254",), ()]:
            with self.subTest(answers=answers), self.assertRaises(UnsafeDestinationError):
                resolve_public(target, records(*answers))

        def fail(*args, **kwargs):
            raise socket.gaierror("no such host")
        with self.assertRaisesRegex(UrlImportError, "Couldn't find"):
            resolve_public(target, fail)

    def test_pool_is_pinned_to_vetted_ip_with_hostname_tls(self):
        target = parse_target("https://news.example.org/a")
        pool = safe_fetch._pool(target, PUBLIC)
        self.assertEqual((pool.host, pool.port), (PUBLIC, 443))
        self.assertEqual(pool.conn_kw.get("server_hostname"), "news.example.org")
        self.assertEqual(pool.assert_hostname, "news.example.org")
        self.assertEqual(pool.cert_reqs, "CERT_REQUIRED")
        self.assertIsNone(getattr(pool, "proxy", None))
        pool.close()


class FixtureHandler(BaseHTTPRequestHandler):
    routes = {}
    seen = []

    def do_GET(self):
        type(self).seen.append((self.path, dict(self.headers)))
        status, headers, body = type(self).routes[self.path]
        if callable(body):
            body = body()
        self.send_response(status)
        for key, value in headers.items():
            self.send_header(key, value)
        self.end_headers()
        try:
            if isinstance(body, list):
                for part in body:
                    self.wfile.write(part)
                    self.wfile.flush()
                    time.sleep(0.3)
            else:
                self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass  # The client hung up on purpose (size or time limit).

    def log_message(self, *args):
        pass


class PinnedFetchTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), FixtureHandler)
        cls.port = cls.server.server_address[1]
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self):
        FixtureHandler.routes = {}
        FixtureHandler.seen = []
        self.lookups = []

    def resolver(self, host, port, **kwargs):
        # Synthetic DNS: names under example.org point at the fixture server;
        # internal.example.org is a private answer, as a rebinding attack would give.
        self.lookups.append(host)
        address = "10.0.0.7" if host.startswith("internal.") else "127.0.0.1"
        return records(address)(host, port)

    def fetch(self, url, **kwargs):
        port = self.port
        options = {
            "resolver": self.resolver,
            # Only the fixture server's loopback address is admitted.
            "allowed": lambda address: str(address) == "127.0.0.1" or is_public_address(address),
            "pool_factory": lambda target, address: safe_fetch._pool(
                dataclasses.replace(target, port=port), address),
        }
        options.update(kwargs)
        return fetch_article_html(url, **options)

    def html(self, body=ARTICLE.encode(), **headers):
        return (200, {"Content-Type": "text/html; charset=utf-8", **headers}, body)

    def test_connects_to_resolved_address_with_original_host_header(self):
        FixtureHandler.routes["/story"] = self.html()
        page = self.fetch("http://news.example.org/story#top")
        self.assertEqual(page.url, "http://news.example.org/story")
        self.assertIn("Synthetic investigation text", page.html)
        path, headers = FixtureHandler.seen[0]
        self.assertEqual(path, "/story")
        self.assertEqual(headers["Host"], "news.example.org")
        self.assertNotIn("Cookie", headers)
        self.assertNotIn("Authorization", headers)
        self.assertEqual(len(FixtureHandler.seen), 1, "links on the page must never be fetched")

    def test_redirects_are_revalidated_and_cookies_never_returned(self):
        FixtureHandler.routes["/old"] = (301, {"Location": "http://www.example.org/new", "Set-Cookie": "s=1"}, b"")
        FixtureHandler.routes["/new"] = self.html()
        page = self.fetch("http://news.example.org/old")
        self.assertEqual(page.url, "http://www.example.org/new")
        self.assertEqual(self.lookups, ["news.example.org", "www.example.org"])
        self.assertEqual(FixtureHandler.seen[1][1]["Host"], "www.example.org")
        self.assertNotIn("Cookie", FixtureHandler.seen[1][1])

    def test_redirect_to_private_or_unsafe_target_is_blocked_before_connecting(self):
        for location in ("http://internal.example.org/admin", "http://169.254.169.254/latest/meta-data",
                         "http://localhost/", "http://news.example.org:8080/", "ftp://news.example.org/",
                         "http://user:pw@news.example.org/", "file:///etc/passwd"):
            with self.subTest(location=location):
                FixtureHandler.seen = []
                FixtureHandler.routes["/hop"] = (302, {"Location": location}, b"")
                with self.assertRaises(UrlImportError):
                    self.fetch("http://news.example.org/hop")
                self.assertEqual([p for p, _ in FixtureHandler.seen], ["/hop"])

    def test_private_dns_answer_blocks_initial_request(self):
        with self.assertRaises(UnsafeDestinationError):
            self.fetch("http://internal.example.org/")
        self.assertEqual(FixtureHandler.seen, [])
        # The production address policy rejects the loopback fixture too.
        with self.assertRaises(UnsafeDestinationError):
            fetch_article_html("http://news.example.org/", resolver=self.resolver)
        self.assertEqual(FixtureHandler.seen, [])

    def test_redirect_limit(self):
        for index in range(7):
            FixtureHandler.routes[f"/r{index}"] = (302, {"Location": f"/r{index + 1}"}, b"")
        with self.assertRaisesRegex(UrlImportError, "too many"):
            self.fetch("http://news.example.org/r0")
        self.assertEqual(len(FixtureHandler.seen), 6)

    def test_rejects_non_html_errors_and_oversized_bodies(self):
        FixtureHandler.routes["/doc.pdf"] = (200, {"Content-Type": "application/pdf"}, b"%PDF-1.7")
        FixtureHandler.routes["/missing"] = (404, {"Content-Type": "text/html"}, b"gone")
        FixtureHandler.routes["/big"] = self.html(b"<p>" + b"x" * (safe_fetch.MAX_WIRE_BYTES + 10))
        FixtureHandler.routes["/claims-big"] = self.html(b"<p>hi", **{"Content-Length": str(10**9)})
        FixtureHandler.routes["/br"] = self.html(b"zz", **{"Content-Encoding": "br"})
        for path, pattern in [("/doc.pdf", "Via PDF"), ("/missing", "HTTP 404"), ("/big", "too large"),
                              ("/claims-big", "too large"), ("/br", "unsupported")]:
            with self.subTest(path=path), self.assertRaisesRegex(UrlImportError, pattern):
                self.fetch(f"http://news.example.org{path}")

    def test_gzip_is_decoded_with_a_bound(self):
        FixtureHandler.routes["/gz"] = self.html(gzip.compress(ARTICLE.encode()), **{"Content-Encoding": "gzip"})
        self.assertIn("Synthetic investigation text", self.fetch("http://news.example.org/gz").html)
        bomb = gzip.compress(b"\0" * (safe_fetch.MAX_DECODED_BYTES + 1024))
        self.assertLess(len(bomb), safe_fetch.MAX_WIRE_BYTES)
        FixtureHandler.routes["/bomb"] = self.html(bomb, **{"Content-Encoding": "gzip"})
        with self.assertRaisesRegex(UrlImportError, "too large"):
            self.fetch("http://news.example.org/bomb")

    def test_total_time_is_bounded_for_slow_drip_responses(self):
        FixtureHandler.routes["/slow"] = self.html([b"<p>a"] * 20)
        started = time.monotonic()
        with self.assertRaisesRegex(UrlImportError, "too long"):
            self.fetch("http://news.example.org/slow", total_timeout=1)
        self.assertLess(time.monotonic() - started, 3)

    def test_environment_proxies_are_not_used(self):
        FixtureHandler.routes["/story"] = self.html()
        with patch.dict(os.environ, {"HTTP_PROXY": "http://203.0.113.9:3128", "http_proxy": "http://203.0.113.9:3128"}):
            self.assertIn("Synthetic", self.fetch("http://news.example.org/story").html)


def intel():
    return IntelligenceItem(**valid_intelligence(platform=["Discord"]))


class ImportConnection(DocumentConnection):
    def execute(self, sql, params):
        if sql.startswith("INSERT INTO item_locations"):
            self.calls.append((sql, params))
            return Mock()
        return super().execute(sql, params)


class UrlImportPersistenceTests(unittest.TestCase):
    def setUp(self):
        self.connection = ImportConnection()
        self.repository = PostgresRepository(self.connection)
        self.fetch = Mock(return_value=FetchedPage("https://news.example.org/story", ARTICLE, "text/html"))
        self.extract = self.enterContext(patch("scripts.documents.url_cli.extract_document", return_value=intel()))
        self.create_client = self.enterContext(patch("scripts.documents.url_cli.create_client"))

    def run_import(self, url="https://News.example.org/story#x", **kwargs):
        request = UrlImportRequest(url=url, uploaded_by=UPLOADER, **kwargs)
        return ingest_url_import(request, repository=self.repository, client=Mock(),
                                 model="approved/model", fetch=self.fetch)

    def item_inserts(self):
        return [c for c in self.connection.calls if c[0].startswith("INSERT INTO itel_items")]

    def test_saves_one_web_item_under_imported_links_source(self):
        result = self.run_import()
        self.assertEqual(result, {"status": "saved", "message": "Incident created.", "itemId": "item-id"})
        self.fetch.assert_called_once_with("https://news.example.org/story")
        sections = self.extract.call_args.args[0]
        self.assertEqual(sections[0], "Synthetic report")
        self.assertIn("Synthetic investigation text", sections[-1])
        (sql, params), = self.item_inserts()
        self.assertNotIn("upload_hash", sql)
        self.assertNotIn("admin_only", sql)
        self.assertEqual(params[:2], (IMPORTED_LINKS_SOURCE_ID, "https://news.example.org/story"))
        self.assertEqual(json.loads(params[6]), ["Discord"])
        self.assertEqual(self.connection.sources, {IMPORTED_LINKS_SOURCE_ID: (IMPORTED_LINKS_SOURCE_ID, True)})
        source_insert = next(c for c in self.connection.calls if c[0].startswith("INSERT INTO sources"))
        self.assertIn("'document'", source_insert[0])
        self.assertEqual(source_insert[1], (IMPORTED_LINKS_SOURCE_ID, "Imported links", UPLOADER))
        self.assertIn(("source:imported-links",), [c[1] for c in self.connection.calls])
        self.assertIn(("https://news.example.org/story",), [c[1] for c in self.connection.calls
                                                            if "pg_advisory" in c[0]])
        self.create_client.assert_not_called()

    def test_admin_only_import_is_restricted_atomically(self):
        self.run_import(admin_only=True)
        (sql, params), = self.item_inserts()
        self.assertIn("admin_only", sql)
        self.assertIs(params[-1], True)

    def test_duplicate_url_skips_fetch_and_model(self):
        self.connection.rows["https://news.example.org/story"] = ("existing",)
        self.assertEqual(self.run_import()["status"], "duplicate")
        self.fetch.assert_not_called()
        self.extract.assert_not_called()

    def test_redirect_to_existing_article_is_duplicate(self):
        self.connection.rows["https://www.example.org/final"] = ("existing",)
        self.fetch.return_value = FetchedPage("https://www.example.org/final", ARTICLE, "text/html")
        self.assertEqual(self.run_import()["status"], "duplicate")
        self.extract.assert_not_called()
        self.assertEqual(self.item_inserts(), [])

    def test_final_url_is_saved_after_redirect(self):
        self.fetch.return_value = FetchedPage("https://www.example.org/final", ARTICLE, "text/html")
        self.run_import()
        self.assertEqual(self.item_inserts()[0][1][1], "https://www.example.org/final")

    def test_published_date_comes_from_the_article(self):
        html = ARTICLE.replace("<head>", "<head><meta property='article:published_time' content='2026-03-04'>")
        self.fetch.return_value = FetchedPage("https://news.example.org/story", html, "text/html")
        self.run_import()
        self.assertEqual(self.item_inserts()[0][1][2], datetime(2026, 3, 4))

    def test_unreadable_page_and_unsafe_url_fail_without_saving(self):
        self.fetch.return_value = FetchedPage("https://news.example.org/story", "<html><nav>Menu</nav></html>", "text/html")
        with self.assertRaisesRegex(UrlImportError, "No readable article"):
            self.run_import()
        with self.assertRaises(UnsafeDestinationError):
            self.run_import(url="http://169.254.169.254/")
        self.extract.assert_not_called()
        self.assertEqual(self.item_inserts(), [])

    def test_unapproved_model_is_rejected_before_fetching(self):
        with self.assertRaises(DocumentError):
            ingest_url_import(UrlImportRequest(url="https://news.example.org/a", uploaded_by=UPLOADER),
                              repository=self.repository, client=Mock(), model="openrouter/free",
                              fetch=self.fetch)
        self.fetch.assert_not_called()

    def test_imports_bypass_relevance_screening(self):
        with patch("scripts.ingestion.pipeline.screen_article") as screen:
            self.run_import()
        screen.assert_not_called()

    def test_document_uploads_still_use_their_own_source(self):
        import hashlib
        self.repository.save_document(intel(), upload_hash=hashlib.sha256(b"doc").hexdigest(),
                                      filename="a.pdf", uploaded_by=UPLOADER)
        self.run_import()
        self.assertEqual(set(self.connection.sources), {UPLOADED_DOCUMENTS_SOURCE_ID, IMPORTED_LINKS_SOURCE_ID})

    def test_crawler_items_cannot_be_restricted(self):
        with self.assertRaises(ValueError):
            self.repository._save_item("source-id", intel(), source_url="https://a.example.org/",
                                       published_at=None, admin_only=True)

    def test_request_contract_rejects_loose_input(self):
        for payload in ['{"url": "https://a.example.org/", "uploaded_by": "nope"}',
                        f'{{"url": 5, "uploaded_by": "{UPLOADER}"}}',
                        f'{{"url": "https://a.example.org/", "uploaded_by": "{UPLOADER}", "admin_only": "yes"}}',
                        f'{{"url": "https://a.example.org/", "uploaded_by": "{UPLOADER}", "cookie": "x"}}']:
            with self.subTest(payload=payload), self.assertRaises(ValueError):
                UrlImportRequest.model_validate_json(payload)


ITEM = "11111111-1111-4111-8111-111111111111"


class AttachSourceTests(unittest.TestCase):
    """Adding a link or file to an existing incident: no model, no kept text."""

    def setUp(self):
        self.repository = Mock()
        self.repository.attach_source.return_value = "saved"
        self.fetch = Mock(return_value=FetchedPage(
            "https://www.news.example.org/story/?utm_source=x", ARTICLE, "text/html"))

    def attach(self):
        request = UrlImportRequest(url="https://news.example.org/story", uploaded_by=UPLOADER, item_id=ITEM)
        return attach_url_source(request, repository=self.repository, fetch=self.fetch)

    def test_link_is_attached_by_its_clean_url_with_page_details(self):
        self.assertEqual(self.attach(), {"status": "saved", "message": "Source added.", "itemId": ITEM})
        (item_id,), details = self.repository.attach_source.call_args
        self.assertEqual(item_id, ITEM)
        self.assertEqual(details["url"], "https://www.news.example.org/story")
        self.assertEqual(details["url_key"], "news.example.org/story")
        self.assertRegex(details["content_hash"], "^[0-9a-f]{64}$")
        self.assertEqual(details["title"], "Synthetic report")
        self.assertEqual(details["added_by"], UPLOADER)

    def test_page_without_readable_text_is_still_attached(self):
        self.fetch.return_value = FetchedPage(
            "https://news.example.org/story", "<html><nav>Menu</nav></html>", "text/html")
        self.assertEqual(self.attach()["status"], "saved")
        details = self.repository.attach_source.call_args.kwargs
        self.assertIsNone(details["title"])
        self.assertRegex(details["content_hash"], "^[0-9a-f]{64}$")

    def test_repository_outcomes_become_messages(self):
        for outcome, status in (("duplicate", "duplicate"), ("taken", "failed"), ("missing", "failed")):
            self.repository.attach_source.return_value = outcome
            self.assertEqual(self.attach()["status"], status)

    def test_unsafe_link_is_never_fetched(self):
        with self.assertRaises(UnsafeDestinationError):
            attach_url_source(
                UrlImportRequest(url="http://169.254.169.254/", uploaded_by=UPLOADER, item_id=ITEM),
                repository=self.repository, fetch=self.fetch)
        self.fetch.assert_not_called()
        self.repository.attach_source.assert_not_called()

    def test_file_is_attached_by_its_hash_without_a_model(self):
        data = b"A plain text source for an incident. " * 20
        metadata = DocumentMetadata(uploaded_by=UPLOADER, item_id=ITEM)
        result = ingest_document(data, "notes.txt", metadata, repository=self.repository)
        self.assertEqual(result["status"], "saved")
        details = self.repository.attach_source.call_args.kwargs
        self.assertTrue(details["upload"])
        self.assertEqual(details["url"], f"upload:{details['content_hash']}")
        self.assertEqual(details["title"], "notes.txt")
        self.repository.save_document.assert_not_called()


class UrlCliProtocolTests(unittest.TestCase):
    def run_cli(self, payload: bytes):
        env = {k: v for k, v in os.environ.items() if k not in {"DATABASE_URL", "OPENAI_API_KEY"}}
        env.update(DOCUMENT_INTEL_MODEL="approved/model", PYTHONDONTWRITEBYTECODE="1")
        done = subprocess.run([sys.executable, "-B", "-m", "scripts.documents.url_cli"], input=payload,
                              cwd=ROOT, env=env, capture_output=True, timeout=60)
        self.assertEqual(done.returncode, 0)
        return json.loads(done.stdout)

    def test_unsafe_url_fails_safely_before_database_or_network(self):
        result = self.run_cli(json.dumps({"url": "http://127.0.0.1/", "uploaded_by": UPLOADER}).encode())
        self.assertEqual(result["status"], "failed")
        self.assertIn("public website", result["message"])

    def test_malformed_and_oversized_requests_fail_generically(self):
        for payload in (b"not json", b"{" + b" " * 9000 + b"}"):
            with self.subTest(size=len(payload)):
                result = self.run_cli(payload)
                self.assertEqual(result["status"], "failed")
                self.assertNotIn("Traceback", json.dumps(result))


if __name__ == "__main__":
    unittest.main()
