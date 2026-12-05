import contextlib
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from typing import Any, cast
from unittest.mock import Mock, patch

import httpx
import instructor
from openai import OpenAI
from pydantic import HttpUrl, ValidationError

from scripts.intelligence.cli import main
from scripts.intelligence.enums import USRegion
from scripts.intelligence.extractor import (
    ConfigurationError,
    ExtractionError,
    create_client,
    extract_intelligence,
)
from scripts.intelligence.models import (
    ExtractedLocation,
    IdentifyingFacts,
    IntelligenceItem,
    KeyDate,
    StandardizedUSLocation,
)
from scripts.models import Article

ROOT = Path(__file__).resolve().parents[2]


FACTS = {
    "people": [{"name": "Jordan Smith", "aliases": ["coach_j"], "role": "defendant"}],
    "organizations": [
        {"name": "Portland Police Bureau", "role": "investigating agency"},
        {"name": "Lincoln High School", "role": "employer"},
    ],
    "key_dates": [
        {"date": "2025-03-04", "development": "arrest"},
        {"date": "2025-03", "development": "charge"},
    ],
    "identifiers": [
        {
            "type": "case number",
            "value": "25CR12345",
            "jurisdiction": "Multnomah County Circuit Court",
        }
    ],
}


def valid_intelligence(**overrides):
    geography = [
        {
            **entry,
            "raw_extracted": {
                "country_code": None,
                "state": None,
                "city": None,
                "county": None,
                "region": None,
                **entry["raw_extracted"],
            },
        }
        for entry in overrides.pop("geography", [])
    ]
    return {
        "title": "Investigation reported",
        "summary": "Authorities reported an investigation.",
        "description": "Authorities reported an investigation into alleged abuse.",
        "identifying_facts": {
            "people": [],
            "organizations": [],
            "key_dates": [],
            "identifiers": [],
            **overrides.pop("identifying_facts", {}),
        },
        "exploitation_type": [],
        "platform": [],
        "technology": [],
        "affected_population": [],
        "offender_tactic": [],
        "geography": geography,
        "intel_type": [],
        "zap_program_relevance": [],
        **overrides,
    }


class ModelTests(unittest.TestCase):
    def test_county_mentions_do_not_support_a_same_named_city(self):
        raw = {
            "country_code": "US",
            "state": "California",
            "city": "Alameda",
            "county": "Alameda County",
            "region": None,
        }
        for article in (
            "Officials in Alameda County, California, announced funding.",
            "Officials in the County of Alameda announced funding.",
            "ALAMEDA\nCOUNTY announced funding for Alameda County residents.",
            "Alameda County officials described residents as Alamedans.",
        ):
            with self.subTest(article=article):
                with self.assertRaisesRegex(ValidationError, "only as a county"):
                    ExtractedLocation.model_validate(
                        raw, context={"article_text": article}
                    )
        # The guard also works if the provider omitted the county value itself.
        with self.assertRaisesRegex(ValidationError, "only as a county"):
            ExtractedLocation.model_validate(
                {**raw, "county": None},
                context={
                    "article_text": "Officials in Alameda County announced funding."
                },
            )

    def test_separately_named_city_is_preserved_alongside_county(self):
        raw = {
            "country_code": "US",
            "state": "California",
            "city": "Alameda",
            "county": "Alameda County",
            "region": None,
        }
        for article in (
            "Alameda County and the city of Alameda announced funding.",
            "Alameda officials joined Alameda County officials.",
            "Officials in Alameda, California, announced funding.",
        ):
            with self.subTest(article=article):
                result = ExtractedLocation.model_validate(
                    raw, context={"article_text": article}
                )
                self.assertEqual(result.city, "Alameda")
        # Standalone resolver inputs have no article to check against.
        self.assertEqual(ExtractedLocation(**raw).city, "Alameda")

    def test_location_fields_are_required_but_can_be_null(self):
        fields = {"country_code", "state", "city", "county", "region"}
        self.assertEqual(set(ExtractedLocation.model_json_schema()["required"]), fields)
        empty = dict.fromkeys(fields)
        self.assertEqual(ExtractedLocation(**empty).model_dump(), empty)
        for field in fields:
            with self.subTest(field=field):
                incomplete = empty.copy()
                del incomplete[field]
                with self.assertRaises(ValidationError):
                    ExtractedLocation(**incomplete)

    def test_classifications_are_required_but_can_be_empty(self):
        self.assertEqual(IntelligenceItem(**valid_intelligence()).platform, [])
        for field in list(valid_intelligence())[3:]:
            with self.subTest(field=field):
                data = valid_intelligence()
                del data[field]
                with self.assertRaises(ValidationError):
                    IntelligenceItem(**data)

    def test_invalid_enum_rejected(self):
        with self.assertRaises(ValidationError):
            IntelligenceItem(**valid_intelligence(platform=["invented platform"]))

        with self.assertRaises(ValidationError):
            IntelligenceItem(
                **valid_intelligence(zap_program_relevance=["invented program"])
            )

    def test_duplicates_removed_without_losing_order_or_distinct_geography(self):
        california = {"raw_extracted": {"state": "CA", "city": "Oakland"}}
        nevada = {"raw_extracted": {"state": "NV", "city": "Las Vegas"}}

        item = IntelligenceItem(
            **valid_intelligence(
                platform=["Telegram", "Discord", "Telegram"],
                zap_program_relevance=[
                    "Prevention & Education",
                    "Investigation & Justice",
                    "Prevention & Education",
                ],
                geography=[california, california, nevada],
            )
        )
        self.assertEqual(item.platform, ["Telegram", "Discord"])
        self.assertEqual(
            item.zap_program_relevance,
            ["Prevention & Education", "Investigation & Justice"],
        )

        self.assertEqual([g.raw_extracted.state for g in item.geography], ["CA", "NV"])

    def test_blank_article_rejected_without_rewriting_source(self):
        with self.assertRaises(ValidationError):
            Article(url=HttpUrl("https://example.com"), article_text=" \n\t")
        text = "  Original text.\n"
        self.assertEqual(
            Article(url=HttpUrl("https://example.com"), article_text=text).article_text,
            text,
        )

    def test_missing_article_metadata_is_allowed(self):
        article = Article(url=HttpUrl("https://example.com"), article_text="Example.")
        self.assertIsNone(article.author)
        self.assertIsNone(article.published_at)


