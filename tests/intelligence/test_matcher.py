import json
import unittest
from datetime import datetime, timezone
from typing import Any, cast
from unittest.mock import Mock, patch

import httpx
import instructor
from openai import OpenAI
from pydantic import HttpUrl

from scripts.intelligence.matcher import (
    MATCH_PROMPT,
    NO_CANDIDATES,
    CandidateItem,
    MatchError,
    classify_match,
)
from scripts.intelligence.models import ExtractionResult, IntelligenceItem
from scripts.models import Article
from tests.intelligence.test_intelligence_unit import FACTS, valid_intelligence


def extraction(**overrides) -> ExtractionResult:
    return ExtractionResult(
        relevance="relevant",
        relevance_reason="Reports a child-protection case.",
        article=Article(
            url=HttpUrl("https://example.com/coach-convicted"),
            article_text="A former coach was convicted.",
            published_at=datetime(2025, 9, 2, tzinfo=timezone.utc),
        ),
        intelligence=IntelligenceItem(
            **valid_intelligence(
                identifying_facts=FACTS,
                geography=[
                    {
                        "raw_extracted": {
                            "city": "Portland",
                            "state": "OR",
                            "country_code": "US",
                        }
                    }
                ],
                **overrides,
            )
        ),
    )


CANDIDATES = [
    CandidateItem(
        "item-arrest",
        "Coach arrested",
        "A coach was arrested.",
        "Details.",
        FACTS,
        "2025-03-05",
        ["Portland, OR, US"],
    ),
    CandidateItem(
        "item-other",
        "Different coach charged",
        "Another case.",
        None,
        None,
        None,
        [],
    ),
]


def decision(decision, candidate=None, reasoning="Same defendant and case number."):
    return {
        "reasoning": reasoning,
        "decision": decision,
        "matched_candidate": candidate,
    }


class ClassifyMatchTests(unittest.TestCase):
    def setUp(self):
        self.requests = []

    def client(self, *outputs, status=200):
        def respond(request):
            self.requests.append(json.loads(request.content))
            if status != 200:
                return httpx.Response(
                    status, json={"error": {"message": "Rate limited", "code": status}}
                )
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

    def classify(self, client, candidates=CANDIDATES):
        return classify_match(
            extraction(), candidates, client=client, model="test-model"
        )

    def test_no_candidates_returns_no_match_without_a_provider_call(self):
        client = Mock()
        self.assertEqual(classify_match(extraction(), [], client=client), NO_CANDIDATES)
        client.chat.completions.create.assert_not_called()

    def test_match_found_returns_the_candidates_item_id(self):
        result = self.classify(self.client(decision("match_found", "C1")))
        self.assertEqual(
            (result.decision, result.item_id, result.reasoning),
            ("match_found", "item-arrest", "Same defendant and case number."),
        )

    def test_uncertain_keeps_the_most_likely_candidate_when_given(self):
        result = self.classify(self.client(decision("uncertain", "C2")))
        self.assertEqual((result.decision, result.item_id), ("uncertain", "item-other"))
        result = self.classify(self.client(decision("uncertain")))
        self.assertEqual((result.decision, result.item_id), ("uncertain", None))

    def test_no_match_ignores_a_stray_label_without_retrying(self):
        result = self.classify(self.client(decision("no_match", "C1")))
        self.assertEqual((result.decision, result.item_id), ("no_match", None))
        self.assertEqual(len(self.requests), 1)

    def test_missing_or_unknown_labels_are_retried(self):
        for bad in (
            decision("match_found"),
            decision("match_found", "C9"),
            decision("uncertain", "item-arrest"),
        ):
            with self.subTest(bad=bad):
                self.requests.clear()
                result = self.classify(self.client(bad, decision("match_found", "C1")))
                self.assertEqual(result.item_id, "item-arrest")
                self.assertEqual(len(self.requests), 2)

    def test_persistent_invalid_output_fails_with_match_error(self):
        with self.assertRaisesRegex(MatchError, "failed validation"):
            self.classify(self.client(decision("match_found", "C9")))
        with self.assertRaisesRegex(MatchError, "failed validation"):
            self.classify(
                self.client(
                    {"decision": "maybe", "reasoning": "x", "matched_candidate": None}
                )
            )

    def test_provider_errors_fail_with_match_error(self):
        with patch("scripts.intelligence.extractor.time.sleep"), self.assertRaisesRegex(
            MatchError, "rate limit"
        ):
            self.classify(self.client(status=429))

    def test_request_shows_article_and_labelled_candidates(self):
        self.classify(self.client(decision("no_match")))
        request = self.requests[0]
        self.assertEqual(
            request["messages"][0]["content"].strip(), MATCH_PROMPT.strip()
        )
        self.assertEqual(request["temperature"], 0)
        self.assertEqual(request["max_tokens"], 1024)
        message = request["messages"][1]["content"]
        article_part, candidates_part = message.split("\n\nCandidate items:\n")
        article = json.loads(article_part.removeprefix("New article:\n"))
        candidates = json.loads(candidates_part)
        self.assertEqual(article["publication_date"], "2025-09-02")
        self.assertEqual(
            article["identifying_facts"]["identifiers"][0]["value"], "25CR12345"
        )
        self.assertEqual(article["locations"], ["Portland, OR, US"])
        self.assertEqual([c["label"] for c in candidates], ["C1", "C2"])
        self.assertEqual(candidates[0]["first_published"], "2025-03-05")
        # Internal IDs and similarity scores are not shown to the model.
        self.assertNotIn("item-arrest", message)
        self.assertNotIn("similarity", message)

    def test_schema_asks_for_reasoning_before_the_decision(self):
        self.classify(self.client(decision("no_match")))
        schema = self.requests[0]["response_format"]["json_schema"]["schema"]
        self.assertEqual(list(schema["properties"])[:2], ["reasoning", "decision"])
        self.assertEqual(
            set(schema["required"]), {"reasoning", "decision", "matched_candidate"}
        )


if __name__ == "__main__":
    unittest.main()
