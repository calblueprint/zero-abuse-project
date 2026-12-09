"""Small PostgreSQL adapter for ingestion; no database work occurs on import."""

import json
import os
from datetime import datetime
from typing import Protocol
from urllib.parse import urlsplit

from scripts.intelligence.models import ExtractionResult
from scripts.scraper.crawler import normalize_url

from .models import ProcessedPage, Source


class Repository(Protocol):
    def get_source(self, source_id: str) -> Source: ...
    def article_exists(self, url: str) -> bool: ...
    def get_processed_page(self, url: str) -> ProcessedPage | None: ...
    def record_processing(self, url: str, page: ProcessedPage) -> None: ...
    def save_intelligence(self, source_id: str, result: ExtractionResult) -> str | None: ...
    def record_crawl_outcome(self, source_id: str, at: datetime, succeeded: bool) -> bool: ...


class PostgresRepository:
    """Own a dedicated autocommit connection; each write gets its own transaction."""

    def __init__(self, connection):
        from psycopg.pq import TransactionStatus

        if not connection.autocommit or connection.info.transaction_status != TransactionStatus.IDLE:
            raise ValueError("PostgresRepository requires an idle connection with autocommit=True.")
        self.connection = connection

    @classmethod
    def from_environment(cls):
        database_url = os.getenv("DATABASE_URL", "").strip()
        if not database_url:
            raise ValueError("Set DATABASE_URL or supply a repository.")
        import psycopg

        local = urlsplit(database_url).hostname in {"localhost", "127.0.0.1", "::1"}
        connection = psycopg.connect(
            database_url, autocommit=True, prepare_threshold=None,
            connect_timeout=10, sslmode="disable" if local else "require",
        )
        return cls(connection)

    def close(self) -> None:
        self.connection.close()

    def get_source(self, source_id: str) -> Source:
        row = self.connection.execute(
            "SELECT source_id, base_url, is_active FROM sources WHERE source_id = %s",
            (source_id,),
        ).fetchone()
        if row is None:
            raise ValueError("Source does not exist.")
        return Source(str(row[0]), row[1], row[2])

    def article_exists(self, url: str) -> bool:
        return self.connection.execute(
            "SELECT 1 FROM itel_items WHERE source_url = %s LIMIT 1",
            (normalize_url(url),),
        ).fetchone() is not None

    def get_processed_page(self, url: str) -> ProcessedPage | None:
        row = self.connection.execute(
            """SELECT content_hash, assessment_key, relevance, relevance_reason
               FROM processed_pages WHERE source_url = %s""",
            (normalize_url(url),),
        ).fetchone()
        return ProcessedPage(*row) if row is not None else None

    def record_processing(self, url: str, page: ProcessedPage) -> None:
        with self.connection.transaction():
            self.connection.execute(
                """INSERT INTO processed_pages (
                    source_url, content_hash, assessment_key, relevance, relevance_reason
                ) VALUES (%s, %s, %s, %s, %s)
                ON CONFLICT (source_url) DO UPDATE SET
                    content_hash = EXCLUDED.content_hash,
                    assessment_key = EXCLUDED.assessment_key,
                    relevance = EXCLUDED.relevance,
                    relevance_reason = EXCLUDED.relevance_reason,
                    processed_at = now()""",
                (normalize_url(url), page.content_hash, page.assessment_key,
                 page.relevance, page.relevance_reason),
            )

    def save_intelligence(self, source_id: str, result: ExtractionResult) -> str | None:
        if result.relevance != "relevant" or result.intelligence is None:
            raise ValueError("Only relevant, validated intelligence can be saved.")
        url = normalize_url(str(result.article.url))
        intelligence = result.intelligence.model_dump(mode="json")
        fields = (
            "exploitation_type", "platform", "technology", "affected_population",
            "offender_tactic", "geography", "intel_type", "zap_program_relevance",
        )
        # Preserve list values in the existing varchar columns, without a schema migration.
        classifications = [json.dumps(intelligence[key], ensure_ascii=False) for key in fields]
        with self.connection.transaction():
            # Serialize saves of the same URL by ingestion workers, then recheck.
            # Other writers must use this adapter too for this guarantee to hold.
            self.connection.execute(
                "SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", (url,),
            )
            if self.article_exists(url):
                return None
            row = self.connection.execute(
                """INSERT INTO itel_items (
                    source_id, source_url, published_at, added_at, title, tldr,
                    exploitation_type, platform, technology, affected_population,
                    offender_tactic, geography, intel_type, zap_relevance
                ) VALUES (%s, %s, %s, now(), %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING item_id""",
                (source_id, url, result.article.published_at,
                 intelligence["title"], intelligence["summary"], *classifications),
            ).fetchone()
            item_id = str(row[0])
            self.save_locations(item_id, intelligence["geography"])
        return item_id

    def save_locations(self, item_id: str, locations: list[dict]) -> None:
        for location in locations:
            standardized = location.get("standardized") or {}
            self.connection.execute(
                """INSERT INTO item_locations (
                    item_id, raw_extracted, country_code, state_code,
                    county_fips, county_name, city, regions, resolution_status
                ) VALUES (%s, %s::jsonb, %s, %s, %s, %s, %s, %s, %s)""",
                (item_id, json.dumps(location["raw_extracted"], ensure_ascii=False),
                 standardized.get("country_code") or location["raw_extracted"].get("country_code"), standardized.get("state_code"),
                 standardized.get("county_fips"), standardized.get("county"),
                 standardized.get("city"), standardized.get("regions", []),
                 standardized.get("status", "unmatched")),
            )

    def record_crawl_outcome(self, source_id: str, at: datetime, succeeded: bool) -> bool:
        with self.connection.transaction():
            row = self.connection.execute(
                """UPDATE sources
                   SET last_crawled_at = %s, last_crawl_succeeded = %s
                   WHERE source_id = %s
                     AND (last_crawled_at IS NULL OR last_crawled_at <= %s)
                   RETURNING source_id""",
                (at, succeeded, source_id, at),
            ).fetchone()
            self.connection.execute(
                """INSERT INTO source_crawl_runs (source_id, finished_at, succeeded)
                   VALUES (%s, %s, %s)
                   ON CONFLICT (source_id, finished_at)
                   DO UPDATE SET succeeded = excluded.succeeded""",
                (source_id, at, succeeded),
            )
            return row is not None