class ConfiguredModelTests(unittest.TestCase):
    def test_default_model_is_pinned_and_can_be_overridden(self):
        from unittest.mock import patch
        from scripts.intelligence.extractor import DEFAULT_MODEL, configured_model

        with patch.dict("os.environ", {"INTELLIGENCE_MODEL": ""}):
            self.assertEqual(configured_model(), DEFAULT_MODEL)
        with patch.dict("os.environ", {"INTELLIGENCE_MODEL": " other/model:free "}):
            self.assertEqual(configured_model(), "other/model:free")


class OutputValidationTests(unittest.TestCase):
    def test_extracted_numbers_must_appear_in_the_source(self):
        from scripts.intelligence.models import ExtractedIntelligenceItem

        source = "Publication date: 2026-09-29\nHe was sentenced on Friday (Sept. 25) to 40 years."
        data = valid_intelligence(summary="Sentenced Sept. 25, 2026 to forty years.")
        ExtractedIntelligenceItem.model_validate(data, context={"source_text": source})
        data = valid_intelligence(summary="Sentenced Sept. 25, 2025 to 40 years.")
        with self.assertRaisesRegex(ValidationError, "not state: 2025"):
            ExtractedIntelligenceItem.model_validate(
                data, context={"source_text": source}
            )
        # Without source text (for example, stored items) nothing is checked.
        ExtractedIntelligenceItem.model_validate(data)

    def test_year_only_other_dates_are_dropped(self):
        facts = IdentifyingFacts(
            people=[],
            organizations=[],
            identifiers=[],
            key_dates=[
                {"date": "2023", "development": "other"},
                {"date": "2025-04", "development": "other"},
                {"date": "2026", "development": "sentencing"},
            ],
        )
        self.assertEqual(
            [(d.date, d.development) for d in facts.key_dates],
            [("2025-04", "other"), ("2026", "sentencing")],
        )


