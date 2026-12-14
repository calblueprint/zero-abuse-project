import hashlib
import unicodedata
from dataclasses import dataclass
from typing import Literal
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from courlan.clean import normalize_url as courlan_normalize_url

from scripts.models import Article
from scripts.scraper.fetcher import is_valid_url

# Trackers courlan's list does not cover. Its own list handles utm_*, fbclid,
# gclid, msclkid, mc_*, pk_*, mtm_*, ref, campaign, session, affiliate IDs, etc.
_EXTRA_TRACKING_PARAMS = frozenset({"smid", "cmpid", "ocid", "sref", "_hsenc", "_hsmi"})
_EXTRA_TRACKING_PREFIXES = ("hsa_",)


def clean_url(url: str) -> str:
    """Return the URL without fragments, tracking parameters, or trailing slashes."""
    # Pipeline URLs were already validated by the scraper; this guards other callers.
    if not is_valid_url(url):
        raise ValueError("Expected an absolute HTTP(S) URL")
    parsed = urlsplit(courlan_normalize_url(url.strip()))
    query = [
        (name, value)
        for name, value in parse_qsl(parsed.query, keep_blank_values=True)
        if name.lower() not in _EXTRA_TRACKING_PARAMS
        and not name.lower().startswith(_EXTRA_TRACKING_PREFIXES)
    ]
    path = parsed.path.rstrip("/") or "/"
    return urlunsplit((parsed.scheme, parsed.netloc, path, urlencode(query), ""))


def url_key(url: str) -> str:
    """Comparison key: the cleaned URL without its scheme, ``www.``, or root slash."""
    parsed = urlsplit(clean_url(url))
    host = parsed.netloc.removeprefix("www.")
    path = "" if parsed.path == "/" else parsed.path
    return f"{host}{path}" + (f"?{parsed.query}" if parsed.query else "")


def normalize_content(text: str) -> str:
    return " ".join(unicodedata.normalize("NFKC", text).casefold().split())


def content_hash(text: str) -> str:
    """SHA-256 of the normalized article text (the headline is not included)."""
    return hashlib.sha256(normalize_content(text).encode("utf-8")).hexdigest()


@dataclass(frozen=True)
class ArticleIdentity:
    url: str
    url_key: str
    content_hash: str


def article_identity(article: Article) -> ArticleIdentity:
    url = clean_url(str(article.url))
    return ArticleIdentity(url, url_key(url), content_hash(article.article_text))


DedupKind = Literal["unchanged", "source_updated", "duplicate_content", "new"]


@dataclass(frozen=True)
class DedupResult:
    """What the repository already knows about an incoming article.

    unchanged          same URL and same content hash: stop.
    source_updated     same URL, new content hash: new version of the linked item.
    duplicate_content  different URL, same content hash: new source link.
    new                neither the URL nor the content has been seen.
    """

    kind: DedupKind
    item_id: str | None = None
    article_id: str | None = None
