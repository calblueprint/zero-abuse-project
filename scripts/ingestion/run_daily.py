import json
import os
import re
import sys

from dotenv import load_dotenv

from scripts.ingestion import ingest_source
from scripts.ingestion.repository import PostgresRepository
from scripts.intelligence.embeddings import DEFAULT_EMBEDDING_MODEL, Embedder
from scripts.intelligence.extractor import create_client


def safe_message(message):
    """Keep credentials and embedded URLs out of public Actions logs."""
    text = str(message)
    for key in ("DATABASE_URL", "OPENAI_API_KEY"):
        secret = os.getenv(key)
        if secret:
            text = text.replace(secret, "[REDACTED]")
    return re.sub(r"https?://[^\s<>\"']+", "[URL omitted]", text)[:1000]


def main():
    # Useful locally; GitHub Actions supplies environment variables directly.
    load_dotenv(".env.local")

    repository = PostgresRepository.from_environment()
    try:
        rows = repository.connection.execute(
            """
            SELECT source_id, name
            FROM sources
            WHERE is_active = true
            ORDER BY source_id
            """
        ).fetchall()
    finally:
        repository.close()

    print(f"Found {len(rows)} active sources.", flush=True)
    had_failures = False
    # One model connection for the run: OpenRouter's free router unless the
    # CRAWL_INTEL_* settings name another OpenAI-compatible endpoint and model.
    model = os.getenv("CRAWL_INTEL_MODEL", "").strip() or "openrouter/free"
    client = create_client(
        os.getenv("CRAWL_INTEL_API_KEY") or os.getenv("OPENAI_API_KEY"),
        os.getenv("CRAWL_INTEL_BASE_URL"),
        float(os.getenv("CRAWL_INTEL_REQUESTS_PER_MINUTE") or 0) or None,
    )
    # Embeddings for matching articles to existing items use the same endpoint.
    embedder = Embedder(
        client.client,
        os.getenv("CRAWL_INTEL_EMBEDDING_MODEL", "").strip() or DEFAULT_EMBEDDING_MODEL,
    )

    for source_id, source_name in rows:
        source_id = str(source_id)
        context = {"source_id": source_id, "source_name": safe_message(source_name)}
        print(json.dumps({"event": "crawl_started", **context}), flush=True)

        try:
            summary = ingest_source(
                source_id,
                max_pages=20,
                request_delay=1.0,
                client=client,
                model=model,
                embedder=embedder,
            )

            # Log counts without publishing article content or URLs.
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
                        "stage": page.stage,
                        "message": safe_message(page.message or "No error detail available."),
                    }), flush=True)

            if not summary.pages and not summary.run_errors:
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
