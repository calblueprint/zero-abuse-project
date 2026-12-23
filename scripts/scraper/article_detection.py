"""Decide from a page's HTML whether it is one article or a listing of others."""

import json
from collections import defaultdict

from lxml import etree, html as lxml_html

MIN_BODY_WORDS = 100
_ARTICLE_TYPES = {
    "Article", "NewsArticle", "BlogPosting", "Report", "ReportageNewsArticle",
    "AnalysisNewsArticle", "ScholarlyArticle", "TechArticle",
}
_LISTING_TYPES = {"CollectionPage", "SearchResultsPage"}
_PUBLISHED_META = {
    "article:published_time", "datepublished", "date.issued", "dc.date.issued", "dcterms.issued",
}


def _declared_types(document) -> list[set[str]]:
    """Schema.org types of the page's own JSON-LD objects.

    Nested objects are ignored: a listing describes the articles it links to.
    """
    declared = []
    for script in document.xpath("//script[contains(@type, 'ld+json')]"):
        try:
            data = json.loads(script.text or "", strict=False)
        except (ValueError, RecursionError):
            continue
        for item in data if isinstance(data, list) else [data]:
            if not isinstance(item, dict):
                continue
            graph = item.get("@graph")
            for node in [item, *(graph if isinstance(graph, list) else [])]:
                types = node.get("@type") if isinstance(node, dict) else None
                types = types if isinstance(types, list) else [types]
                declared.append({value for value in types if isinstance(value, str)})
    return declared


def _declares_article(document, types: list[set[str]]) -> bool:
    # Several top-level articles describe a listing's entries, not the page.
    if sum(bool(_ARTICLE_TYPES & names) for names in types) == 1:
        return True
    for meta in document.xpath("//meta[@content]"):
        name = (meta.get("property") or meta.get("name") or meta.get("itemprop") or "").lower()
        content = meta.get("content").strip()
        if name in _PUBLISHED_META and content:
            return True
        if name == "og:type" and content.lower() == "article":
            return True
    return False


def _body_words(document) -> int:
    """Words in the largest group of sibling paragraphs, without link text.

    An article's paragraphs share a parent. A listing's teasers each sit in
    their own card, so together they do not look like one body.
    """
    words = defaultdict(int)
    for paragraph in document.iter("p"):
        linked = sum(len(link.text_content().split()) for link in paragraph.iter("a"))
        words[paragraph.getparent()] += len(paragraph.text_content().split()) - linked
    return max(words.values(), default=0)


def article_signal(html: str) -> str | None:
    """Return why the page looks like an article, or ``None`` when it does not.

    ``metadata``: the page declares itself an article or a publication date.
    ``body``: it has one substantial block of prose. Many sites declare nothing,
    or call their articles ``website``, so missing metadata alone rejects nothing.
    A page declaring itself a collection is never an article.
    """
    try:
        document = lxml_html.document_fromstring(
            html.encode("utf-8", errors="replace"), parser=lxml_html.HTMLParser(encoding="utf-8"),
        )
    except (ValueError, etree.LxmlError):
        return None
    types = _declared_types(document)
    if any(_LISTING_TYPES & names for names in types):
        return None
    if _declares_article(document, types):
        return "metadata"
    return "body" if _body_words(document) >= MIN_BODY_WORDS else None
