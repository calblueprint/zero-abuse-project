"""Private subprocess protocol for Via URL: one JSON request on stdin, one JSON
result on stdout. Imports a single article; links on the page are never followed."""
import json
import sys
from contextlib import ExitStack
from uuid import UUID

from pydantic import BaseModel, ConfigDict, StrictBool, StrictStr

from scripts.documents.cli import apply_resource_limits, attached, extract_document
from scripts.documents.extract import MAX_TEXT, DocumentError
from scripts.documents.safe_fetch import UrlImportError, fetch_article_html, parse_target
from scripts.ingestion.dedup import clean_url, content_hash, url_key
from scripts.ingestion.repository import PostgresRepository
from scripts.intelligence.extractor import client_from_environment, model_from_environment
from scripts.scraper.crawler import normalize_url
from scripts.scraper.extractor import ExtractionError, extract_page

MAX_REQUEST_BYTES = 8 * 1024
FAILED = "Couldn't import this URL. Check server configuration or try again."
DUPLICATE = {"status": "duplicate", "message": "This article is already in the library."}


class UrlImportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    url: StrictStr
    uploaded_by: UUID
    admin_only: StrictBool = False
    # Set to add the page as a source of this incident instead of importing it.
    item_id: UUID | None = None


def attach_url_source(request: UrlImportRequest, *, repository=None, fetch=fetch_article_html):
    """Fetch one page for its title and date and attach it to an incident.

    No model runs and no text is kept. A page with no readable article (one
    drawn by scripts, say) is still attached, by its link alone.
    """
    with ExitStack() as stack:
        if repository is None:
            repository = PostgresRepository.from_environment()
            stack.callback(repository.close)
        page = fetch(parse_target(request.url).url)
        url = clean_url(normalize_url(page.url))
        try:
            article = extract_page(page.html, url)
        except ExtractionError:
            article = None
        outcome = repository.attach_source(
            str(request.item_id), url=url, url_key=url_key(url),
            content_hash=content_hash(article.article_text if article else page.html),
            added_by=str(request.uploaded_by),
            title=article.title if article else None,
            author=article.author if article else None,
            published_at=article.published_at if article else None,
        )
        return attached(outcome, request.item_id)


def ingest_url_import(request: UrlImportRequest, *, repository=None, client=None,
                      model=None, fetch=fetch_article_html):
    """Fetch one page, extract it, and save through the shared item writer."""
    requested = parse_target(request.url).url
    with ExitStack() as stack:
        if repository is None:
            repository = PostgresRepository.from_environment()
            stack.callback(repository.close)
        # Duplicates of crawled or previously imported articles cost no request.
        if repository.article_exists(requested):
            return DUPLICATE
        selected_model = model or model_from_environment()
        page = fetch(requested)
        final_url = normalize_url(page.url)
        if final_url != requested and repository.article_exists(final_url):
            return DUPLICATE
        try:
            article = extract_page(page.html, final_url)
        except ExtractionError as exc:
            raise UrlImportError("No readable article text was found at this URL.") from exc
        sections = [part.strip() for part in (
            article.title, article.meta_description, article.article_text,
        ) if part and part.strip()]
        if sum(map(len, sections)) > MAX_TEXT:
            raise UrlImportError("This article exceeds 120,000 characters. Use Via PDF with an excerpt.")
        if client is None:
            client = client_from_environment()
            stack.callback(client.client.close)
        intelligence = extract_document(
            sections, client=client, model=selected_model, title=article.title or final_url,
        )
        item_id = repository.save_web_import(
            intelligence, source_url=final_url, published_at=article.published_at,
            uploaded_by=str(request.uploaded_by), admin_only=request.admin_only,
        )
        if item_id is None:
            return DUPLICATE
        return {"status": "saved", "message": "Incident created.", "itemId": item_id}


def process(raw):
    """One JSON-safe result for the CLI and the hosted worker alike."""
    try:
        if len(raw) > MAX_REQUEST_BYTES:
            raise UrlImportError("Import request is too large.")
        request = UrlImportRequest.model_validate_json(raw)
        return attach_url_source(request) if request.item_id else ingest_url_import(request)
    except (UrlImportError, DocumentError) as exc:
        return {"status": "failed", "message": str(exc)}
    except Exception:
        # Never log page contents, provider errors, or database errors.
        return {"status": "failed", "message": FAILED}


def main():
    try:
        apply_resource_limits()
        result = process(sys.stdin.buffer.read(MAX_REQUEST_BYTES + 1))
    except Exception:
        result = {"status": "failed", "message": FAILED}
    print(json.dumps(result))


if __name__ == "__main__":
    main()
