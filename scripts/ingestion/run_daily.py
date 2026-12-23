import json
import os
import sys

from dotenv import load_dotenv

from scripts.ingestion import ingest_source
from scripts.ingestion.repository import PostgresRepository
from scripts.intelligence.embeddings import DEFAULT_EMBEDDING_MODEL, Embedder
from scripts.intelligence.extractor import client_from_environment, model_from_environment
from scripts.scraper.crawler import page_address, safe_message


def main():
    # Useful locally; GitHub Actions supplies environment variables directly.
    load_dotenv(".env.local")

    repository = PostgresRepository.from_environment()
    try:
        rows = repository.connection.execute(
            """
            SELECT source_id, name, collection_method
            FROM sources
            WHERE is_active = true
              -- Upload and URL-import sources have nothing to crawl.
              AND base_url IS NOT NULL
            ORDER BY source_id
            """
        ).fetchall()
    finally:
        repository.close()

    print(f"Found {len(rows)} active sources.", flush=True)
    had_failures = False
    # One model connection for the run: Gemini unless the CRAWL_INTEL_*
    # settings name another OpenAI-compatible endpoint and model.
    model = model_from_environment()
    client = client_from_environment()
    # Embeddings for matching articles to existing items use the same endpoint.
    embedder = Embedder(
        client.client,
        os.getenv("CRAWL_INTEL_EMBEDDING_MODEL", "").strip() or DEFAULT_EMBEDDING_MODEL,
    )

    for source_id, source_name, collection_method in rows:
        source_id = str(source_id)
        context = {"source_id": source_id, "source_name": safe_message(source_name)}
        print(json.dumps({"event": "crawl_started", **context}), flush=True)

        try:
            summary = ingest_source(
                source_id,
                max_articles=20,
                max_pages=100,
                request_delay=1.0,
                client=client,
                model=model,
                embedder=embedder,
                diagnostics=True,
            )

            for diagnostic in summary.diagnostics:
                print(json.dumps({**diagnostic, **context}), flush=True)

            # Log counts without publishing article content or full URLs.
            print(json.dumps({
                "event": "crawl_completed",
                **context,
                "saved": summary.saved,
                "skipped": summary.skipped,
                "irrelevant": summary.irrelevant,
                "pending_review": summary.pending_review,
                "failed": summary.failed,
                "visited_pages": len(summary.visited_urls),
                "run_errors": [safe_message(error) for error in summary.run_errors],
            }), flush=True)

            for page in summary.pages:
                if page.status == "failed":
                    print(json.dumps({
                        "event": "page_failed",
                        **context,
                        "page": page_address(page.url),
                        "stage": page.stage,
                        "message": safe_message(page.message or "No error detail available."),
                    }), flush=True)

            # A feed, sitemap or API with nothing new is normal; an empty crawl is not.
            if collection_method == "crawl" and not summary.pages and not summary.run_errors:
                print(json.dumps({
                    "event": "no_articles_discovered",
                    **context,
                    "message": "Check the source listing URL and crawl filters if this persists.",
                }), flush=True)

            if summary.failed or summary.run_errors:
                had_failures = True

        except Exception as exc:
            # Continue with other sources; avoid logging credentials
            # that could appear inside database/provider error messages.
            print(json.dumps({
                "event": "crawl_failed",
                **context,
                "error_type": type(exc).__name__,
            }), flush=True)
            had_failures = True

    client.client.close()
    return 1 if had_failures else 0


if __name__ == "__main__":
    sys.exit(main())
