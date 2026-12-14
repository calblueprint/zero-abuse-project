import json
import unittest
from datetime import datetime, timezone
from typing import Any, cast

import httpx
import instructor
from openai import OpenAI
from pydantic import HttpUrl

from scripts.intelligence.merger import (
    MERGE_PROMPT,
    MergeError,
    StoredItem,
    merge_facts,
    merge_item,
)
from scripts.intelligence.models import (
    ExtractionResult,
    IdentifyingFacts,
    IntelligenceItem,
    numbers_in,
)
from scripts.models import Article
from tests.intelligence.test_intelligence_unit import FACTS, valid_intelligence


def facts(**lists) -> IdentifyingFacts:
    empty = {"people": [], "organizations": [], "key_dates": [], "identifiers": []}
    return IdentifyingFacts(**{**empty, **lists})


def stored_item(**overrides) -> StoredItem:
    return StoredItem(
        **{
            "item_id": "item-1",
            "title": "Coach arrested",
            "summary": "A coach was arrested.",
            "description": "Police arrested a coach.",
            "identifying_facts": FACTS,
            "labels": {"platform": ["Discord"], "intel_type": ["case/prosecution"]},
            "geography": [
                {
                    "raw_extracted": {
                        "country_code": "US",
                        "state": "OR",
                        "city": "Portland",
                        "county": None,
                        "region": None,
                    },
                    "standardized": {
                        "country_code": "US",
                        "state_code": "OR",
                        "city": "Portland",
                        "regions": [],
                        "status": "partial",
                    },
                }
            ],
            "published_at": "2025-03-05",
            **overrides,
        }
    )


def new_article(**overrides) -> ExtractionResult:
    return ExtractionResult(
        relevance="relevant",
        relevance_reason="Reports a child-protection case.",
        article=Article(
            url=HttpUrl("https://example.com/coach-convicted"),
            article_text="The coach was convicted.",
            published_at=datetime(2025, 9, 2, tzinfo=timezone.utc),
        ),
        intelligence=IntelligenceItem(
            **valid_intelligence(
                title="Coach convicted",
                platform=["Discord", "Snapchat"],
                intel_type=["court decision"],
                identifying_facts={
                    "people": [
                        {
                            "name": "jordan  SMITH",
                            "aliases": ["jsmith"],
                            "role": "convicted offender",
                        }
                    ],
                    "key_dates": [{"date": "2025-09-01", "development": "conviction"}],
                },
                geography=[
                    {
                        "raw_extracted": {
                            "city": "Portland",
                            "state": "OR",
                            "country_code": "US",
                        }
                    },
                    {"raw_extracted": {"state": "WA", "country_code": "US"}},
                ],
                **overrides,
            )
        ),
    )


NARRATIVE = {
    "title": "Coach convicted after March arrest",
    "summary": "A coach arrested in March was convicted in September.",
    "description": "Police arrested the coach in March; a jury convicted him in September.",
}