class IdentifyingFactsTests(unittest.TestCase):
    def test_facts_are_required_but_lists_can_be_empty(self):
        self.assertEqual(
            IntelligenceItem(**valid_intelligence()).identifying_facts.people, []
        )
        data = valid_intelligence()
        del data["identifying_facts"]
        with self.assertRaises(ValidationError):
            IntelligenceItem(**data)
        for field in ("people", "organizations", "key_dates", "identifiers"):
            with self.subTest(field=field):
                facts = valid_intelligence()["identifying_facts"]
                del facts[field]
                with self.assertRaises(ValidationError):
                    IdentifyingFacts(**facts)

    def test_complete_facts_round_trip(self):
        item = IntelligenceItem(**valid_intelligence(identifying_facts=FACTS))
        self.assertEqual(item.model_dump(mode="json")["identifying_facts"], FACTS)

    def test_dates_allow_partial_precision_but_must_be_real(self):
        for value in ("2025", "2025-03", "2025-03-04", "2024-02-29"):
            with self.subTest(value=value):
                self.assertEqual(KeyDate(date=value, development="arrest").date, value)
        for value in (
            "2025-02-30",
            "2025-13",
            "2023-02-29",
            "25-03-04",
            "March 2025",
            "2025-3-4",
        ):
            with self.subTest(value=value), self.assertRaises(ValidationError):
                KeyDate(date=value, development="arrest")

    def test_invalid_roles_developments_and_identifier_types_are_rejected(self):
        for facts in (
            {"organizations": [{"name": "FBI", "role": "invented role"}]},
            {"key_dates": [{"date": "2025", "development": "invented"}]},
            {"identifiers": [{"type": "other", "value": "X", "jurisdiction": None}]},
        ):
            with self.subTest(facts=facts), self.assertRaises(ValidationError):
                IntelligenceItem(**valid_intelligence(identifying_facts=facts))

    def test_whitespace_and_duplicates_are_removed(self):
        person = {
            "name": " Jordan Smith ",
            "aliases": ["coach_j", " coach_j", "", " "],
            "role": " defendant ",
        }
        item = IntelligenceItem(
            **valid_intelligence(
                identifying_facts={
                    "people": [person, person],
                    "organizations": [{"name": "FBI", "role": "investigating agency"}]
                    * 2,
                }
            )
        )
        facts = item.identifying_facts
        self.assertEqual(len(facts.people), 1)
        self.assertEqual(
            (facts.people[0].name, facts.people[0].aliases, facts.people[0].role),
            ("Jordan Smith", ["coach_j"], "defendant"),
        )
        self.assertEqual(len(facts.organizations), 1)

    def test_identifier_jurisdiction_is_required_but_nullable(self):
        facts = {"identifiers": [{"type": "bill number", "value": "SB 1234"}]}
        with self.assertRaises(ValidationError):
            IntelligenceItem(**valid_intelligence(identifying_facts=facts))
        facts["identifiers"][0]["jurisdiction"] = None
        item = IntelligenceItem(**valid_intelligence(identifying_facts=facts))
        self.assertIsNone(item.identifying_facts.identifiers[0].jurisdiction)


