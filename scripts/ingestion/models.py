"""Outcomes returned by the callable ingestion pipeline."""

from dataclasses import asdict, dataclass, field
from typing import Literal


@dataclass(frozen=True)
class Source:
    source_id: str
    base_url: str | None
    is_active: bool | None = True
    collection_method: str = "crawl"
    collection_url: str | None = None
    collection_config: dict = field(default_factory=dict)
    content_policy: str = "full_text"


@dataclass(frozen=True)
class ProcessedPage:
    content_hash: str
    assessment_key: str
    relevance: Literal["relevant", "irrelevant"]
    relevance_reason: str


# What was done with a relevant page once it was matched against existing items.
PageAction = Literal[
    "created_item",  # no matching item -> new intel item
    "matched_item",  # attached to an existing item, which was merged
    "pending_review",  # classifier uncertain -> stored without an item for review
    "updated_item",  # same url, changed content -> merged into its intel item
    "linked_source",  # same content at a new url -> attached as another source
    "unchanged",  # same url and content -> no action needed
]


@dataclass(frozen=True)
class PageOutcome:
    url: str
    status: Literal["saved", "skipped", "irrelevant", "failed"]
    stage: str
    message: str | None = None
    item_id: str | None = None
    action: PageAction | None = None
    match_decision: str | None = None


@dataclass
class IngestionSummary:
    source_id: str
    pages: list[PageOutcome] = field(default_factory=list)
    visited_urls: list[str] = field(default_factory=list)
    last_crawled_at_updated: bool = False
    run_errors: list[str] = field(default_factory=list)
    diagnostics: list[dict] = field(default_factory=list)

    @property
    def saved(self) -> int:
        return sum(page.status == "saved" for page in self.pages)

    @property
    def skipped(self) -> int:
        return sum(page.status == "skipped" for page in self.pages)

    @property
    def failed(self) -> int:
        return sum(page.status == "failed" for page in self.pages)

    @property
    def irrelevant(self) -> int:
        return sum(page.status == "irrelevant" for page in self.pages)

    @property
    def pending_review(self) -> int:
        return sum(page.action == "pending_review" for page in self.pages)

    def to_dict(self) -> dict:
        return {
            "saved": self.saved,
            "skipped": self.skipped,
            "failed": self.failed,
            "irrelevant": self.irrelevant,
            "pending_review": self.pending_review,
            **asdict(self),
        }
