"""Find a source's new articles from its feed, sitemap, or API instead of crawling."""

import json
import re
import time
from collections.abc import Callable, Iterator
from dataclasses import dataclass, replace
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime

from lxml import etree, html

from .crawler import is_article_url, normalize_url
from .fetcher import FetchError, fetch_page_result

DEFAULT_MAX_AGE_DAYS = 14
MAX_CHILD_SITEMAPS = 5
_XML_TYPES = {
    "application/xml", "text/xml", "application/rss+xml",
    "application/atom+xml", "application/rdf+xml", "text/plain",
}
_JSON_TYPES = {"application/json"}
_DATE_FIELDS = ("pubDate", "published", "date", "updated")

Fetch = Callable[[str, set[str]], str]


@dataclass(frozen=True, slots=True)
class Candidate:
    """One article a source announced. ``text`` is set when the API returns the body."""

    url: str
    title: str | None = None
    summary: str | None = None
    published_at: datetime | None = None
    text: str | None = None
    tags: tuple[str, ...] = ()


def _plain(value) -> str | None:
    """Reduce an HTML fragment from a feed or API to plain text."""
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        value = html.fromstring(f"<div>{value}</div>").text_content()
    except (etree.ParserError, ValueError):
        pass
    return " ".join(value.split()) or None


def _date(value) -> datetime | None:
    """Accept the date forms feeds, sitemaps, and APIs use; unknown forms are ignored."""
    value = str(value or "").strip()
    try:
        if value.isdigit():
            parsed = datetime.fromtimestamp(int(value), timezone.utc)
        else:
            try:
                parsed = datetime.fromisoformat(value)
            except ValueError:
                parsed = parsedate_to_datetime(value)
    except (ValueError, TypeError, OverflowError):
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def _xml(text: str):
    parser = etree.XMLParser(resolve_entities=False, no_network=True, recover=True)
    root = etree.fromstring(re.sub(r"^\s*<\?xml[^>]*\?>", "", text).encode("utf-8"), parser)
    if root is None:
        raise FetchError("Response is not XML.")
    return root


def _name(element) -> str:
    return etree.QName(element).localname if isinstance(element.tag, str) else ""


def _fields(element) -> dict[str, str]:
    """First value of each child tag, ignoring namespaces (RSS, Atom, and sitemaps differ)."""
    fields: dict[str, str] = {}
    for child in element:
        name = _name(child)
        if name == "link" and child.get("href"):
            if child.get("rel") not in (None, "alternate"):
                continue
            value = child.get("href")
        else:
            value = "".join(child.itertext())
        if value.strip():
            fields.setdefault(name, value.strip())
    return fields


def _feed(url: str, config: dict, fetch: Fetch) -> Iterator[Candidate]:
    """RSS 2.0, RSS 1.0, and Atom entries."""
    for entry in _xml(fetch(url, _XML_TYPES)).iter():
        if _name(entry) not in {"item", "entry"}:
            continue
        fields = _fields(entry)
        if "link" in fields:
            yield Candidate(
                url=fields["link"], title=_plain(fields.get("title")),
                summary=_plain(fields.get("description") or fields.get("summary")),
                published_at=next(filter(None, (_date(fields.get(key)) for key in _DATE_FIELDS)), None),
            )


def _sitemap(url: str, config: dict, fetch: Fetch, nested: bool = False) -> Iterator[Candidate]:
    """Pages a sitemap dates; an index is followed one level into its newest files."""
    root = _xml(fetch(url, _XML_TYPES))
    entries = [_fields(element) for element in root if _name(element) in {"url", "sitemap"}]
    entries = [entry for entry in entries if "loc" in entry]
    entries.sort(
        key=lambda entry: _date(entry.get("lastmod")) or datetime.min.replace(tzinfo=timezone.utc),
        reverse=True,
    )
    if _name(root) == "sitemapindex":
        for entry in [] if nested else entries[:MAX_CHILD_SITEMAPS]:
            yield from _sitemap(entry["loc"], config, fetch, nested=True)
        return
    for entry in entries:
        # An undated page cannot be told apart from the site's whole archive.
        modified = _date(entry.get("lastmod"))
        if modified is not None and is_article_url(entry["loc"]):
            yield Candidate(url=entry["loc"], published_at=modified)