class ExtractionTests(unittest.TestCase):
    def setUp(self):
        self.article = Article(
            url=HttpUrl("https://example.com"), article_text="An offline investigation."
        )
        self.requests = []

    def make_client(
        self, outputs, status=200, raw_body=None, initial_error=None, headers=None
    ):
        def respond(request):
            self.requests.append(json.loads(request.content))
            if initial_error is not None and len(self.requests) == 1:
                return httpx.Response(400, json=initial_error)
            index = len(self.requests) - 1 - (initial_error is not None)
            content = outputs[min(index, len(outputs) - 1)]
            body = (
                (
                    raw_body[min(index, len(raw_body) - 1)]
                    if isinstance(raw_body, list)
                    else raw_body
                )
                if raw_body is not None
                else {
                    "id": "response-test",
                    "object": "chat.completion",
                    "created": 0,
                    "model": "actual-test-model",
                    "choices": [
                        {
                            "index": 0,
                            "finish_reason": "stop",
                            "message": {"role": "assistant", "content": content},
                        }
                    ],
                }
            )
            return httpx.Response(status, json=body, headers=headers)

        http = self.enterContext(httpx.Client(transport=httpx.MockTransport(respond)))
        return instructor.from_openai(
            OpenAI(
                api_key="test-placeholder", http_client=cast(Any, http), max_retries=0
            ),
            mode=instructor.Mode.JSON_SCHEMA,
        )

    def extract(self, client):
        return extract_intelligence(
            self.article, client=client, model="requested-test-model"
        )

    def extract_relevance(self, article_text, relevance):
        article = Article(url=HttpUrl("https://example.com"), article_text=article_text)
        result = extract_intelligence(
            article,
            client=self.make_client(
                [json.dumps(valid_intelligence(zap_program_relevance=relevance))]
            ),
            model="requested-test-model",
        )
        self.assertEqual(result.intelligence.zap_program_relevance, relevance)

    def test_success_preserves_source_without_extraction_metadata(self):
        result = self.extract(self.make_client([json.dumps(valid_intelligence())]))
        self.assertEqual(result.article, self.article)
        self.assertEqual(set(result.model_dump()), {"article", "intelligence"})
        request = self.requests[0]
        self.assertEqual(request["response_format"]["type"], "json_schema")
        self.assertTrue(request["provider"]["require_parameters"])

    def test_geography_is_resolved_after_mocked_provider_extraction(self):
        data = valid_intelligence(
            geography=[
                {"raw_extracted": {"city": "Oakland", "state": "CA"}},
                {"raw_extracted": {"county": "Alameda County", "state": "CA"}},
            ]
        )
        result = self.extract(self.make_client([json.dumps(data)]))
        city, county = result.intelligence.geography
        assert city.standardized is not None
        assert county.standardized is not None
        self.assertEqual(city.standardized.county_fips, "06001")
        self.assertEqual(
            city.standardized.regions, [USRegion.WEST, USRegion.WEST_COAST]
        )
        self.assertEqual(county.standardized.county_fips, "06001")
        self.assertIsNone(city.raw_extracted.county)
        self.assertEqual(county.raw_extracted.county, "Alameda County")
        self.assertNotIn(
            "standardized", json.dumps(self.requests[0]["response_format"])
        )

    def test_omitted_location_context_is_retried(self):
        # Actual provider failure: only city/county/region were returned.
        complete = valid_intelligence(
            geography=[
                {
                    "raw_extracted": {
                        "city": "Oakland",
                        "state": "CA",
                        "country_code": "US",
                    }
                }
            ]
        )
        incomplete = json.loads(json.dumps(complete))
        del incomplete["geography"][0]["raw_extracted"]["state"]
        del incomplete["geography"][0]["raw_extracted"]["country_code"]
        result = self.extract(
            self.make_client([json.dumps(incomplete), json.dumps(complete)])
        )
        self.assertEqual(len(self.requests), 2)
        location = result.intelligence.geography[0].standardized
        assert location is not None
        self.assertEqual(location.status, "resolved")
        self.assertEqual(location.county_fips, "06001")

    def test_country_qualified_region_is_resolved_without_changing_raw_output(self):
        raw = {
            "country_code": "US",
            "state": None,
            "city": None,
            "county": None,
            "region": "West Coast of the United States",
        }
        data = valid_intelligence(geography=[{"raw_extracted": raw}])
        result = self.extract(self.make_client([json.dumps(data)]))
        geography = result.intelligence.geography[0]
        self.assertEqual(geography.raw_extracted.model_dump(), raw)
        assert geography.standardized is not None
        self.assertEqual(geography.standardized.status, "resolved")
        self.assertEqual(
            geography.standardized.regions, [USRegion.WEST, USRegion.WEST_COAST]
        )
        self.assertIsNone(geography.standardized.state_code)
        self.assertIsNone(geography.standardized.city)
        self.assertIsNone(geography.standardized.county)
        self.assertEqual(len(self.requests), 1)

    def test_city_invented_from_county_is_retried_before_resolution(self):
        self.article = Article(
            url=self.article.url,
            article_text="Officials in Alameda County, California, announced funding.",
        )
        incorrect = valid_intelligence(
            geography=[
                {
                    "raw_extracted": {
                        "country_code": "US",
                        "state": "California",
                        "city": "Alameda",
                        "county": "Alameda County",
                        "region": None,
                    }
                }
            ]
        )
        corrected = json.loads(json.dumps(incorrect))
        corrected["geography"][0]["raw_extracted"]["city"] = None
        result = self.extract(
            self.make_client([json.dumps(incorrect), json.dumps(corrected)])
        )
        self.assertEqual(len(self.requests), 2)
        self.assertIn("only as a county", json.dumps(self.requests[1]["messages"]))
        geography = result.intelligence.geography[0]
        self.assertIsNone(geography.raw_extracted.city)
        assert geography.standardized is not None
        self.assertIsNone(geography.standardized.city)
        self.assertEqual(geography.standardized.county_fips, "06001")
        self.assertEqual(geography.standardized.status, "resolved")

    def test_persistent_city_invention_is_not_returned_as_resolved(self):
        self.article = Article(
            url=self.article.url,
            article_text="Officials in Alameda County, California, announced funding.",
        )
        data = valid_intelligence(
            geography=[
                {
                    "raw_extracted": {
                        "country_code": "US",
                        "state": "CA",
                        "city": "Alameda",
                        "county": "Alameda County",
                    }
                }
            ]
        )
        with self.assertRaises(ExtractionError):
            self.extract(self.make_client([json.dumps(data)]))
        self.assertEqual(len(self.requests), 3)

    def test_persistently_omitted_location_context_fails_validation(self):
        data = valid_intelligence(geography=[{"raw_extracted": {"city": "Oakland"}}])
        del data["geography"][0]["raw_extracted"]["state"]
        with self.assertRaisesRegex(ExtractionError, "raw_extracted.state"):
            self.extract(self.make_client([json.dumps(data)]))
        self.assertEqual(len(self.requests), 3)

    def test_partial_geography_keeps_the_original_county_in_serialized_output(self):
        raw = {"city": "Oakland", "county": "Almeda", "state": "CA"}
        data = valid_intelligence(geography=[{"raw_extracted": raw}])
        result = self.extract(self.make_client([json.dumps(data)]))
        geography = result.model_dump(mode="json")["intelligence"]["geography"][0]
        self.assertEqual(geography["raw_extracted"]["county"], "Almeda")
        standardized = geography["standardized"]
        self.assertEqual(standardized["status"], "partial")
        self.assertEqual(standardized["city"], "Oakland")
        self.assertEqual(standardized["regions"], ["West", "West Coast"])
        self.assertIsNone(standardized["county"])
        self.assertIsNone(standardized["county_fips"])

    def test_foreign_and_uncertain_locations_survive_extraction(self):
        locations = [
            {"country_code": "CA", "state": "Ontario", "city": "London"},
            {"country_code": "FR", "region": "Brittany"},
            {"city": "London"},
            {"state": "CA", "city": "Oakland"},
        ]
        data = valid_intelligence(
            geography=[{"raw_extracted": location} for location in locations]
        )
        result = self.extract(self.make_client([json.dumps(data)]))
        geography = result.model_dump(mode="json")["intelligence"]["geography"]
        self.assertEqual(len(geography), 4)
        for supplied, actual in zip(locations, geography):
            for field, value in supplied.items():
                self.assertEqual(actual["raw_extracted"][field], value)
        for entry in geography[:3]:
            self.assertEqual(entry["standardized"]["status"], "unmatched")
            self.assertIsNone(entry["standardized"]["country_code"])
            self.assertIsNone(entry["standardized"]["state_code"])
        self.assertIsNone(geography[2]["raw_extracted"]["country_code"])
        self.assertEqual(geography[3]["standardized"]["country_code"], "US")
        self.assertEqual(geography[3]["standardized"]["status"], "resolved")

    def test_provider_cannot_supply_standardized_values(self):
        data = valid_intelligence(
            geography=[
                {
                    "raw_extracted": {"city": "Oakland", "state": "CA"},
                    "standardized": {"state_code": "NY", "status": "resolved"},
                }
            ]
        )
        with self.assertRaises(ExtractionError):
            self.extract(self.make_client([json.dumps(data)]))

    def test_missing_reference_data_fails_before_provider_call(self):
        client = Mock()
        with (
            patch(
                "scripts.intelligence.extractor.get_default_resolver",
                side_effect=FileNotFoundError("Missing reference CSV"),
            ),
            self.assertRaisesRegex(ConfigurationError, "geography reference"),
        ):
            self.extract(client)
        client.chat.completions.create.assert_not_called()

    def test_resolver_is_injectable(self):
        resolver = Mock()
        resolver.standardize.return_value = StandardizedUSLocation(
            state_code="CA",
            regions=[USRegion.WEST, USRegion.WEST_COAST],
            status="resolved",
        )
        data = valid_intelligence(geography=[{"raw_extracted": {"state": "CA"}}])
        with patch("scripts.intelligence.extractor.get_default_resolver") as default:
            result = extract_intelligence(
                self.article,
                self.make_client([json.dumps(data)]),
                resolver=resolver,
            )
        default.assert_not_called()
        resolver.standardize.assert_called_once()
        assert result.intelligence.geography[0].standardized is not None
        self.assertEqual(result.intelligence.geography[0].standardized.state_code, "CA")

    def test_malformed_json_fails_after_bounded_retries(self):
        with self.assertRaises(ExtractionError):
            self.extract(self.make_client(["{"]))
        self.assertEqual(len(self.requests), 3)

    def json_only_error(self):
        return {
            "error": {
                "message": "Provider returned error",
                "code": 400,
                "metadata": {
                    "raw": json.dumps(
                        {
                            "message": "Model 'example' does not support 'json_schema' response format. Supported formats: json_object."
                        }
                    )
                },
            }
        }

    def test_json_only_provider_falls_back_and_still_validates(self):
        client = self.make_client(
            ["{}", json.dumps(valid_intelligence())],
            initial_error=self.json_only_error(),
        )
        result = self.extract(client)
        self.assertEqual(result.article, self.article)
        self.assertEqual(
            [request["response_format"]["type"] for request in self.requests],
            ["json_schema", "json_object", "json_object"],
        )
        self.assertTrue(
            all(request["model"] == "requested-test-model" for request in self.requests)
        )
        self.assertEqual(client.mode, instructor.Mode.JSON_SCHEMA)

    def test_json_fallback_rejects_persistently_invalid_output(self):
        client = self.make_client(["{}"], initial_error=self.json_only_error())
        with self.assertRaises(ExtractionError):
            self.extract(client)
        self.assertEqual(len(self.requests), 3)

    def test_unrelated_bad_request_does_not_trigger_fallback(self):
        client = self.make_client(
            [""],
            status=400,
            raw_body={"error": {"message": "Invalid schema", "code": 400}},
        )
        with self.assertRaises(ExtractionError):
            self.extract(client)
        self.assertEqual(len(self.requests), 1)

    def test_format_fallback_is_attempted_only_once(self):
        error = self.json_only_error()
        client = self.make_client([""], status=400, raw_body=error, initial_error=error)
        with self.assertRaises(ExtractionError):
            self.extract(client)
        self.assertEqual(len(self.requests), 2)

    def test_identifying_facts_are_extracted(self):
        result = self.extract(
            self.make_client([json.dumps(valid_intelligence(identifying_facts=FACTS))])
        )
        facts = result.intelligence.identifying_facts
        self.assertEqual(facts.people[0].aliases, ["coach_j"])
        self.assertEqual(facts.key_dates[1].date, "2025-03")
        self.assertEqual(
            facts.identifiers[0].jurisdiction, "Multnomah County Circuit Court"
        )
        schema = json.dumps(self.requests[0]["response_format"])
        for field in ("identifying_facts", "key_dates", "jurisdiction"):
            self.assertIn(field, schema)

    def test_invalid_or_omitted_facts_are_retried(self):
        invalid = valid_intelligence(
            identifying_facts={
                "key_dates": [{"date": "2025-02-30", "development": "arrest"}],
            }
        )
        omitted = valid_intelligence()
        del omitted["identifying_facts"]
        for bad in (invalid, omitted):
            with self.subTest(bad=bad):
                self.requests.clear()
                self.extract(
                    self.make_client(
                        [json.dumps(bad), json.dumps(valid_intelligence())]
                    )
                )
                self.assertEqual(len(self.requests), 2)

    def test_long_roles_are_retried(self):
        sentence = {
            "name": "Jordan Smith",
            "aliases": [],
            "role": "Defendant; sentenced to 14 years in prison after pleading guilty",
        }
        short = {**sentence, "role": "defendant"}
        result = self.extract(
            self.make_client(
                [
                    json.dumps(
                        valid_intelligence(identifying_facts={"people": [sentence]})
                    ),
                    json.dumps(
                        valid_intelligence(identifying_facts={"people": [short]})
                    ),
                ]
            )
        )
        self.assertEqual(len(self.requests), 2)
        self.assertEqual(
            result.intelligence.identifying_facts.people[0].role, "defendant"
        )

    @staticmethod
    def completion(content, finish_reason="stop"):
        return {
            "id": "response-test",
            "object": "chat.completion",
            "created": 0,
            "model": "m",
            "choices": [
                {
                    "index": 0,
                    "finish_reason": finish_reason,
                    "message": {"role": "assistant", "content": content},
                }
            ],
        }

    def test_truncated_output_fails_without_repeating_expensive_request(self):
        truncated = self.completion('{"title": "Partial', "length")
        with self.assertRaisesRegex(ExtractionError, "exceeded its length limit"):
            self.extract(self.make_client([""], raw_body=truncated))
        self.assertEqual(len(self.requests), 1)
        self.assertEqual(self.requests[0]["max_tokens"], 8192)
        self.assertEqual(self.requests[0]["reasoning"], {"enabled": False})

    def test_parameter_routing_404_falls_back_only_once(self):
        client = self.make_client(
            [""],
            status=404,
            raw_body={
                "error": {
                    "message": "No endpoints found that can handle the requested parameters",
                    "code": 404,
                }
            },
        )
        with self.assertRaises(ExtractionError):
            self.extract(client)
        self.assertEqual(
            [r["response_format"]["type"] for r in self.requests],
            ["json_schema", "json_object"],
        )

    def test_missing_model_404_is_not_retried(self):
        client = self.make_client(
            [""],
            status=404,
            raw_body={
                "error": {
                    "message": "Model not found",
                    "code": 404,
                }
            },
        )
        with self.assertRaises(ExtractionError):
            self.extract(client)
        self.assertEqual(len(self.requests), 1)

    def test_retry_after_is_respected_and_sdk_retries_are_disabled(self):
        client = self.make_client(
            [""],
            status=429,
            headers={"Retry-After": "2"},
            raw_body={"error": {"message": "Rate limited", "code": 429}},
        )
        client.client.max_retries = 2
        with (
            patch("scripts.intelligence.extractor.time.sleep") as sleep,
            self.assertRaisesRegex(ExtractionError, "429"),
        ):
            self.extract(client)
        self.assertEqual(len(self.requests), 3)
        self.assertEqual([call.args[0] for call in sleep.call_args_list], [2, 2])
        self.assertEqual(client.client.max_retries, 2)

    def test_long_retry_after_returns_without_waiting_or_retrying_early(self):
        client = self.make_client(
            [""],
            status=429,
            headers={"Retry-After": "120"},
            raw_body={"error": {"message": "Rate limited", "code": 429}},
        )
        with (
            patch("scripts.intelligence.extractor.time.sleep") as sleep,
            self.assertRaisesRegex(ExtractionError, "429"),
        ):
            self.extract(client)
        self.assertEqual(len(self.requests), 1)
        sleep.assert_not_called()

    def test_explicit_schema_mode_does_not_downgrade(self):
        client = self.make_client([""], initial_error=self.json_only_error())
        with (
            patch.dict(os.environ, {"INTELLIGENCE_OUTPUT_MODE": "json_schema"}),
            self.assertRaises(ExtractionError),
        ):
            self.extract(client)
        self.assertEqual(len(self.requests), 1)

    def test_validation_retry_does_not_start_after_budget_expires(self):
        client = self.make_client(["{}"])
        with patch("scripts.intelligence.extractor.time") as clock:
            clock.monotonic.side_effect = [0, 0, 91, 91]
            with self.assertRaisesRegex(ExtractionError, "retry budget exhausted"):
                self.extract(client)
        self.assertEqual(len(self.requests), 1)

    def test_timeout_is_not_retried(self):
        def timeout(request):
            self.requests.append(request)
            raise httpx.ReadTimeout("No response", request=request)

        http = self.enterContext(httpx.Client(transport=httpx.MockTransport(timeout)))
        client = instructor.from_openai(
            OpenAI(api_key="test-placeholder", http_client=http, max_retries=2),
            mode=instructor.Mode.JSON_SCHEMA,
        )
        with self.assertRaisesRegex(ExtractionError, "APITimeoutError"):
            self.extract(client)
        self.assertEqual(len(self.requests), 1)

    def test_transient_server_errors_share_the_attempt_budget(self):
        client = self.make_client(
            [""],
            status=503,
            raw_body={
                "error": {
                    "message": "Unavailable",
                    "code": 503,
                }
            },
        )
        with (
            patch("scripts.intelligence.extractor.time.sleep"),
            self.assertRaises(ExtractionError),
        ):
            self.extract(client)
        self.assertEqual(len(self.requests), 3)

    def test_headline_and_publication_date_are_sent_when_known(self):
        from datetime import datetime, timezone

        self.article = Article(
            url=HttpUrl("https://example.com"),
            article_text="Officials announced charges.",
            title="Coach charged",
            published_at=datetime(2025, 3, 7, 23, tzinfo=timezone.utc),
        )
        self.extract(self.make_client([json.dumps(valid_intelligence())]))
        message = self.requests[0]["messages"][-1]["content"]
        self.assertIn("Headline: Coach charged", message)
        self.assertIn("Publication date: 2025-03-07", message)
        self.assertTrue(message.endswith("Officials announced charges."))

    def test_missing_metadata_is_omitted_from_the_message(self):
        self.extract(self.make_client([json.dumps(valid_intelligence())]))
        message = self.requests[0]["messages"][-1]["content"]
        self.assertNotIn("Headline", message)
        self.assertNotIn("Publication date", message)

    def test_omitted_classification_is_retried(self):
        data = valid_intelligence()
        del data["affected_population"]
        self.extract(
            self.make_client([json.dumps(data), json.dumps(valid_intelligence())])
        )
        self.assertEqual(len(self.requests), 2)

    def test_rate_limit_fails_with_clear_message(self):
        client = self.make_client(
            [""],
            status=429,
            raw_body={"error": {"message": "Rate limited", "code": 429}},
        )
        with (
            patch("scripts.intelligence.extractor.time.sleep"),
            self.assertRaisesRegex(ExtractionError, "429"),
        ):
            self.extract(client)

    def test_no_choices_fails_gracefully(self):
        client = self.make_client([""], raw_body={"id": "test", "choices": None})
        with self.assertRaises(ExtractionError):
            self.extract(client)

    def test_programming_error_is_not_mislabeled_as_network_error(self):
        client = Mock()
        client.chat.completions.create.side_effect = TypeError("Programming bug")
        with self.assertRaisesRegex(TypeError, "Programming bug"):
            self.extract(client)


