"""Small, sequential crawler for public article pages on one hostname."""

import math
import os
import re
import time
from collections import deque
from collections.abc import Callable
from html import unescape
from html.parser import HTMLParser
from urllib.parse import parse_qs, urljoin, urlsplit, urlunsplit
from urllib.robotparser import RobotFileParser

import requests

from scripts.models import Article

from .article_detection import article_signal
from .fetcher import (
    DEFAULT_MAX_RESPONSE_BYTES,
    DEFAULT_TIMEOUT_SECONDS,
    USER_AGENT,
    FetchError,
    ensure_public_url,
    read_limited_body,
)
from .models import CrawlFailure, CrawlResult, ScrapeResult
from .scraper import scrape_url


class _AccessError(FetchError):
    """A request prevented by site or crawl rules."""


class _AlreadyVisited(Exception):
    """A redirect led to a URL already requested by this crawl."""


MAX_ROBOTS_BYTES = 1024 * 1024
_NON_HTML_SUFFIXES = (
    ".pdf",
    ".zip",
    ".jpg",
    ".jpeg",
    ".png",
    ".gif",
    ".svg",
    ".webp",
    ".mp3",
    ".mp4",
    ".xml",
    ".json",
    ".css",
    ".js",
)
_EXCLUDED_SEGMENTS = {
    "login", "signin", "logout", "signout", "account", "register",
    "signup", "cart", "checkout", "search", "contact", "privacy", "terms",
}
# Site pages that are never articles. Matched only as the last path segment, so
# a section below one of them (/about/news) can still be followed. Hyphens and
# underscores are ignored: "contactus" also covers /contact-us.
_NON_ARTICLE_PAGES = {
    "about", "aboutus", "contactus", "donate", "careers", "jobs", "privacypolicy",
    "donorprivacypolicy", "termsofuse", "termsofservice", "termsandconditions",
    "accessibility", "sitemap", "subscribe",
}
_LISTING_SEGMENTS = {
    "tag", "tags", "category", "categories", "author", "authors",
    "archive", "archives", "page",
}
_ARTICLE_SECTIONS = {
    "blog",
    "blogs",
    "news",
    "article",
    "articles",
    "post",
    "posts",
    "report",
    "reports",
    "press",
    "weblog",
}
_DISCOVERY_SECTIONS = _ARTICLE_SECTIONS | {
    "media",
    "newsroom",
    "publications",
    "releases",
    "resources",
    "updates",
}


_SECRET_NAME = re.compile(r"KEY|SECRET|TOKEN|PASSWORD|DATABASE_URL", re.IGNORECASE)


def safe_message(message) -> str:
    """Keep credentials and embedded URLs out of the public Actions logs.

    Every environment value whose name looks like a credential is redacted, so
    a key added later is covered without being listed here.
    """
    text = str(message)
    for name, secret in os.environ.items():
        if len(secret) >= 8 and _SECRET_NAME.search(name):
            text = text.replace(secret, "[REDACTED]")
    return re.sub(r"https?://[^\s<>\"']+", "[URL omitted]", text)[:1000]


def page_address(url) -> str:
    """Keep the hostname and path; omit scheme, credentials, query, and fragment."""
    try:
        parsed = urlsplit(url)
        if parsed.scheme not in {"http", "https"} or not parsed.hostname:
            return "[invalid URL]"
        return safe_message(parsed.hostname + (parsed.path or "/"))
    except ValueError:
        return "[invalid URL]"


def normalize_url(url: str, base_url: str | None = None) -> str:
    """Resolve a link, normalize its host and port, and remove its fragment."""
    if not isinstance(url, str) or not url.strip():
        raise ValueError("URL must be a non-empty string")
    parsed = urlsplit(urljoin(base_url, url.strip()) if base_url else url.strip())
    scheme = parsed.scheme.lower()
    if scheme not in {"http", "https"} or not parsed.hostname:
        raise ValueError("Expected an absolute HTTP(S) URL")
    if parsed.username is not None or parsed.password is not None:
        raise ValueError("URLs containing credentials are not supported")
    if any(char.isspace() for char in parsed.netloc):
        raise ValueError("URL hostname contains whitespace")
    netloc = parsed.netloc.lower()
    if parsed.port == {"http": 80, "https": 443}[scheme]:
        netloc = netloc.rsplit(":", 1)[0]
    normalized = urlunsplit((scheme, netloc, parsed.path or "/", parsed.query, ""))
    # Robots checks must use the same normalized path Requests will send.
    try:
        return requests.Request("GET", normalized).prepare().url
    except requests.RequestException as exc:
        raise ValueError(f"Invalid URL: {exc}") from exc


