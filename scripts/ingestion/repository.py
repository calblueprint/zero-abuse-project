"""Small PostgreSQL adapter for ingestion; no database work occurs on import."""

import json
import os
from datetime import datetime
from typing import Protocol
from urllib.parse import urlsplit

from pgvector import Vector

from scripts.intelligence.embeddings import (
    ItemEmbeddings,
    SimilarItem,
    SimilaritySettings,
    rank_candidates,
)
from scripts.intelligence.embeddings import location_label
from scripts.intelligence.matcher import CandidateItem
from scripts.intelligence.merger import StoredItem
from scripts.intelligence.models import ExtractionResult, IntelligenceItem
from scripts.models import Article

from .dedup import ArticleIdentity, DedupResult, article_identity
from .models import Source

_CLASSIFICATION_FIELDS = (
    "exploitation_type",
    "platform",
    "technology",
    "affected_population",
    "offender_tactic",
    "geography",
    "intel_type",
    "zap_program_relevance",
)


class Repository(Protocol):
    def get_source(self, source_id: str) -> Source: ...
    def find_existing_article(self, article: Article) -> DedupResult: ...
    def record_article(
        self,
        source_id: str,
        article: Article,
        *,
        item_id: str | None,
        match_status: str,
        copy_from: str | None = None,
    ) -> str | None: ...
    def find_similar_items(
        self, query: ItemEmbeddings, settings: SimilaritySettings
    ) -> list[SimilarItem]: ...
    def get_candidate_items(self, item_ids: list[str]) -> list[CandidateItem]: ...
    def save_intelligence(
        self,
        source_id: str,
        result: ExtractionResult,
        *,
        embeddings: ItemEmbeddings | None = None,
        candidates: list[SimilarItem] | None = None,
        reasoning: str | None = None,
    ) -> str | None: ...
    def get_item(self, item_id: str) -> StoredItem: ...
    def update_item(
        self,
        item_id: str,
        source_id: str,
        result: ExtractionResult,
        merged: IntelligenceItem,
        *,
        match_status: str,
        embeddings: ItemEmbeddings | None = None,
        candidates: list[SimilarItem] | None = None,
        reasoning: str | None = None,
    ) -> str | None: ...
    def record_pending(
        self,
        source_id: str,
        result: ExtractionResult,
        *,
        candidates: list[SimilarItem],
        reasoning: str,
        suggested_item_id: str | None = None,
    ) -> str | None: ...
    def update_last_crawled_at(self, source_id: str, at: datetime) -> None: ...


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
            "SELECT source_id, base_url, is_active FROM sources WHERE source_id = %s",
            (source_id,),
        ).fetchone()
        if row is None:
            raise ValueError("Source does not exist.")
        return Source(str(row[0]), row[1], row[2])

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

    def _article_version_exists(self, identity: ArticleIdentity) -> bool:
        return (
            self.connection.execute(
                "SELECT 1 FROM item_articles WHERE url_key = %s AND content_hash = %s LIMIT 1",
                (identity.url_key, identity.content_hash),
            ).fetchone()
            is not None
        )

    def _lock(self, identity: ArticleIdentity) -> bool:
        """Serialize writers of one URL, then report whether this version is new.

        Must run inside a transaction. Other database writers must use the same
        lock for this guarantee; the unique (url_key, content_hash) index is the
        final safeguard.
        """
        self.connection.execute(
            "SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))",
            (identity.url_key,),
        )
        return not self._article_version_exists(identity)

    def _insert_article(
        self,
        identity: ArticleIdentity,
        source_id: str,
        article: Article,
        *,
        item_id: str | None,
        match_status: str,
        extraction: dict | None = None,
        candidates: list[SimilarItem] | None = None,
        reasoning: str | None = None,
        suggested_item_id: str | None = None,
        copy_from: str | None = None,
    ) -> str:
        """Insert an article version, then supersede older pending versions of its URL.

        Older pending rows for the same URL take this version's item (or stay
        unattached if this version is pending too), so the review queue only
        holds the newest version of each URL.
        """
        row = self.connection.execute(
            """INSERT INTO item_articles (
                item_id, source_id, url, url_key, content_hash, title, author,
                published_at, article_text, extraction, match_status,
                match_reasoning, match_candidates
            )
            SELECT %s, %s, %s, %s, %s, %s, %s, %s, %s,
                COALESCE(%s::jsonb, copied.extraction), %s,
                COALESCE(%s, copied.match_reasoning),
                COALESCE(%s::jsonb, copied.match_candidates)
            FROM (SELECT 1) AS one
            LEFT JOIN item_articles copied ON copied.article_id = %s
            RETURNING article_id""",
            (
                item_id,
                source_id,
                identity.url,
                identity.url_key,
                identity.content_hash,
                article.title,
                article.author,
                article.published_at,
                article.article_text,
                (
                    None
                    if extraction is None
                    else json.dumps(extraction, ensure_ascii=False)
                ),
                match_status,
                reasoning,
                (
                    None
                    if candidates is None
                    else json.dumps(
                        [
                            {
                                **candidate.to_dict(),
                                "suggested": candidate.item_id == suggested_item_id,
                            }
                            for candidate in candidates
                        ]
                    )
                ),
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
        self,
        source_id: str,
        article: Article,
        *,
        item_id: str | None,
        match_status: str,
        copy_from: str | None = None,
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
                identity,
                source_id,
                article,
                item_id=item_id,
                match_status=match_status,
                copy_from=copy_from,
            )

    def save_intelligence(
        self,
        source_id: str,
        result: ExtractionResult,
        *,
        embeddings: ItemEmbeddings | None = None,
        candidates: list[SimilarItem] | None = None,
        reasoning: str | None = None,
    ) -> str | None:
        """Create a new item with its embeddings and record its first article version.

        ``candidates`` are the similar items considered before creating it, and
        ``reasoning`` is the match classifier's explanation.
        """
        identity = article_identity(result.article)
        intelligence = result.intelligence.model_dump(mode="json")
        with self.connection.transaction():
            if not self._lock(identity):
                return None
            row = self.connection.execute(
                """INSERT INTO itel_items (
                    source_id, source_url, published_at, added_at, title, tldr,
                    exploitation_type, platform, technology, affected_population,
                    offender_tactic, geography, intel_type, zap_relevance,
                    description, identifying_facts
                ) VALUES (
                    %s, %s, %s, now(), %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
                    %s, %s::jsonb
                )
                RETURNING item_id""",
                (
                    source_id,
                    identity.url,
                    result.article.published_at,
                    intelligence["title"],
                    intelligence["summary"],
                    *_classifications(intelligence),
                    *_details(intelligence),
                ),
            ).fetchone()
            item_id = str(row[0])
            self.save_locations(item_id, intelligence["geography"])
            if embeddings is not None:
                self._save_embeddings(item_id, embeddings)
            self._insert_article(
                identity,
                source_id,
                result.article,
                item_id=item_id,
                match_status="new_item",
                extraction=intelligence,
                candidates=candidates,
                reasoning=reasoning,
            )
        return item_id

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
            "SELECT max(published_at) FROM item_articles WHERE item_id = %s",
            (item_id,),
        ).fetchone()
        stored = dict(zip(_CLASSIFICATION_FIELDS, map(_json_list, columns)))
        geography = stored.pop("geography")
        return StoredItem(
            item_id=str(row[0]),
            title=title or "",
            summary=tldr or "",
            description=description,
            identifying_facts=facts,
            labels=stored,
            geography=[entry for entry in geography if isinstance(entry, dict)],
            published_at=published_at.date().isoformat() if published_at else None,
            latest_published_at=latest.date().isoformat() if latest else None,
        )

    def update_item(
        self,
        item_id: str,
        source_id: str,
        result: ExtractionResult,
        merged: IntelligenceItem,
        *,
        match_status: str,
        embeddings: ItemEmbeddings | None = None,
        candidates: list[SimilarItem] | None = None,
        reasoning: str | None = None,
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
                    description = %s, identifying_facts = %s::jsonb, edited_at = now()
                WHERE item_id = %s RETURNING item_id""",
                (
                    state["title"],
                    state["summary"],
                    *_classifications(state),
                    *_details(state),
                    item_id,
                ),
            ).fetchone()
            if row is None:
                raise ValueError("Item no longer exists.")
            self.connection.execute(
                "DELETE FROM item_locations WHERE item_id = %s", (item_id,)
            )
            self.save_locations(item_id, state["geography"])
            if embeddings is not None:
                self._save_embeddings(item_id, embeddings)
            return self._insert_article(
                identity,
                source_id,
                result.article,
                item_id=item_id,
                match_status=match_status,
                extraction=result.intelligence.model_dump(mode="json"),
                candidates=candidates,
                reasoning=reasoning,
            )

    def record_pending(
        self,
        source_id: str,
        result: ExtractionResult,
        *,
        candidates: list[SimilarItem],
        reasoning: str,
        suggested_item_id: str | None = None,
    ) -> str | None:
        """Store an article the classifier was uncertain about, without an item.

        ``suggested_item_id`` marks the classifier's most likely candidate.
        """
        identity = article_identity(result.article)
        with self.connection.transaction():
            if not self._lock(identity):
                return None
            return self._insert_article(
                identity,
                source_id,
                result.article,
                item_id=None,
                match_status="pending_review",
                extraction=result.intelligence.model_dump(mode="json"),
                candidates=candidates,
                reasoning=reasoning,
                suggested_item_id=suggested_item_id,
            )

    def find_similar_items(
        self, query: ItemEmbeddings, settings: SimilaritySettings
    ) -> list[SimilarItem]:
        """Search each embedding kind against the same kind, then rank items.

        Uses cosine distance (<=>), which the HNSW vector_cosine_ops index serves.
        """
        matches: list[tuple[str, str, float]] = []
        for kind, vector in query.vectors.items():
            rows = self.connection.execute(
                """SELECT item_id, 1 - distance FROM (
                    SELECT item_id, embedding <=> %s AS distance
                    FROM item_embeddings
                    WHERE kind = %s
                    ORDER BY distance
                    LIMIT %s
                ) AS nearest""",
                (Vector(vector), kind, settings.top_k_per_kind),
            ).fetchall()
            matches.extend(
                (kind, str(item_id), float(score)) for item_id, score in rows
            )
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
                str(item_id),
                title,
                tldr,
                description,
                identifying_facts,
                published_at.date().isoformat() if published_at else None,
                _location_labels(geography),
            )
            for item_id, title, tldr, description, identifying_facts, published_at, geography in rows
        }
        return [by_id[item_id] for item_id in item_ids if item_id in by_id]

    def _save_embeddings(self, item_id: str, embeddings: ItemEmbeddings) -> None:
        """Replace an item's embeddings."""
        self.connection.execute(
            "DELETE FROM item_embeddings WHERE item_id = %s", (item_id,)
        )
        for kind, vector in embeddings.vectors.items():
            self.connection.execute(
                """INSERT INTO item_embeddings (item_id, kind, content, embedding)
                VALUES (%s, %s, %s, %s)""",
                (
                    item_id,
                    kind,
                    embeddings.texts[kind],
                    Vector(vector),
                ),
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

    def update_last_crawled_at(self, source_id: str, at: datetime) -> None:
        with self.connection.transaction():
            row = self.connection.execute(
                "UPDATE sources SET last_crawled_at = %s WHERE source_id = %s RETURNING source_id",
                (at, source_id),
            ).fetchone()
            if row is None:
                raise ValueError("Source no longer exists.")


def _classifications(intelligence: dict) -> list[str]:
    # Preserve list values in the existing varchar columns, without a schema migration.
    return [
        json.dumps(intelligence[key], ensure_ascii=False)
        for key in _CLASSIFICATION_FIELDS
    ]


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
    entries = _json_list(geography)
    labels = (
        location_label(entry["raw_extracted"])
        for entry in entries
        if isinstance(entry, dict) and isinstance(entry.get("raw_extracted"), dict)
    )
    return [label for label in labels if label]


def _str(value) -> str | None:
    return None if value is None else str(value)
