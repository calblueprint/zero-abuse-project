"""Scrape a page and access its extracted content."""

from scripts.models import Article

from .extractor import ExtractionError
from .connectors import Candidate, discover
from .crawler import crawl_site, scrape_pages
from .fetcher import FetchError, UnsafeUrlError
from .models import CrawlFailure, CrawlResult, ScrapeResult
from .scraper import scrape_url

__all__ = [
    "Article",
    "Candidate",
    "CrawlFailure",
    "CrawlResult",
    "ExtractionError",
    "FetchError",
    "ScrapeResult",
    "UnsafeUrlError",
    "crawl_site",
    "discover",
    "scrape_pages",
    "scrape_url",
]
