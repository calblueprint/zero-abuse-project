"""Validated data contracts produced by intelligence extraction."""

import re
import unicodedata
from datetime import date as date_type
from typing import Literal, Self, TypeVar

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    ValidationInfo,
    field_validator,
    model_validator,
)

from scripts.intelligence.enums import (
    AffectedPopulation,
    Development,
    ExploitationType,
    IdentifierType,
    IntelligenceType,
    OffenderTactic,
    OrganizationRole,
    Platform,
    Technology,
    USRegion,
    ZapProgramRelevance,
)
from scripts.models import Article

T = TypeVar("T")


class ExtractedLocation(BaseModel):
    """Raw extracted location by LLM."""

    model_config = ConfigDict(extra="forbid")
    # Require an explicit value or null for every field in the provider response.
    country_code: str | None = Field(
        pattern=r"^[A-Z]{2}$",
        description="Two-letter country code when supported by the article; otherwise null.",
    )
    state: str | None = Field(
        description=(
            "State or province belonging to this location, when identified in the "
            "article. Retain it alongside the city or county, using a two-letter "
            "code for US states and the stated name for foreign provinces."
        ),
    )
    city: str | None
    county: str | None
    region: str | None

    @field_validator("country_code", mode="before")
    @classmethod
    def normalize_country_code(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip().upper() or None
        return value

    @field_validator("state", "city", "county", "region", mode="before")
    @classmethod
    def strip_location_text(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip() or None
        return value

    @model_validator(mode="after")
    def reject_city_supported_only_by_county(self, info: ValidationInfo) -> Self:
        """A matching city in reference data is not evidence of a city mention."""
        article = (info.context or {}).get("article_text")
        if not self.city or not isinstance(article, str):
            return self

        # Only reject when every occurrence of the city name belongs to an
        # explicitly qualified county name. A separate city mention is allowed.
        article = " ".join(unicodedata.normalize("NFC", article).casefold().split())
        city = " ".join(unicodedata.normalize("NFC", self.city).casefold().split())
        name = rf"(?<!\w){re.escape(city)}(?!\w)"
        mentions = list(re.finditer(name, article))
        if not mentions:
            return self
        county_mentions = list(
            re.finditer(rf"{name}\s+county\b|\bcounty\s+of\s+{name}", article)
        )
        if all(
            any(
                county.start() <= mention.start() and mention.end() <= county.end()
                for county in county_mentions
            )
            for mention in mentions
        ):
            raise ValueError(
                f"The article names {self.city!r} only as a county, not a city. "
                "Set city to null and preserve the county and state."
            )
        return self


class StandardizedUSLocation(BaseModel):
    """Reference-matched fields, not verification of the underlying news.

    A city's inferred county is its primary county only. Status describes the
    supplied location: resolved = all supplied scopes matched; partial = some
    could not be matched; ambiguous = multiple candidates remain; unmatched =
    outside US coverage or no usable US location; conflict = supplied scopes
    disagree. Uncertain fields are omitted, and the original mention stays in
    raw_extracted. country_code is US only when US context is established.
    """

    model_config = ConfigDict(extra="forbid")
    country_code: Literal["US"] | None = None
    state_code: str | None = Field(default=None, pattern=r"^[A-Z]{2}$")
    regions: list[USRegion] = Field(default_factory=list)
    county: str | None = None
    county_fips: str | None = Field(
        default=None,
        pattern=r"^\d{5}$",
        description="5-digit combined state and county FIPS",
    )
    city: str | None = None
    status: Literal["resolved", "partial", "ambiguous", "unmatched", "conflict"]


class ExtractedGeography(BaseModel):
    model_config = ConfigDict(extra="forbid")
    raw_extracted: ExtractedLocation


class Geography(ExtractedGeography):
    standardized: StandardizedUSLocation | None = None


def _remove_duplicates(values: list[T]) -> list[T]:
    unique: list[T] = []
    for value in values:
        if value not in unique:
            unique.append(value)
    return unique


_UNITS = {
    word: value
    for value, word in enumerate(
        "zero one two three four five six seven eight nine ten eleven twelve "
        "thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
    )
}
_TENS = {
    word: 10 * value
    for value, word in enumerate(
        "twenty thirty forty fifty sixty seventy eighty ninety".split(), start=2
    )
}
_SCALES = {"thousand": 1_000, "million": 1_000_000, "billion": 1_000_000_000}


def numbers_in(text: str) -> set[str]:
    """Numbers written with digits or words, normalized for comparison.

    Word runs are summed, so "twenty-eight" is 28 and does not supply 8.
    Thousands separators are removed and decimals kept ("14,205.96"). Zero and
    one are ignored; they appear in ordinary phrasing ("one of").
    """
    found: set[str] = set()
    total = current = 0
    previous = None  # Kind of the last number word in the current run.

    def end_run() -> None:
        nonlocal total, current, previous
        if previous is not None:
            found.add(str(total + current))
        total = current = 0
        previous = None

    # Punctuation is a token so that "five, one" stays two numbers.
    for token in re.findall(r"\d[\d,]*(?:\.\d+)?|[a-z]+|[^\w\s-]", text.casefold()):
        if token[0].isdigit():
            end_run()
            value = token.replace(",", "")
            found.add(
                str(int(value)) if "." not in value else value.rstrip("0").rstrip(".")
            )
        elif token in _UNITS or token in _TENS:
            kind = "unit" if token in _UNITS else "ten"
            # A unit only continues after a ten or a scale ("twenty-eight",
            # "hundred and five"); "two three-year terms" is two numbers.
            if previous is not None and (previous == kind or previous == "unit"):
                end_run()
            current += _UNITS.get(token, 0) + _TENS.get(token, 0)
            previous = kind
        elif token in ("dozen", "hundred"):
            current = (current or 1) * (12 if token == "dozen" else 100)
            previous = "scale"
        elif token in _SCALES:
            total += (current or 1) * _SCALES[token]
            current = 0
            previous = "scale"
        elif not (previous == "scale" and token == "and"):
            end_run()
    end_run()
    return found - {"0", "1"}


def unsupported_numbers(text: str, source: str) -> list[str]:
    """Numbers in ``text`` that ``source`` never states, smallest first."""
    return sorted(numbers_in(text) - numbers_in(source), key=float)


def _check_numbers(fields: tuple[str, ...], context: dict | None) -> None:
    source = (context or {}).get("source_text")
    if not isinstance(source, str):
        return
    unsupported = unsupported_numbers(" ".join(fields), source)
    if unsupported:
        raise ValueError(
            "The title, summary, or description contains numbers the source does "
            f"not state: {', '.join(unsupported)}. Remove them or use only figures "
            "the source states; do not estimate or convert figures."
        )


def _strip_text(value: object) -> object:
    return value.strip() if isinstance(value, str) else value


class Person(BaseModel):
    model_config = ConfigDict(extra="forbid", use_enum_values=True)
    name: str = Field(min_length=1, description="Full name as written in the article.")
    aliases: list[str] = Field(
        description="Other names, nicknames, or online usernames the article gives for this person.",
    )
    role: str = Field(
        min_length=1,
        max_length=40,
        description=(
            "Role in one to four words, e.g. defendant, suspect, judge, researcher, "
            "bill sponsor. Put charges, sentences, and other details in the item's "
            "description."
        ),
    )

    _strip = field_validator("name", "role", mode="before")(_strip_text)

    @field_validator("aliases")
    @classmethod
    def clean_aliases(cls, values: list[str]) -> list[str]:
        return _remove_duplicates([alias.strip() for alias in values if alias.strip()])


class Organization(BaseModel):
    model_config = ConfigDict(extra="forbid", use_enum_values=True)
    name: str = Field(
        min_length=1, description="Organization name as written in the article."
    )
    role: OrganizationRole

    _strip = field_validator("name", mode="before")(_strip_text)


class KeyDate(BaseModel):
    model_config = ConfigDict(extra="forbid", use_enum_values=True)
    date: str = Field(
        pattern=r"^\d{4}(-\d{2}(-\d{2})?)?$",
        description="YYYY, YYYY-MM, or YYYY-MM-DD; only as precise as the article supports.",
    )
    development: Development

    @field_validator("date")
    @classmethod
    def require_real_date(cls, value: str) -> str:
        # Partial dates are padded only to check the month and day ranges.
        padded = value + "-01" * (2 - value.count("-"))
        try:
            date_type.fromisoformat(padded)
        except ValueError as exc:
            raise ValueError(f"{value!r} is not a real calendar date.") from exc
        return value


class Identifier(BaseModel):
    model_config = ConfigDict(extra="forbid", use_enum_values=True)
    type: IdentifierType
    value: str = Field(min_length=1, description="The identifier exactly as written.")
    jurisdiction: str | None = Field(
        description=(
            "Court, jurisdiction, agency, or legislature the identifier belongs to, "
            "when stated; otherwise null."
        ),
    )

    _strip = field_validator("value", "jurisdiction", mode="before")(_strip_text)


class IdentifyingFacts(BaseModel):
    """Specific facts that distinguish one development from similar ones."""

    model_config = ConfigDict(extra="forbid", use_enum_values=True)
    people: list[Person] = Field(
        description="Named adults with a role in the development. Never minors or victims.",
    )
    organizations: list[Organization] = Field(
        description="Organizations with a role in the development.",
    )
    key_dates: list[KeyDate] = Field(
        description="Dates of developments stated in the article.",
    )
    identifiers: list[Identifier] = Field(
        description="Case numbers, named investigations, report identifiers, or bill numbers.",
    )

    @field_validator("people", "organizations", "key_dates", "identifiers")
    @classmethod
    def remove_duplicates(cls, values: list[T]) -> list[T]:
        return _remove_duplicates(values)

    @field_validator("key_dates")
    @classmethod
    def drop_unidentifying_dates(cls, values: list[KeyDate]) -> list[KeyDate]:
        """Drop year-only dates of unspecified developments.

        "2023, other" is usually a statistic or background year and identifies
        nothing, so it can only produce false matches.
        """
        return [
            value
            for value in values
            if not (value.development == "other" and len(value.date) == 4)
        ]


class IntelligenceFields(BaseModel):
    """Fields shared by the provider response and enriched intelligence."""

    model_config = ConfigDict(use_enum_values=True)

    title: str = Field(
        min_length=1,
        description="Concise, factual title for the intelligence item.",
    )
    summary: str = Field(
        min_length=1,
        description="One- to two-sentence TLDR of the most important development.",
    )
    description: str = Field(
        min_length=1,
        description="More detailed, factual description of the development.",
    )
    identifying_facts: IdentifyingFacts = Field(
        description="People, organizations, dates, and identifiers that distinguish this development.",
    )
    exploitation_type: list[ExploitationType] = Field(
        description="All supported crime or abuse classifications.",
    )
    platform: list[Platform] = Field(
        description="Specific named digital products, services, or apps where the activity took place or that are the subject of the action.",
    )
    technology: list[Technology] = Field(
        description="The technical mediums or tools leveraged.",
    )
    affected_population: list[AffectedPopulation] = Field(
        description="All supported populations identified as targets or alleged victims.",
    )
    offender_tactic: list[OffenderTactic] = Field(
        description="Behaviors or tactics explicitly described, including attributed allegations.",
    )
    intel_type: list[IntelligenceType] = Field(
        description="All supported types of development.",
    )
    zap_program_relevance: list[ZapProgramRelevance] = Field(
        description="All supported ZAP program relevance categories.",
    )

    @field_validator(
        "exploitation_type",
        "platform",
        "technology",
        "affected_population",
        "offender_tactic",
        "intel_type",
        "zap_program_relevance",
    )
    @classmethod
    def remove_duplicates(cls, values: list[T]) -> list[T]:
        return _remove_duplicates(values)


class ExtractedIntelligenceItem(IntelligenceFields):
    @model_validator(mode="after")
    def require_stated_numbers(self, info: ValidationInfo) -> Self:
        """Reject figures absent from the article, such as an invented year."""
        _check_numbers((self.title, self.summary, self.description), info.context)
        return self

    geography: list[ExtractedGeography] = Field(
        description=(
            "Locations connected to the development, including countries outside "
            "the US. Each entry represents one place together with its stated "
            "state/province and country, not separate entries for each level. "
            "Preserve named locations even when their country or state is "
            "uncertain; leave unknown fields null."
        ),
    )

    @field_validator("geography")
    @classmethod
    def remove_duplicate_geography(
        cls, values: list[ExtractedGeography]
    ) -> list[ExtractedGeography]:
        return cls.remove_duplicates(values)


class IntelligenceItem(IntelligenceFields):
    geography: list[Geography]

    @field_validator("geography")
    @classmethod
    def remove_duplicate_geography(cls, values: list[Geography]) -> list[Geography]:
        return cls.remove_duplicates(values)


class ScreeningDecision(BaseModel):
    """Reject only clearly unrelated previews; uncertainty must continue."""

    decision: Literal["irrelevant", "potentially_relevant", "uncertain"]
    reason: str = Field(min_length=1, max_length=240)

    @field_validator("reason")
    @classmethod
    def reject_blank_reason(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Screening reason must not be blank")
        return value


class IntelligenceAssessment(BaseModel):
    """Required admission decision; unrelated pages need no invented intelligence."""

    model_config = ConfigDict(use_enum_values=True)

    relevance: Literal["relevant", "irrelevant"]
    relevance_reason: str = Field(min_length=1, description="Explain the decision using facts from the page.")
    intelligence: IntelligenceItem | None = Field(
        description="Validated intelligence for relevant substantive content; null for unrelated or listing pages.",
    )

    @field_validator("relevance_reason")
    @classmethod
    def reject_blank_reason(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Relevance reason must not be blank")
        return value

    @model_validator(mode="after")
    def validate_decision(self):
        if (self.relevance == "relevant") != (self.intelligence is not None):
            raise ValueError("Relevant content requires intelligence; irrelevant content requires null")
        return self


class ExtractedIntelligenceAssessment(IntelligenceAssessment):
    """Provider output contains raw geographic mentions only."""

    intelligence: ExtractedIntelligenceItem | None


class ExtractionResult(IntelligenceAssessment):
    article: Article