class MergeFactsTests(unittest.TestCase):
    def test_people_with_the_same_name_are_combined(self):
        merged = merge_facts(
            facts(
                people=[
                    {
                        "name": "Jordan Smith",
                        "aliases": ["coach_j"],
                        "role": "defendant",
                    }
                ]
            ),
            facts(
                people=[
                    {
                        "name": "jordan  SMITH",
                        "aliases": ["coach_j", "jsmith"],
                        "role": "convicted offender",
                    },
                    {"name": "Avery Lee", "aliases": [], "role": "prosecutor"},
                ]
            ),
        )
        self.assertEqual([p.name for p in merged.people], ["Jordan Smith", "Avery Lee"])
        self.assertEqual(merged.people[0].aliases, ["coach_j", "jsmith"])
        # The newer article's role replaces the older one.
        self.assertEqual(merged.people[0].role, "convicted offender")

    def test_organizations_merge_by_name_and_role(self):
        merged = merge_facts(
            facts(organizations=[{"name": "FBI", "role": "investigating agency"}]),
            facts(
                organizations=[
                    {"name": "fbi", "role": "investigating agency"},
                    {"name": "FBI", "role": "publisher"},
                ]
            ),
        )
        self.assertEqual(
            [(o.name, o.role) for o in merged.organizations],
            [("FBI", "investigating agency"), ("FBI", "publisher")],
        )

    def test_organizations_match_without_a_parenthetical_abbreviation(self):
        merged = merge_facts(
            facts(
                organizations=[
                    {
                        "name": "Federal Bureau of Investigation",
                        "role": "investigating agency",
                    }
                ]
            ),
            facts(
                organizations=[
                    {
                        "name": "Federal Bureau of Investigation (FBI)",
                        "role": "investigating agency",
                    }
                ]
            ),
        )
        self.assertEqual(
            [o.name for o in merged.organizations], ["Federal Bureau of Investigation"]
        )

    def test_organization_name_variants_are_combined(self):
        merged = merge_facts(
            facts(
                organizations=[
                    {
                        "name": "Federal Bureau of Investigation",
                        "role": "investigating agency",
                    },
                    {
                        "name": "U.S. Attorney's Office for the District of Maryland",
                        "role": "court/prosecutor",
                    },
                ]
            ),
            facts(
                organizations=[
                    {
                        "name": "Federal Bureau of Investigation (FBI) – Baltimore Field Office",
                        "role": "investigating agency",
                    },
                    {
                        "name": "United States Attorney's Office for the District of Maryland",
                        "role": "court/prosecutor",
                    },
                    {"name": "U.S. Department of Justice", "role": "government"},
                ]
            ),
        )
        self.assertEqual(
            [o.name for o in merged.organizations],
            [
                "Federal Bureau of Investigation",
                "U.S. Attorney's Office for the District of Maryland",
                "U.S. Department of Justice",
            ],
        )

    def test_organization_word_order_is_ignored(self):
        merged = merge_facts(
            facts(
                organizations=[
                    {
                        "name": "U.S. Attorney's Office for the District of Maryland",
                        "role": "court/prosecutor",
                    },
                    {"name": "Justice Department", "role": "government"},
                ]
            ),
            facts(
                organizations=[
                    {
                        "name": "District of Maryland U.S. Attorney's Office",
                        "role": "court/prosecutor",
                    },
                    {"name": "U.S. Department of Justice", "role": "government"},
                    # Different districts stay separate.
                    {
                        "name": "U.S. Attorney's Office for the District of Delaware",
                        "role": "court/prosecutor",
                    },
                ]
            ),
        )
        self.assertEqual(
            [o.name for o in merged.organizations],
            [
                "U.S. Attorney's Office for the District of Maryland",
                "Justice Department",
                "U.S. Attorney's Office for the District of Delaware",
            ],
        )

    def test_precise_dates_replace_partial_dates_for_the_same_development(self):
        merged = merge_facts(
            facts(
                key_dates=[
                    {"date": "2025-03", "development": "arrest"},
                    {"date": "2025", "development": "charge"},
                ]
            ),
            facts(
                key_dates=[
                    {"date": "2025-03-04", "development": "arrest"},
                    {"date": "2025-03", "development": "arrest"},
                    {"date": "2025-09-01", "development": "conviction"},
                ]
            ),
        )
        self.assertEqual(
            [(d.date, d.development) for d in merged.key_dates],
            [
                ("2025", "charge"),
                ("2025-03-04", "arrest"),
                ("2025-09-01", "conviction"),
            ],
        )

    def test_identifiers_merge_ignoring_case_and_spacing_and_keep_a_jurisdiction(self):
        merged = merge_facts(
            facts(
                identifiers=[
                    {"type": "bill number", "value": "SB 1234", "jurisdiction": None}
                ]
            ),
            facts(
                identifiers=[
                    {
                        "type": "bill number",
                        "value": "sb1234",
                        "jurisdiction": "California Legislature",
                    },
                    {"type": "case number", "value": "SB 1234", "jurisdiction": None},
                ]
            ),
        )
        self.assertEqual(
            [(i.type, i.value, i.jurisdiction) for i in merged.identifiers],
            [
                ("bill number", "SB 1234", "California Legislature"),
                ("case number", "SB 1234", None),
            ],
        )

    def test_inputs_are_not_modified(self):
        existing = facts(
            people=[{"name": "Jordan Smith", "aliases": [], "role": "defendant"}]
        )
        merge_facts(
            existing,
            facts(
                people=[{"name": "Jordan Smith", "aliases": ["x"], "role": "suspect"}]
            ),
        )
        self.assertEqual(
            (existing.people[0].aliases, existing.people[0].role), ([], "defendant")
        )


class NumberTests(unittest.TestCase):
    def test_numbers_in_digits_and_words_are_normalized(self):
        self.assertEqual(
            numbers_in(
                "Twenty-eight-year-old man, 108 girls aged 5 to 17, $14,205.96, "
                "two counts, three hundred and five, one of them, two three-year terms"
            ),
            {"28", "108", "5", "17", "14205.96", "2", "305", "3"},
        )


