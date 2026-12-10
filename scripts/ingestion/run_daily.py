import json
import sys

from dotenv import load_dotenv

from scripts.ingestion import ingest_source
from scripts.ingestion.repository import PostgresRepository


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
              -- Upload and URL-import sources have nothing to crawl.
              AND base_url IS NOT NULL
            ORDER BY source_id
            """
        ).fetchall()
    finally:
        repository.close()

    print(f"Found {len(rows)} active sources.", flush=True)
    had_failures = False

    for (source_id,) in rows:
        source_id = str(source_id)
        print(f"Crawling source {source_id}", flush=True)

        try:
            summary = ingest_source(
                source_id,
                max_pages=20,
                request_delay=1.0,
            )

            # Log counts without publishing article content or URLs.
            print(json.dumps({
                "source_id": source_id,
                "saved": summary.saved,
                "skipped": summary.skipped,
                "irrelevant": summary.irrelevant,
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

    return 1 if had_failures else 0


if __name__ == "__main__":
    sys.exit(main())
