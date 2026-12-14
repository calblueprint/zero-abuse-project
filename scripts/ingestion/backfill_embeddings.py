"""Embed items saved before matching existed, so new articles can be matched to them.

Run once after migration 0021: python -m scripts.ingestion.backfill_embeddings
Uses the daily crawl's CRAWL_INTEL_* settings. Items that already have
embeddings are skipped, so an interrupted run can simply be started again.
"""

import os

from dotenv import load_dotenv

from scripts.ingestion.repository import PostgresRepository
from scripts.intelligence.embeddings import DEFAULT_EMBEDDING_MODEL, Embedder, ItemEmbeddings
from scripts.intelligence.extractor import create_client


def main() -> None:
    load_dotenv(".env.local")
    load_dotenv()
    repository = PostgresRepository.from_environment()
    client = create_client(
        os.getenv("CRAWL_INTEL_API_KEY") or os.getenv("OPENAI_API_KEY"),
        os.getenv("CRAWL_INTEL_BASE_URL"),
        float(os.getenv("CRAWL_INTEL_REQUESTS_PER_MINUTE") or 0) or None,
    )
    embedder = Embedder(
        client.client,
        os.getenv("CRAWL_INTEL_EMBEDDING_MODEL", "").strip() or DEFAULT_EMBEDDING_MODEL,
    )
    embedded = 0
    try:
        rows = repository.connection.execute(
            """SELECT item_id, title, tldr FROM itel_items i
               WHERE archived_at IS NULL AND upload_hash IS NULL
                 AND title IS NOT NULL AND tldr IS NOT NULL
                 AND NOT EXISTS (SELECT 1 FROM item_embeddings e WHERE e.item_id = i.item_id)
               ORDER BY added_at"""
        ).fetchall()
        for item_id, title, summary in rows:
            # Older items have no identifying facts, so only these two kinds exist.
            texts = {"title": title.strip(), "summary": summary.strip()}
            texts = {kind: text for kind, text in texts.items() if text}
            if not texts:
                continue
            vectors = embedder.embed_texts(list(texts.values()))
            with repository.connection.transaction():
                repository._save_embeddings(
                    str(item_id), ItemEmbeddings(texts, dict(zip(texts, vectors))),
                )
            embedded += 1
    finally:
        client.client.close()
        repository.close()
    print(f"Embedded {embedded} of {len(rows)} items without embeddings.")


if __name__ == "__main__":
    main()