class MergeItemTests(unittest.TestCase):
    def setUp(self):
        self.requests = []

    def client(self, *outputs):
        def respond(request):
            self.requests.append(json.loads(request.content))
            content = outputs[min(len(self.requests) - 1, len(outputs) - 1)]
            return httpx.Response(
                200,
                json={
                    "id": "response-test",
                    "object": "chat.completion",
                    "created": 0,
                    "model": "test-model",
                    "choices": [
                        {
                            "index": 0,
                            "finish_reason": "stop",
                            "message": {
                                "role": "assistant",
                                "content": json.dumps(content),
                            },
                        }
                    ],
                },
            )

        http = self.enterContext(httpx.Client(transport=httpx.MockTransport(respond)))
        return instructor.from_openai(
            OpenAI(
                api_key="test-placeholder", http_client=cast(Any, http), max_retries=0
            ),
            mode=instructor.Mode.JSON_SCHEMA,
        )

    def test_merged_item_combines_narrative_labels_facts_and_locations(self):
        merged = merge_item(
            stored_item(), new_article(), self.client(NARRATIVE), "test-model"
        )
        self.assertEqual(
            (merged.title, merged.summary, merged.description),
            tuple(NARRATIVE.values()),
        )
        self.assertEqual(merged.platform, ["Discord", "Snapchat"])
        self.assertEqual(merged.intel_type, ["case/prosecution", "court decision"])
        self.assertEqual(merged.exploitation_type, [])
        people = merged.identifying_facts.people
        self.assertEqual(len(people), 1)
        self.assertEqual(
            (people[0].aliases, people[0].role),
            (["coach_j", "jsmith"], "convicted offender"),
        )
        self.assertEqual(
            [d.development for d in merged.identifying_facts.key_dates],
            ["arrest", "charge", "conviction"],
        )
        # Portland is already stored (with its standardized fields); WA is new.
        self.assertEqual(
            [g.raw_extracted.state for g in merged.geography], ["OR", "WA"]
        )
        self.assertEqual(merged.geography[0].standardized.status, "partial")

    def test_request_contains_the_current_item_and_the_new_article(self):
        merge_item(
            stored_item(latest_published_at="2025-06-01"),
            new_article(),
            self.client(NARRATIVE),
            "test-model",
            updated_source=True,
        )
        request = self.requests[0]
        self.assertEqual(
            request["messages"][0]["content"].strip(), MERGE_PROMPT.strip()
        )
        self.assertEqual(request["max_tokens"], 4096)
        payload = json.loads(request["messages"][1]["content"])
        self.assertEqual(payload["current_item"]["title"], "Coach arrested")
        self.assertEqual(payload["current_item"]["first_published"], "2025-03-05")
        self.assertEqual(
            payload["current_item"]["latest_article_published"], "2025-06-01"
        )
        self.assertEqual(payload["new_article"]["title"], "Coach convicted")
        self.assertEqual(payload["new_article"]["publication_date"], "2025-09-02")
        self.assertTrue(payload["new_article"]["updated_version_of_attached_article"])

    def test_item_without_stored_facts_or_labels_is_merged(self):
        merged = merge_item(
            stored_item(
                identifying_facts=None, labels={}, geography=[], description=None
            ),
            new_article(),
            self.client(NARRATIVE),
            "test-model",
        )
        self.assertEqual(merged.platform, ["Discord", "Snapchat"])
        self.assertEqual(
            [p.name for p in merged.identifying_facts.people], ["jordan  SMITH"]
        )

    def test_numbers_not_in_the_sources_are_retried(self):
        invented = {
            **NARRATIVE,
            "summary": "A coach was convicted of abusing children in eight countries.",
        }
        merged = merge_item(
            stored_item(), new_article(), self.client(invented, NARRATIVE), "test-model"
        )
        self.assertEqual(merged.summary, NARRATIVE["summary"])
        self.assertEqual(len(self.requests), 2)
        self.assertIn("not stated", self.requests[1]["messages"][-1]["content"])
        self.assertIn("8", self.requests[1]["messages"][-1]["content"])
        with self.assertRaisesRegex(MergeError, "failed validation|not stated"):
            merge_item(
                stored_item(), new_article(), self.client(invented), "test-model"
            )

    def test_invalid_narrative_is_retried_then_fails(self):
        incomplete = {"title": "Only a title"}
        merge_item(
            stored_item(),
            new_article(),
            self.client(incomplete, NARRATIVE),
            "test-model",
        )
        self.assertEqual(len(self.requests), 2)
        with self.assertRaisesRegex(MergeError, "failed validation"):
            merge_item(
                stored_item(), new_article(), self.client(incomplete), "test-model"
            )


if __name__ == "__main__":
    unittest.main()