class _LinkParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.links: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() == "a":
            href = dict(attrs).get("href")
            if href:
                self.links.append(href)


def discover_links(html: str, page_url: str) -> list[str]:
    """Return unique HTTP(S) anchor links resolved against the final page URL."""
    parser = _LinkParser()
    parser.feed(html)
    links = []
    seen = set()
    for href in parser.links:
        try:
            link = normalize_url(href, page_url)
        except (ValueError, UnicodeError):
            continue
        if link not in seen:
            seen.add(link)
            links.append(link)
    return links


def _eligible_path(url: str) -> bool:
    parsed = urlsplit(url)
    segments = [part for part in parsed.path.lower().split("/") if part]
    return (
        parsed.scheme in {"http", "https"}
        and not parsed.path.lower().endswith(_NON_HTML_SUFFIXES)
        and not _EXCLUDED_SEGMENTS.intersection(segments)
        and not (segments and re.sub("[-_]", "", segments[-1]) in _NON_ARTICLE_PAGES)
        and not {"s", "search", "q"}.intersection(parse_qs(parsed.query))
    )


def is_discovery_url(url: str) -> bool:
    """Known indexes may be traversed, including categories and pagination."""
    if not _eligible_path(url):
        return False
    parsed = urlsplit(url)
    segments = [part for part in parsed.path.lower().split("/") if part]
    return (
        not segments
        or segments[-1] in _DISCOVERY_SECTIONS
        or bool(_LISTING_SEGMENTS.intersection(segments))
        or bool({"page", "paged", "offset"}.intersection(parse_qs(parsed.query)))
    )


def is_article_url(url: str) -> bool:
    """Rule out paths that cannot be articles; the page's HTML decides the rest."""
    return _eligible_path(url) and not is_discovery_url(url)


class _CrawlRules:
    """Cache robots rules and space requests apart, including redirects."""

    def __init__(self, host: str, session: requests.Session, timeout: float, delay: float):
        self.host = host
        self.session = session
        self.timeout = timeout
        self.delay = delay
        self.last_request: float | None = None
        self.robots: dict[str, RobotFileParser] = {}
        self.requested: set[str] = set()

    def _wait(self, delay: float) -> None:
        if self.last_request is not None:
            time.sleep(max(0, delay - (time.monotonic() - self.last_request)))
        self.last_request = time.monotonic()

    def _load_robots(self, origin: str) -> RobotFileParser:
        url = origin + "/robots.txt"
        parser = RobotFileParser(url)
        for _ in range(6):
            if urlsplit(url).hostname != self.host:
                raise _AccessError("robots.txt redirected outside the seed hostname")
            try:
                ensure_public_url(url)
                self._wait(self.delay)
                with self.session.get(
                    url,
                    timeout=self.timeout,
                    headers={"User-Agent": USER_AGENT},
                    allow_redirects=False,
                    stream=True,
                ) as response:
                    status = response.status_code
                    if status in {301, 302, 303, 307, 308}:
                        location = response.headers.get("Location")
                        if not location:
                            raise _AccessError("robots.txt redirect has no target")
                        url = normalize_url(location, url)
                        continue
                    if status in {401, 403}:
                        parser.disallow_all = True
                    elif status == 429:
                        raise _AccessError("robots.txt returned HTTP 429 (rate limited)")
                    elif 400 <= status < 500:
                        parser.allow_all = True
                    else:
                        response.raise_for_status()
                        body = read_limited_body(response, MAX_ROBOTS_BYTES)
                        parser.parse(body.decode("utf-8", errors="replace").splitlines())
                    return parser
            except (FetchError, requests.RequestException, ValueError) as exc:
                raise _AccessError(f"Could not read robots.txt: {exc}") from exc
        raise _AccessError("Too many redirects while reading robots.txt")

    def before_request(self, url: str) -> None:
        try:
            url = normalize_url(url)
        except (ValueError, UnicodeError) as exc:
            raise _AccessError(f"Invalid URL: {exc}") from exc
        if url in self.requested:
            raise _AlreadyVisited()
        parsed = urlsplit(url)
        if parsed.hostname != self.host:
            raise _AccessError("URL or redirect is outside the seed hostname")
        origin = urlunsplit((parsed.scheme, parsed.netloc, "", "", ""))
        if origin not in self.robots:
            self.robots[origin] = self._load_robots(origin)
        rules = self.robots[origin]
        if not rules.can_fetch(USER_AGENT, url):
            raise _AccessError("Blocked by robots.txt")
        delay = rules.crawl_delay(USER_AGENT) or 0
        self._wait(max(self.delay, delay))
        self.requested.add(url)