def _doj(url: str, config: dict, fetch: Fetch) -> Iterator[Candidate]:
    """justice.gov press releases, newest first. The API has no topic filter."""
    for page in range(min(int(config.get("pages", 2)), 10)):
        data = json.loads(fetch(
            f"{url}?pagesize=50&sort=date&direction=DESC&page={page}", _JSON_TYPES,
        ))
        for release in data["results"]:
            yield Candidate(
                url=release["url"], title=_plain(release.get("title")),
                summary=_plain(release.get("teaser")), published_at=_date(release.get("date")),
                text=_plain(release.get("body")),
                tags=tuple(topic["name"] for topic in release.get("topic") or []),
            )


# Each API adapter is (default address, reader). Keyed APIs are added here.
API_ADAPTERS = {
    "doj": ("https://www.justice.gov/api/v1/press_releases.json", _doj),
}


def _matches(candidate: Candidate, config: dict) -> bool:
    """Keep a candidate that has a wanted topic or mentions a keyword; no filter keeps all."""
    topics = {topic.lower() for topic in config.get("topics", [])}
    keywords = [keyword.lower() for keyword in config.get("keywords", [])]
    if not topics and not keywords:
        return True
    if topics.intersection(tag.lower() for tag in candidate.tags):
        return True
    searched = " ".join(filter(None, (
        candidate.url, candidate.title, candidate.summary, candidate.text,
    ))).lower()
    return any(keyword in searched for keyword in keywords)


def discover(
    method: str, url: str | None, config: dict | None = None, *,
    request_delay: float = 1.0, session=None, now: datetime | None = None,
) -> list[Candidate]:
    """Return recent, matching, de-duplicated candidates in the order the source lists them.

    Settings in ``config``: ``keywords`` and ``topics`` (keep a candidate matching
    either), ``max_age_days`` (default 14), and for ``api`` sources ``adapter``
    and ``pages``. Bad settings raise ``ValueError`` before any request; an
    unreachable or malformed feed, sitemap, or API response raises ``FetchError``.
    """
    config = config or {}
    if method == "api":
        if config.get("adapter") not in API_ADAPTERS:
            raise ValueError("Source has no supported API adapter.")
        default_url, reader = API_ADAPTERS[config["adapter"]]
        url = url or default_url
    elif method in {"feed", "sitemap"}:
        reader = _feed if method == "feed" else _sitemap
    else:
        raise ValueError(f"Unsupported collection method: {method!r}.")
    if not url:
        raise ValueError("Source has no collection_url.")
    cutoff = (now or datetime.now(timezone.utc)) - timedelta(
        days=float(config.get("max_age_days", DEFAULT_MAX_AGE_DAYS)),
    )
    requests_made = 0

    def fetch(address: str, media_types: set[str]) -> str:
        nonlocal requests_made
        if requests_made:
            time.sleep(request_delay)
        requests_made += 1
        try:
            return fetch_page_result(address, session=session, media_types=media_types).html
        except ValueError as exc:
            raise FetchError(str(exc)) from exc

    candidates: dict[str, Candidate] = {}
    try:
        for candidate in reader(url, config, fetch):
            try:
                link = normalize_url(candidate.url, url)
            except (ValueError, UnicodeError):
                continue
            recent = candidate.published_at is None or candidate.published_at >= cutoff
            if recent and link not in candidates and _matches(candidate, config):
                # A sitemap dates a page's last edit, which is not its publication date.
                published_at = None if method == "sitemap" else candidate.published_at
                candidates[link] = replace(candidate, url=link, published_at=published_at)
    except (KeyError, TypeError, AttributeError, json.JSONDecodeError, etree.XMLSyntaxError) as exc:
        raise FetchError(f"Unexpected {method} response ({type(exc).__name__}).") from exc
    return list(candidates.values())
