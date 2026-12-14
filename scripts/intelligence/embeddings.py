import math
from dataclasses import dataclass, field
from typing import Literal

from openai import APIError, OpenAI

from scripts.intelligence.extractor import provider_failure_message
from scripts.intelligence.models import IntelligenceItem

DEFAULT_EMBEDDING_MODEL = "openai/text-embedding-3-small"
EMBEDDING_DIMENSIONS = 1536

EmbeddingKind = Literal["title", "summary", "facts"]
EMBEDDING_KINDS: tuple[EmbeddingKind, ...] = ("title", "summary", "facts")


class EmbeddingError(RuntimeError):
    """An expected embedding provider or response failure."""


def facts_statement(intelligence: IntelligenceItem) -> str:
    """Compact, embeddable statement of the identifying facts and locations."""
    data = intelligence.model_dump(mode="json")
    facts = data["identifying_facts"]
    parts = []
    if facts["people"]:
        parts.append(
            "People: "
            + "; ".join(
                person["name"]
                + (
                    f" (also {', '.join(person['aliases'])})"
                    if person["aliases"]
                    else ""
                )
                + f", {person['role']}"
                for person in facts["people"]
            )
            + "."
        )
    if facts["organizations"]:
        parts.append(
            "Organizations: "
            + "; ".join(
                f"{org['name']}, {org['role']}" for org in facts["organizations"]
            )
            + "."
        )
    if facts["key_dates"]:
        parts.append(
            "Dates: "
            + "; ".join(
                f"{date['date']} {date['development']}" for date in facts["key_dates"]
            )
            + "."
        )
    if facts["identifiers"]:
        parts.append(
            "Identifiers: "
            + "; ".join(
                f"{identifier['type']} {identifier['value']}"
                + (
                    f", {identifier['jurisdiction']}"
                    if identifier["jurisdiction"]
                    else ""
                )
                for identifier in facts["identifiers"]
            )
            + "."
        )
    locations = [location_label(entry["raw_extracted"]) for entry in data["geography"]]
    if any(locations):
        parts.append(
            "Locations: " + "; ".join(label for label in locations if label) + "."
        )
    return " ".join(parts)


def location_label(raw: dict) -> str:
    fields = ("city", "county", "state", "region", "country_code")
    return ", ".join(raw[name] for name in fields if raw.get(name))


def embedding_texts(intelligence: IntelligenceItem) -> dict[EmbeddingKind, str]:
    """Texts to embed per kind; kinds with no content (e.g. no facts) are omitted."""
    texts: dict[EmbeddingKind, str] = {
        "title": intelligence.title.strip(),
        "summary": intelligence.summary.strip(),
        "facts": facts_statement(intelligence),
    }
    return {kind: text for kind, text in texts.items() if text}


@dataclass(frozen=True)
class ItemEmbeddings:
    texts: dict[EmbeddingKind, str]
    vectors: dict[EmbeddingKind, list[float]]


class Embedder:
    """Embed text through an OpenAI-compatible embeddings endpoint."""

    def __init__(
        self,
        client: OpenAI,
        model: str = DEFAULT_EMBEDDING_MODEL,
        dimensions: int = EMBEDDING_DIMENSIONS,
    ):
        self.client = client
        self.model = model
        self.dimensions = dimensions

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        try:
            response = self.client.embeddings.create(
                model=self.model,
                input=texts,
                dimensions=self.dimensions,
            )
        except APIError as exc:
            raise EmbeddingError(provider_failure_message(exc)) from exc
        data = list(response.data or [])
        # Some OpenAI-compatible endpoints omit the index and answer in input order.
        if all(entry.index is not None for entry in data):
            data.sort(key=lambda entry: entry.index)
        if len(data) != len(texts):
            raise EmbeddingError(
                f"Embedding provider returned {len(data)} vectors for {len(texts)} texts."
            )
        vectors = [list(entry.embedding) for entry in data]
        for vector in vectors:
            if len(vector) != self.dimensions or not all(map(math.isfinite, vector)):
                raise EmbeddingError(
                    f"Embedding provider returned an invalid vector (expected "
                    f"{self.dimensions} finite values, got {len(vector)})."
                )
        return vectors

    def embed_intelligence(self, intelligence: IntelligenceItem) -> ItemEmbeddings:
        """Embed every kind for one item in a single provider request."""
        texts = embedding_texts(intelligence)
        vectors = self.embed_texts(list(texts.values()))
        return ItemEmbeddings(texts, dict(zip(texts, vectors)))


@dataclass(frozen=True)
class SimilaritySettings:
    """Retrieval limits. Retrieval favors recall;  LLM decides matches.

    top_k_per_kind   nearest neighbours fetched for each embedding kind.
    min_similarity   cosine similarity an item's best kind must reach.
    max_candidates   most items passed on to match classification.
    """

    top_k_per_kind: int = 10
    min_similarity: float = 0.45
    max_candidates: int = 5

    def __post_init__(self):
        if self.top_k_per_kind < 1 or self.max_candidates < 1:
            raise ValueError("top_k_per_kind and max_candidates must be at least 1.")
        if not -1 <= self.min_similarity <= 1:
            raise ValueError("min_similarity must be between -1 and 1.")


@dataclass(frozen=True)
class SimilarItem:
    item_id: str
    similarity: float  # Best score across kinds; used for the threshold and ranking.
    scores: dict[str, float] = field(default_factory=dict)

    def to_dict(self) -> dict:
        return {
            "item_id": self.item_id,
            "similarity": round(self.similarity, 4),
            "scores": {kind: round(score, 4) for kind, score in self.scores.items()},
        }


def rank_candidates(
    matches: list[tuple[str, str, float]],
    settings: SimilaritySettings,
) -> list[SimilarItem]:
    """Combine (kind, item_id, similarity) rows into ranked candidate items.

    An item qualifies when any one kind clears the threshold: a shared case
    number in the facts embedding should surface an item even if its headline
    is worded differently. Ties are ordered by the number of matching kinds.
    """
    scores: dict[str, dict[str, float]] = {}
    for kind, item_id, similarity in matches:
        by_kind = scores.setdefault(item_id, {})
        by_kind[kind] = max(similarity, by_kind.get(kind, -1.0))
    ranked = [
        SimilarItem(item_id, max(by_kind.values()), by_kind)
        for item_id, by_kind in scores.items()
        if max(by_kind.values()) >= settings.min_similarity
    ]
    ranked.sort(key=lambda item: (item.similarity, len(item.scores)), reverse=True)
    return ranked[: settings.max_candidates]