def crawl_site(
    start_url: str,
    *,
    max_articles: int = 20,
    max_pages: int = 100,
    max_depth: int = 2,
    request_delay: float = 1.0,
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
    max_response_bytes: int = DEFAULT_MAX_RESPONSE_BYTES,
    article_filter: Callable[[str], bool] | None = None,
    follow_filter: Callable[[str], bool] | None = None,
    is_new_article: Callable[[Article], bool] | None = None,
    include_seed: bool = False,
    max_query_variants: int = 3,
    diagnostics: bool = False,
    session: requests.Session | None = None,
) -> CrawlResult:
    """Crawl public HTML links on the seed hostname in breadth-first order.

    The seed is always attempted at depth zero. The crawl stops at whichever limit
    comes first: ``max_articles`` counts article pages returned, and ``max_pages``
    counts every attempted page (including listings and failures), excluding robots
    and redirect requests. Pass ``is_new_article`` to count only the articles it
    accepts; the others are still returned.
    Article pages are included in ``pages``: the URL must not be ruled out and the
    HTML must look like an article (see ``article_signal``). Other pages are
    traversed without becoming results. A custom ``article_filter`` replaces both
    checks; ``follow_filter`` chooses listing links to traverse. Listings at
    ``max_depth`` are not requested, since their links would not be followed. Access and fetch
    errors are always recorded; extraction errors are recorded for article
    candidates. ``include_seed=True`` explicitly returns an extractable seed even
    when it is an index. ``max_query_variants`` bounds queued URLs per path.
    Set ``diagnostics=True`` to record sanitized page and link decisions.
    """
    if (
        isinstance(max_query_variants, bool)
        or not isinstance(max_query_variants, int)
        or max_query_variants < 1
    ):
        raise ValueError("max_query_variants must be a positive integer")
    seed = normalize_url(start_url)
    if isinstance(max_pages, bool) or not isinstance(max_pages, int) or max_pages < 1:
        raise ValueError("max_pages must be a positive integer")
    if isinstance(max_articles, bool) or not isinstance(max_articles, int) or max_articles < 1:
        raise ValueError("max_articles must be a positive integer")
    if isinstance(max_depth, bool) or not isinstance(max_depth, int) or max_depth < 0:
        raise ValueError("max_depth must be a non-negative integer")
    if not math.isfinite(request_delay) or request_delay < 0:
        raise ValueError("request_delay must be finite and non-negative")
    if not math.isfinite(timeout) or timeout <= 0:
        raise ValueError("timeout must be finite and greater than zero")
    if (
        isinstance(max_response_bytes, bool)
        or not isinstance(max_response_bytes, int)
        or max_response_bytes < 1
    ):
        raise ValueError("max_response_bytes must be a positive integer")

    host = urlsplit(seed).hostname
    assert host is not None
    client = session or requests.Session()
    rules = _CrawlRules(host, client, timeout, request_delay)
    select_article = is_article_url if article_filter is None else article_filter
    follow_link = is_discovery_url if follow_filter is None else follow_filter
    queue = deque([(seed, 0, include_seed)])
    queued = {seed}
    # Bound pagination and faceted URLs even when every query is unique.
    seed_parts = urlsplit(seed)
    variants = {(seed_parts.netloc, seed_parts.path): 1}
    result = CrawlResult(seed_url=seed)
    new_articles = 0

    try:
        while queue and len(result.visited_urls) < max_pages and new_articles < max_articles:
            url, depth, force_include = queue.popleft()
            if url in rules.requested:
                continue
            result.visited_urls.append(url)
            # Only appended (and later filled in) when diagnostics are enabled.
            diagnostic = {"event": "page_diagnostic", "page": page_address(url), "depth": depth}
            if diagnostics:
                result.diagnostics.append(diagnostic)
            try:
                scraped = scrape_url(
                    url,
                    timeout=timeout,
                    session=client,
                    before_request=rules.before_request,
                    max_response_bytes=max_response_bytes,
                )
            except _AlreadyVisited:
                diagnostic["status"] = "already_visited"
                continue
            except FetchError as exc:
                stage = "access" if isinstance(exc, _AccessError) else "fetch"
                result.failures.append(CrawlFailure(url, stage, str(exc)))
                diagnostic.update(status="failed", stage=stage, message=safe_message(exc))
                continue
            except Exception as exc:
                result.failures.append(CrawlFailure(url, "extract", type(exc).__name__))
                diagnostic.update(status="failed", stage="extract", message=type(exc).__name__)
                continue
            final_url = normalize_url(scraped.url)
            candidate = select_article(final_url)
            # A caller's own filter is trusted without checking the HTML.
            signal = article_signal(scraped.html) if candidate and article_filter is None else None
            include_page = force_include or (
                candidate and (article_filter is not None or signal is not None)
            )
            if diagnostics:
                diagnostic.update(_page_details(scraped, final_url, include_page))
                if candidate and not include_page:
                    diagnostic["page_kind"] = "not_an_article"
                if signal is not None:
                    diagnostic["article_signal"] = signal
            if scraped.page is not None and include_page:
                result.pages.append(scraped.page)
                if is_new_article is None or is_new_article(scraped.page):
                    new_articles += 1
            elif scraped.page is None and include_page:
                result.failures.append(CrawlFailure(
                    final_url, "extract", scraped.extraction_error or "No extractable content",
                ))
            if depth >= max_depth:
                continue
            counts = {}
            samples = {}
            for link in discover_links(scraped.html, final_url):
                article_candidate = False
                parts = urlsplit(link)
                key = (parts.netloc, parts.path)
                if parts.hostname != host:
                    decision = "outside_hostname"
                elif link in queued or link in rules.requested:
                    decision = "already_seen"
                elif variants.get(key, 0) >= max_query_variants:
                    decision = "too_many_variants"
                else:
                    article_candidate = select_article(link)
                    if article_candidate:
                        decision = "article"
                    elif follow_link(link):
                        decision = "listing" if depth + 1 < max_depth else "listing_too_deep"
                    else:
                        decision = "filtered_out"
                if decision in {"article", "listing"}:
                    queued.add(link)
                    variants[key] = variants.get(key, 0) + 1
                    queue.append((link, depth + 1, False))
                if diagnostics:
                    counts[decision] = counts.get(decision, 0) + 1
                    examples = samples.setdefault(decision, [])
                    if len(examples) < 5:
                        examples.append(page_address(link))
            if diagnostics:
                diagnostic.update(link_counts=counts, link_samples=samples)
        if diagnostics:
            result.diagnostics.append({
                "event": "crawl_limits",
                "max_articles": max_articles,
                "new_articles": new_articles,
                "article_limit_reached": new_articles >= max_articles,
                "max_pages": max_pages,
                "max_depth": max_depth,
                "page_budget_reached": len(result.visited_urls) >= max_pages,
                "queued_pages_remaining": len(queue),
            })
    finally:
        if session is None:
            client.close()
    return result


