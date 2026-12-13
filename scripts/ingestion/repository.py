"""Small PostgreSQL adapter for ingestion; no database work occurs on import."""

import json
import os
from datetime import datetime
from typing import Protocol
from uuid import UUID
from urllib.parse import urlsplit

from scripts.intelligence.models import ExtractionResult, IntelligenceItem
from scripts.scraper.crawler import normalize_url

from .models import ProcessedPage, Source


# Stable identity lets all workers reuse one source without another schema change.
UPLOADED_DOCUMENTS_SOURCE_ID = "a51bd16c-e3a5-4c6f-bdd6-97aa19a1fa63"
IMPORTED_LINKS_SOURCE_ID = "5d0f1b0e-7f43-4c55-9a9b-3f1f2c6e8a41"
# (source id, display name, advisory lock key). Both use type 'document' so the
# Sources page hides them unless the viewer can see one of their incidents.
_UPLOADED_DOCUMENTS = (UPLOADED_DOCUMENTS_SOURCE_ID, "Uploaded documents", "source:uploaded-documents")
_IMPORTED_LINKS = (IMPORTED_LINKS_SOURCE_ID, "Imported links", "source:imported-links")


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
            "SELECT 1 FROM itel_items WHERE source_url = %s AND upload_hash IS NULL LIMIT 1",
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
        if result.article.url is None:
            raise ValueError("Web ingestion requires a source URL.")
        return self._save_item(
            source_id, result.intelligence, source_url=str(result.article.url),
            published_at=result.article.published_at,
        )

    def document_exists(self, upload_hash: str) -> bool:
        return self.connection.execute(
            "SELECT 1 FROM itel_items WHERE upload_hash = %s LIMIT 1",
            (upload_hash,),
        ).fetchone() is not None

    def save_document(
        self, intelligence: IntelligenceItem, *, upload_hash: str,
        filename: str, uploaded_by: str, source_url: str | None = None,
        published_at: datetime | None = None,
        admin_only: bool = False,
    ) -> str | None:
        """Uploads bypass relevance assessment, then use the same item writer."""
        if len(upload_hash) != 64 or any(c not in "0123456789abcdef" for c in upload_hash):
            raise ValueError("Invalid document hash.")
        UUID(uploaded_by)
        return self._save_item(
            None, intelligence, source_url=source_url, published_at=published_at,
            upload_hash=upload_hash, filename=filename, uploaded_by=uploaded_by,
            admin_only=admin_only,
        )

    def attach_source(
        self, item_id: str, *, url: str, url_key: str, content_hash: str,
        added_by: str, title: str | None = None, author: str | None = None,
        published_at: datetime | None = None, upload: bool = False,
    ) -> str:
        """Attach an admin-chosen link or uploaded file to an existing incident.

        Returns "saved", "duplicate" (already on this incident), "taken" (it
        belongs to another incident) or "missing" (no such incident). The
        article's text is not kept.
        """
        UUID(item_id)
        UUID(added_by)
        with self.connection.transaction():
            self.connection.execute(
                "SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", (url_key,),
            )
            item = self.connection.execute(
                "SELECT source_url FROM itel_items WHERE item_id = %s", (item_id,),
            ).fetchone()
            if item is None:
                return "missing"
            attached = self.connection.execute(
                "SELECT item_id FROM item_articles WHERE url_key = %s", (url_key,),
            ).fetchall()
            # An incident's own link, compared the way url_key is built: without
            # the scheme, "www." or a trailing slash.
            primary = None if upload else self.connection.execute(
                r"""SELECT item_id FROM itel_items
                   WHERE upload_hash IS NULL AND regexp_replace(
                       regexp_replace(source_url, '^https?://(www[.])?', '', 'i'),
                       '^([^?]*?)/+([?].*)?$', '\1\2') = %s
                   LIMIT 1""",
                (url_key,),
            ).fetchone()
            owners = {str(row[0]) for row in [*attached, *([primary] if primary else [])]}
            if item_id in owners:
                return "duplicate"
            if owners or (upload and self.document_exists(content_hash)):
                return "taken"
            source_id = (
                self._shared_source(_UPLOADED_DOCUMENTS, added_by) if upload
                else self._publisher(url, added_by)
            )
            self.connection.execute(
                """INSERT INTO item_articles (
                    item_id, source_id, url, url_key, content_hash, title, author,
                    published_at, article_text, match_status
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, '', 'matched')""",
                (item_id, source_id, url, url_key, content_hash, title, author, published_at),
            )
            self.connection.execute(
                """UPDATE itel_items
                   SET source_urls = array_append(source_urls, %s), edited_at = now()
                   WHERE item_id = %s""",
                (url, item_id),
            )
            return "saved"

    def _publisher(self, url: str, added_by: str) -> str:
        """The monitored source a link's site belongs to, else Imported links."""
        host = (urlsplit(url).hostname or "").removeprefix("www.")
        row = self.connection.execute(
            """SELECT source_id FROM sources
               WHERE base_url IS NOT NULL
                 AND lower(substring(base_url from '^https?://(?:www[.])?([^/:?#]+)')) = %s
               ORDER BY is_active DESC, added_at LIMIT 1""",
            (host.lower(),),
        ).fetchone()
        return str(row[0]) if row else self._shared_source(_IMPORTED_LINKS, added_by)

    def save_web_import(
        self, intelligence: IntelligenceItem, *, source_url: str, uploaded_by: str,
        published_at: datetime | None = None, admin_only: bool = False,
    ) -> str | None:
        """Admin-selected article URL. Saved as a web item, so URL dedup is shared
        with the crawler in both directions."""
        if not source_url:
            raise ValueError("URL imports require a source URL.")
        UUID(uploaded_by)
        return self._save_item(
            None, intelligence, source_url=source_url, published_at=published_at,
            uploaded_by=uploaded_by, admin_only=admin_only, shared_source=_IMPORTED_LINKS,
        )

    def _shared_source(self, shared_source: tuple[str, str, str], uploaded_by: str) -> str:
        # Called inside the item's transaction. Source creation rolls back if the
        # item fails; this lock also serializes first imports of different items.
        source_id, name, lock_key = shared_source
        self.connection.execute(
            "SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))",
            (lock_key,),
        )
        row = self.connection.execute(
            "SELECT source_id, is_active FROM sources WHERE source_id = %s",
            (source_id,),
        ).fetchone()
        if row is not None:
            if row[1] is False:
                raise ValueError(f"{name} source is inactive.")
            return str(row[0])
        self.connection.execute(
            """INSERT INTO sources (source_id, name, type, is_active, added_by, added_at)
               VALUES (%s, %s, 'document', true, %s, now())""",
            (source_id, name, uploaded_by),
        )
        return source_id

    def _save_item(
        self, source_id: str | None, intelligence: IntelligenceItem, *,
        source_url: str | None, published_at: datetime | None,
        upload_hash: str | None = None, filename: str | None = None,
        uploaded_by: str | None = None, admin_only: bool = False,
        shared_source: tuple[str, str, str] | None = None,
    ) -> str | None:
        """One field mapping, duplicate check, transaction, and INSERT for both inputs."""
        url = normalize_url(source_url) if source_url else None
        values = intelligence.model_dump(mode="json")
        fields = (
            "exploitation_type", "platform", "technology", "affected_population",
            "offender_tactic", "geography", "intel_type", "zap_program_relevance",
        )
        classifications = [json.dumps(values[key], ensure_ascii=False) for key in fields]
        with self.connection.transaction():
            self.connection.execute(
                "SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))",
                (f"document:{upload_hash}" if upload_hash else url,),
            )
            duplicate = self.document_exists(upload_hash) if upload_hash else self.article_exists(url)
            if duplicate:
                return None
            if upload_hash:
                shared_source = _UPLOADED_DOCUMENTS
            if shared_source:
                source_id = self._shared_source(shared_source, uploaded_by)
            # Only uploads write file metadata; web items keep these fields NULL.
            extra_columns = ", upload_hash, upload_filename" if upload_hash else ""
            extra_params = ", %s, %s" if upload_hash else ""
            params = (source_id, url, published_at, values["title"], values["summary"], *classifications)
            if upload_hash:
                params += (upload_hash, filename)
            if admin_only:
                if not shared_source:
                    raise ValueError("Only admin imports can be restricted.")
                extra_columns += ", admin_only"
                extra_params += ", %s"
                params += (True,)
            row = self.connection.execute(
                f"""INSERT INTO itel_items (
                    source_id, source_url, published_at, added_at, title, tldr,
                    exploitation_type, platform, technology, affected_population,
                    offender_tactic, geography, intel_type, zap_relevance{extra_columns}
                ) VALUES (%s, %s, %s, now(), %s, %s, %s, %s, %s, %s, %s, %s, %s, %s{extra_params})
                RETURNING item_id""",
                params,
            ).fetchone()
            item_id = str(row[0])
            self.save_locations(item_id, values["geography"])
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
