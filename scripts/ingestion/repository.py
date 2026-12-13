"""Small PostgreSQL adapter for ingestion; no database work occurs on import."""

import json
import os
from collections.abc import Callable
from datetime import datetime
from typing import Protocol
from uuid import UUID
from urllib.parse import urlsplit

from pgvector import Vector

from scripts.intelligence.embeddings import (
    ItemEmbeddings, SimilarItem, SimilaritySettings, location_label, rank_candidates,
)
from scripts.intelligence.matcher import CandidateItem
from scripts.intelligence.merger import StoredItem
from scripts.intelligence.models import ExtractionResult, IntelligenceItem
from scripts.models import Article
from scripts.scraper.crawler import normalize_url

from .dedup import ArticleIdentity, DedupResult, article_identity
from .models import ProcessedPage, Source

_CLASSIFICATION_FIELDS = (
    "exploitation_type", "platform", "technology", "affected_population",
    "offender_tactic", "geography", "intel_type", "zap_program_relevance",
)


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
    def find_existing_article(self, article: Article) -> DedupResult: ...
    def record_article(
        self, source_id: str, article: Article, *, item_id: str | None,
        match_status: str, copy_from: str | None = None,
    ) -> str | None: ...
    def find_similar_items(
        self, query: ItemEmbeddings, settings: SimilaritySettings,
    ) -> list[SimilarItem]: ...
    def get_candidate_items(self, item_ids: list[str]) -> list[CandidateItem]: ...
    def save_intelligence(
        self, source_id: str, result: ExtractionResult, *,
        embeddings: ItemEmbeddings | None = None,
        candidates: list[SimilarItem] | None = None, reasoning: str | None = None,
        suggested_item_id: str | None = None,
    ) -> str | None: ...
    def get_item(self, item_id: str) -> StoredItem: ...
    def update_item(
        self, item_id: str, source_id: str, result: ExtractionResult,
        merged: IntelligenceItem, *, match_status: str,
        embeddings: ItemEmbeddings | None = None,
        candidates: list[SimilarItem] | None = None, reasoning: str | None = None,
    ) -> str | None: ...
    def record_pending(
        self, source_id: str, result: ExtractionResult, *,
        candidates: list[SimilarItem], reasoning: str,
        suggested_item_id: str | None = None,
    ) -> str | None: ...
    def record_crawl_outcome(self, source_id: str, at: datetime, succeeded: bool) -> bool: ...