class ConfigurationAndCliTests(unittest.TestCase):
    def article_path(self) -> Path:
        directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        path = directory / "article.json"
        article = Article(
            url=HttpUrl("https://example.com/article"), article_text="Example article."
        )
        path.write_text(article.model_dump_json(), encoding="utf-8")
        return path

    def test_missing_credentials_fail_explicitly(self):
        for key in (None, "", "   "):
            with self.subTest(key=key), self.assertRaises(ConfigurationError):
                create_client(key)

    def test_import_does_not_create_client_or_load_credentials(self):
        code = """from unittest.mock import patch
with patch('openai.OpenAI', side_effect=AssertionError('Unexpected client creation')):
    import scripts.intelligence.extractor
    import scripts.intelligence.cli
"""
        result = subprocess.run(
            [sys.executable, "-c", code],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_cli_failure_exits_nonzero(self):
        article_path = self.article_path()
        code = f"""import runpy
import sys
from unittest.mock import patch
from scripts.intelligence.extractor import ExtractionError
sys.argv = ['scripts.intelligence.cli', {str(article_path)!r}]
with patch('scripts.intelligence.extractor.create_client'), patch('dotenv.load_dotenv'), patch('scripts.intelligence.extractor.extract_intelligence', side_effect=ExtractionError('Test failure')):
    runpy.run_module('scripts.intelligence.cli', run_name='__main__')
"""
        result = subprocess.run(
            [sys.executable, "-c", code],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(result.returncode, 1)
        self.assertIn("Test failure", result.stderr)
        self.assertEqual(result.stdout, "")

    def test_cli_success_prints_json_and_closes_client(self):
        client = Mock()
        result = Mock()
        result.model_dump_json.return_value = '{"result": "ok"}'
        with (
            patch("scripts.intelligence.cli.load_dotenv"),
            patch.dict(os.environ, {}, clear=True),
            patch("scripts.intelligence.cli.create_client", return_value=client),
            patch(
                "scripts.intelligence.cli.extract_intelligence", return_value=result
            ) as extract,
        ):
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                self.assertEqual(main(self.article_path()), 0)
            self.assertEqual(json.loads(output.getvalue()), {"result": "ok"})
            self.assertNotIn("model", extract.call_args.kwargs)
            client.client.close.assert_called_once()

    def test_cli_missing_credentials_or_input_returns_failure(self):
        with (
            patch("scripts.intelligence.cli.load_dotenv"),
            patch.dict(os.environ, {}, clear=True),
        ):
            self.assertEqual(main(self.article_path()), 1)
            self.assertEqual(main(Path("/does-not-exist/article.json")), 1)


if __name__ == "__main__":
    unittest.main()
