import json
import os
import sys

from dotenv import load_dotenv

from scripts.ingestion import ingest_source
from scripts.ingestion.repository import PostgresRepository
from scripts.intelligence.embeddings import DEFAULT_EMBEDDING_MODEL, Embedder
from scripts.intelligence.extractor import create_client


def main():
    # Useful locally; GitHub Actions supplies environment variables directly.
    load_dotenv(".env.local")

    repository = PostgresRepository.from_environment()
    try:
        rows = repository.connection.execute(
            """
            SELECT source_id
            FROM sources
            WHERE is_active = true
              -- The shared row that owns uploaded documents has nothing to collect.
              AND type IS DISTINCT FROM 'document'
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

    for (source_id,) in rows:
        source_id = str(source_id)
        print(f"Crawling source {source_id}", flush=True)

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
                "source_id": source_id,
                "saved": summary.saved,
                "skipped": summary.skipped,
                "irrelevant": summary.irrelevant,
                "pending_review": summary.pending_review,
                "failed": summary.failed,
                "run_errors": summary.run_errors,
            }), flush=True)

            if summary.failed or summary.run_errors:
                had_failures = True

        except Exception as exc:
            # Continue with other sources; avoid logging credentials
            # that could appear inside database/provider error messages.
            print(
                f"Source {source_id} failed: {type(exc).__name__}",
                flush=True,
            )
            had_failures = True

    client.client.close()
    return 1 if had_failures else 0


if __name__ == "__main__":
    sys.exit(main())