class PostgresRepository:
    """Own a dedicated autocommit connection; each write gets its own transaction."""

    def __init__(self, connection):
        import psycopg
        from pgvector.psycopg import register_vector
        from psycopg.pq import TransactionStatus

        if not connection.autocommit or connection.info.transaction_status != TransactionStatus.IDLE:
            raise ValueError("PostgresRepository requires an idle connection with autocommit=True.")
        if isinstance(connection, psycopg.Connection):
            register_vector(connection)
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
            """SELECT source_id, base_url, is_active, collection_method,
                      collection_url, collection_config, content_policy
               FROM sources WHERE source_id = %s""",
            (source_id,),
        ).fetchone()
        if row is None:
            raise ValueError("Source does not exist.")
        return Source(str(row[0]), *row[1:])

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

    def save_intelligence(
        self, source_id: str, result: ExtractionResult, *,
        embeddings: ItemEmbeddings | None = None,
        candidates: list[SimilarItem] | None = None, reasoning: str | None = None,
        suggested_item_id: str | None = None,
    ) -> str | None:
        """Create a new item with its embeddings and record its first article.

        ``candidates`` are the similar items considered before creating it, and
        ``reasoning`` is the match classifier's explanation. ``suggested_item_id``
        marks the candidate an uncertain match pointed to, for later review.
        """
        if result.relevance != "relevant" or result.intelligence is None:
            raise ValueError("Only relevant, validated intelligence can be saved.")
        if result.article.url is None:
            raise ValueError("Web ingestion requires a source URL.")
        identity = article_identity(result.article)

        def attach(item_id: str) -> None:
            if embeddings is not None:
                self._save_embeddings(item_id, embeddings)
            self._insert_article(
                identity, source_id, result.article, item_id=item_id,
                match_status="new_item", candidates=candidates, reasoning=reasoning,
                extraction=result.intelligence.model_dump(mode="json"),
                suggested_item_id=suggested_item_id,
            )

        return self._save_item(
            source_id, result.intelligence, source_url=str(result.article.url),
            published_at=result.article.published_at, after_insert=attach,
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
        after_insert: Callable[[str], None] | None = None,
        shared_source: tuple[str, str, str] | None = None,
    ) -> str | None:
        """One field mapping, duplicate check, transaction, and INSERT for both inputs.

        ``after_insert`` runs in the item's transaction, so what it writes for
        the new item is saved or rolled back with it.
        """
        url = normalize_url(source_url) if source_url else None
        values = intelligence.model_dump(mode="json")
        classifications = _classifications(values)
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
            params = (
                source_id, url, published_at, values["title"], values["summary"],
                *classifications, *_details(values),
            )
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
                    offender_tactic, geography, intel_type, zap_relevance,
                    description, identifying_facts{extra_columns}
                ) VALUES (
                    %s, %s, %s, now(), %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
                    %s, %s::jsonb{extra_params}
                )
                RETURNING item_id""",
                params,
            ).fetchone()
            item_id = str(row[0])
            self.save_locations(item_id, values["geography"])
            if after_insert is not None:
                after_insert(item_id)
            return item_id

    def find_existing_article(self, article: Article) -> DedupResult:
        """Classify an article against stored URL keys and content hashes."""
        identity = article_identity(article)
        row = self.connection.execute(
            """SELECT article_id, item_id FROM item_articles
               WHERE url_key = %s AND content_hash = %s LIMIT 1""",
            (identity.url_key, identity.content_hash),
        ).fetchone()
        if row is not None:
            return DedupResult("unchanged", _str(row[1]), str(row[0]))
        row = self.connection.execute(
            """SELECT article_id, item_id FROM item_articles WHERE url_key = %s
               ORDER BY created_at DESC LIMIT 1""",
            (identity.url_key,),
        ).fetchone()
        # A changed article still pending review has no item to version, so it
        # is processed again as a new article.
        if row is not None and row[1] is not None:
            return DedupResult("source_updated", str(row[1]), str(row[0]))
        row = self.connection.execute(
            """SELECT article_id, item_id FROM item_articles WHERE content_hash = %s
               ORDER BY created_at LIMIT 1""",
            (identity.content_hash,),
        ).fetchone()
        if row is not None:
            return DedupResult("duplicate_content", _str(row[1]), str(row[0]))
        return DedupResult("new")

    def _lock(self, identity: ArticleIdentity) -> bool:
        """Serialize writers of one URL, then report whether this version is new.

        Must run inside a transaction. The unique (url_key, content_hash) index
        is the final safeguard against writers that do not take this lock.
        """
        self.connection.execute(
            "SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", (identity.url_key,),
        )
        return self.connection.execute(
            "SELECT 1 FROM item_articles WHERE url_key = %s AND content_hash = %s LIMIT 1",
            (identity.url_key, identity.content_hash),
        ).fetchone() is None

    def _insert_article(
        self, identity: ArticleIdentity, source_id: str, article: Article, *,
        item_id: str | None, match_status: str, extraction: dict | None = None,
        candidates: list[SimilarItem] | None = None, reasoning: str | None = None,
        suggested_item_id: str | None = None, copy_from: str | None = None,
    ) -> str:
        """Insert an article version, then supersede older pending versions of its URL.

        The article's text is not kept: only its hash, for recognising the same
        content again. Older pending rows for the same URL take this version's
        item, so the review queue only holds the newest version of each URL.
        """
        row = self.connection.execute(
            """INSERT INTO item_articles (
                item_id, source_id, url, url_key, content_hash, title, author,
                published_at, article_text, extraction, match_status,
                match_reasoning, match_candidates
            )
            SELECT %s, %s, %s, %s, %s, %s, %s, %s, '',
                COALESCE(%s::jsonb, copied.extraction), %s,
                COALESCE(%s, copied.match_reasoning),
                COALESCE(%s::jsonb, copied.match_candidates)
            FROM (SELECT 1) AS one
            LEFT JOIN item_articles copied ON copied.article_id = %s
            RETURNING article_id""",
            (
                item_id, source_id, identity.url, identity.url_key, identity.content_hash,
                article.title, article.author, article.published_at,
                None if extraction is None else json.dumps(extraction, ensure_ascii=False),
                match_status, reasoning,
                None if candidates is None else json.dumps([
                    {**candidate.to_dict(), "suggested": candidate.item_id == suggested_item_id}
                    for candidate in candidates
                ]),
                copy_from,
            ),
        ).fetchone()
        article_id = str(row[0])
        if item_id is not None:
            # Keep the item's list of source URLs in step with its articles.
            self.connection.execute(
                """UPDATE itel_items SET source_urls = array_append(source_urls, %s)
                   WHERE item_id = %s AND NOT (%s = ANY(source_urls))""",
                (identity.url, item_id, identity.url),
            )
        self.connection.execute(
            """UPDATE item_articles SET match_status = 'superseded', item_id = %s
               WHERE url_key = %s AND match_status = 'pending_review' AND article_id <> %s""",
            (item_id, identity.url_key, article_id),
        )
        return article_id

    def record_article(
        self, source_id: str, article: Article, *, item_id: str | None,
        match_status: str, copy_from: str | None = None,
    ) -> str | None:
        """Store an article version without running extraction (a source link).

        ``copy_from`` copies the extraction and match details of an article with
        the same content. Returns None if another worker stored it first.
        """
        identity = article_identity(article)
        with self.connection.transaction():
            if not self._lock(identity):
                return None
            return self._insert_article(
                identity, source_id, article, item_id=item_id,
                match_status=match_status, copy_from=copy_from,
            )

    def get_item(self, item_id: str) -> StoredItem:
        """Load an item's current state for merging."""
        row = self.connection.execute(
            """SELECT item_id, title, tldr, description, identifying_facts, published_at,
                exploitation_type, platform, technology, affected_population,
                offender_tactic, geography, intel_type, zap_relevance
               FROM itel_items WHERE item_id = %s""",
            (item_id,),
        ).fetchone()
        if row is None:
            raise ValueError("Item no longer exists.")
        _, title, tldr, description, facts, published_at, *columns = row
        (latest,) = self.connection.execute(
            "SELECT max(published_at) FROM item_articles WHERE item_id = %s", (item_id,),
        ).fetchone()
        stored = dict(zip(_CLASSIFICATION_FIELDS, map(_json_list, columns)))
        geography = stored.pop("geography")
        return StoredItem(
            item_id=str(row[0]), title=title or "", summary=tldr or "",
            description=description, identifying_facts=facts, labels=stored,
            geography=[entry for entry in geography if isinstance(entry, dict)],
            published_at=published_at.date().isoformat() if published_at else None,
            latest_published_at=latest.date().isoformat() if latest else None,
        )

    def update_item(
        self, item_id: str, source_id: str, result: ExtractionResult,
        merged: IntelligenceItem, *, match_status: str,
        embeddings: ItemEmbeddings | None = None,
        candidates: list[SimilarItem] | None = None, reasoning: str | None = None,
    ) -> str | None:
        """Attach an article version to an item and store the item's merged state.

        ``match_status`` is "matched" (a new article) or "source_updated" (changed
        content at an attached URL). The article row keeps its own extraction.
        Returns the new article version ID, or None if it already exists.
        """
        identity = article_identity(result.article)
        state = merged.model_dump(mode="json")
        with self.connection.transaction():
            if not self._lock(identity):
                return None
            row = self.connection.execute(
                """UPDATE itel_items SET
                    title = %s, tldr = %s, exploitation_type = %s, platform = %s,
                    technology = %s, affected_population = %s, offender_tactic = %s,
                    geography = %s, intel_type = %s, zap_relevance = %s,
                    description = %s, identifying_facts = %s::jsonb, edited_at = now(),
                    -- An item saved before articles were tracked lists its own link first.
                    source_urls = CASE
                        WHEN source_url IS NULL OR source_url = ANY(source_urls) THEN source_urls
                        ELSE array_prepend(source_url::text, source_urls) END
                   WHERE item_id = %s RETURNING item_id""",
                (state["title"], state["summary"], *_classifications(state), *_details(state), item_id),
            ).fetchone()
            if row is None:
                raise ValueError("Item no longer exists.")
            self.connection.execute("DELETE FROM item_locations WHERE item_id = %s", (item_id,))
            self.save_locations(item_id, state["geography"])
            if embeddings is not None:
                self._save_embeddings(item_id, embeddings)
            return self._insert_article(
                identity, source_id, result.article, item_id=item_id,
                match_status=match_status, candidates=candidates, reasoning=reasoning,
                extraction=result.intelligence.model_dump(mode="json"),
            )

    def record_pending(
        self, source_id: str, result: ExtractionResult, *,
        candidates: list[SimilarItem], reasoning: str,
        suggested_item_id: str | None = None,
    ) -> str | None:
        """Store an article the classifier was uncertain about, without an item.

        ``suggested_item_id`` marks the classifier's most likely candidate. The
        pipeline does not call this until the app has a way to review such
        articles; until then an uncertain article is saved as a new item.
        """
        identity = article_identity(result.article)
        with self.connection.transaction():
            if not self._lock(identity):
                return None
            return self._insert_article(
                identity, source_id, result.article, item_id=None,
                match_status="pending_review", candidates=candidates, reasoning=reasoning,
                extraction=result.intelligence.model_dump(mode="json"),
                suggested_item_id=suggested_item_id,
            )

    def find_similar_items(
        self, query: ItemEmbeddings, settings: SimilaritySettings,
    ) -> list[SimilarItem]:
        """Search each embedding kind against the same kind, then rank items.

        Uses cosine distance (<=>), which the HNSW vector_cosine_ops index serves.
        Archived items and uploaded documents are left out: a crawled article
        never merges into either.
        """
        matches: list[tuple[str, str, float]] = []
        for kind, vector in query.vectors.items():
            rows = self.connection.execute(
                """SELECT item_id, 1 - distance FROM (
                    SELECT e.item_id, e.embedding <=> %s AS distance
                    FROM item_embeddings e JOIN itel_items i USING (item_id)
                    WHERE e.kind = %s AND i.archived_at IS NULL AND i.upload_hash IS NULL
                    ORDER BY distance
                    LIMIT %s
                ) AS nearest""",
                (Vector(vector), kind, settings.top_k_per_kind),
            ).fetchall()
            matches.extend((kind, str(item_id), float(score)) for item_id, score in rows)
        return rank_candidates(matches, settings)

    def get_candidate_items(self, item_ids: list[str]) -> list[CandidateItem]:
        """Load items in the given order."""
        if not item_ids:
            return []
        rows = self.connection.execute(
            """SELECT item_id, title, tldr, description, identifying_facts,
                published_at, geography
               FROM itel_items WHERE item_id = ANY(%s::uuid[])""",
            (item_ids,),
        ).fetchall()
        by_id = {
            str(item_id): CandidateItem(
                str(item_id), title, tldr, description, facts,
                published_at.date().isoformat() if published_at else None,
                _location_labels(geography),
            )
            for item_id, title, tldr, description, facts, published_at, geography in rows
        }
        return [by_id[item_id] for item_id in item_ids if item_id in by_id]

    def _save_embeddings(self, item_id: str, embeddings: ItemEmbeddings) -> None:
        """Replace an item's embeddings."""
        self.connection.execute("DELETE FROM item_embeddings WHERE item_id = %s", (item_id,))
        for kind, vector in embeddings.vectors.items():
            self.connection.execute(
                """INSERT INTO item_embeddings (item_id, kind, content, embedding)
                   VALUES (%s, %s, %s, %s)""",
                (item_id, kind, embeddings.texts[kind], Vector(vector)),
            )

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


def _classifications(intelligence: dict) -> list[str]:
    # Preserve list values in the existing varchar columns, without a schema migration.
    return [json.dumps(intelligence[key], ensure_ascii=False) for key in _CLASSIFICATION_FIELDS]


def _details(intelligence: dict) -> tuple[str, str]:
    """Values for the description and identifying_facts (jsonb) columns."""
    return (
        intelligence["description"],
        json.dumps(intelligence["identifying_facts"], ensure_ascii=False),
    )


def _json_list(value: str | None) -> list:
    """Parse a list stored as JSON text in an itel_items varchar column."""
    try:
        parsed = json.loads(value or "[]")
    except ValueError:
        return []
    return parsed if isinstance(parsed, list) else []


def _location_labels(geography: str | None) -> list[str]:
    """Readable labels from the JSON stored in itel_items.geography."""
    labels = (
        location_label(entry["raw_extracted"])
        for entry in _json_list(geography)
        if isinstance(entry, dict) and isinstance(entry.get("raw_extracted"), dict)
    )
    return [label for label in labels if label]


def _str(value) -> str | None:
    return None if value is None else str(value)