def scrape_pages(
    urls: list[str],
    *,
    request_delay: float = 1.0,
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
    session: requests.Session | None = None,
) -> CrawlResult:
    """Scrape article URLs found by a feed, sitemap, or API, without following links.

    Each hostname keeps the crawler's robots.txt, request-delay, and redirect rules.
    """
    client = session or requests.Session()
    rules: dict[str, _CrawlRules] = {}
    result = CrawlResult(seed_url=urls[0] if urls else "")
    try:
        for url in urls:
            host = urlsplit(url).hostname or ""
            host_rules = rules.setdefault(host, _CrawlRules(host, client, timeout, request_delay))
            result.visited_urls.append(url)
            try:
                scraped = scrape_url(
                    url, timeout=timeout, session=client,
                    before_request=host_rules.before_request,
                )
            except _AlreadyVisited:
                continue
            except FetchError as exc:
                stage = "access" if isinstance(exc, _AccessError) else "fetch"
                result.failures.append(CrawlFailure(url, stage, str(exc)))
                continue
            except Exception as exc:
                result.failures.append(CrawlFailure(url, "extract", type(exc).__name__))
                continue
            if scraped.page is not None:
                result.pages.append(scraped.page)
            else:
                result.failures.append(CrawlFailure(
                    normalize_url(scraped.url), "extract",
                    scraped.extraction_error or "No extractable content",
                ))
    finally:
        if session is None:
            client.close()
    return result


def _page_details(scraped: ScrapeResult, final_url: str, include_page: bool) -> dict:
    """Summarize a fetched page for logs without its content or query string."""
    title = re.search(r"<title\b[^>]*>(.*?)</title\s*>", scraped.html, re.I | re.S)
    return {
        "final_page": page_address(final_url),
        "page_kind": "article_candidate" if include_page else "listing",
        "status": "fetched",
        "http_status": scraped.status_code,
        "content_type": safe_message(scraped.content_type or "unknown"),
        "page_title": safe_message(" ".join(unescape(title.group(1)).split()))[:200] if title else None,
        "html_characters": len(scraped.html),
        "extracted_characters": len(scraped.page.article_text) if scraped.page else 0,
        "text_extraction": "succeeded" if scraped.page else "empty",
    }
