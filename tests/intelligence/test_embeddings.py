import json
import unittest
from typing import Any, cast

import httpx
from openai import OpenAI

from scripts.intelligence.embeddings import (
    Embedder,
    EmbeddingError,
    SimilaritySettings,
    embedding_texts,
    facts_statement,
    rank_candidates,
)
from scripts.intelligence.models import IntelligenceItem
from tests.intelligence.test_intelligence_unit import FACTS, valid_intelligence


def item(**overrides) -> IntelligenceItem:
    return IntelligenceItem(**valid_intelligence(**overrides))


class EmbeddingTextTests(unittest.TestCase):
    def test_facts_statement_is_compact_and_complete(self):
        statement = facts_statement(
            item(
                identifying_facts=FACTS,
                geography=[
                    {
                        "raw_extracted": {
                            "city": "Portland",
                            "state": "OR",
                            "country_code": "US",
                        }
                    },
                    {"raw_extracted": {"region": "Midwest"}},
                ],
            )
        )
        self.assertEqual(
            statement,
            "People: Jordan Smith (also coach_j), defendant. "
            "Organizations: Portland Police Bureau, investigating agency; "
            "Lincoln High School, employer. "
            "Dates: 2025-03-04 arrest; 2025-03 charge. "
            "Identifiers: case number 25CR12345, Multnomah County Circuit Court. "
            "Locations: Portland, OR, US; Midwest.",
        )

    def test_missing_sections_are_left_out(self):
        statement = facts_statement(
            item(
                identifying_facts={
                    "identifiers": [
                        {
                            "type": "bill number",
                            "value": "SB 1234",
                            "jurisdiction": None,
                        }
                    ],
                }
            )
        )
        self.assertEqual(statement, "Identifiers: bill number SB 1234.")

    def test_kinds_without_content_are_not_embedded(self):
        texts = embedding_texts(item())
        self.assertEqual(set(texts), {"title", "summary"})
        self.assertEqual(texts["title"], "Investigation reported")
        self.assertIn("facts", embedding_texts(item(identifying_facts=FACTS)))


class EmbedderTests(unittest.TestCase):
    def setUp(self):
        self.requests = []

    def embedder(self, respond, dimensions=3):
        def handler(request):
            self.requests.append(json.loads(request.content))
            return respond(self.requests[-1])

        http = self.enterContext(httpx.Client(transport=httpx.MockTransport(handler)))
        client = OpenAI(
            api_key="test-placeholder", http_client=cast(Any, http), max_retries=0
        )
        return Embedder(client, model="test/embedding-model", dimensions=dimensions)

    @staticmethod
    def vectors(*vectors, order=None):
        order = order or range(len(vectors))
        return lambda request: httpx.Response(
            200,
            json={
                "object": "list",
                "model": "test/embedding-model",
                "data": [
                    {"object": "embedding", "index": index, "embedding": vectors[index]}
                    for index in order
                ],
                "usage": {"prompt_tokens": 1, "total_tokens": 1},
            },
        )

    def test_all_kinds_are_embedded_in_one_request_in_order(self):
        # The provider may return entries out of order; index decides placement.
        embedder = self.embedder(
            self.vectors([1, 0, 0], [0, 1, 0], [0, 0, 1], order=[2, 0, 1])
        )
        result = embedder.embed_intelligence(item(identifying_facts=FACTS))
        self.assertEqual(len(self.requests), 1)
        request = self.requests[0]
        self.assertEqual(request["model"], "test/embedding-model")
        self.assertEqual(request["dimensions"], 3)
        self.assertEqual(request["input"], list(result.texts.values()))
        self.assertEqual(
            result.vectors,
            {
                "title": [1, 0, 0],
                "summary": [0, 1, 0],
                "facts": [0, 0, 1],
            },
        )

    def test_invalid_responses_fail_clearly(self):
        def non_finite(request):
            # NaN is not standard JSON, so the body is written by hand.
            return httpx.Response(
                200,
                content=(
                    b'{"object":"list","model":"m","data":['
                    b'{"object":"embedding","index":0,"embedding":[1,0,NaN]},'
                    b'{"object":"embedding","index":1,"embedding":[0,1,0]}]}'
                ),
            )

        cases = {
            "wrong count": self.vectors([1, 0, 0]),
            "wrong dimensions": self.vectors([1, 0], [0, 1]),
            "non-finite": non_finite,
        }
        for name, respond in cases.items():
            with self.subTest(name), self.assertRaises(EmbeddingError):
                self.embedder(respond).embed_texts(["a", "b"])

    def test_provider_errors_are_reported_without_details(self):
        embedder = self.embedder(
            lambda request: httpx.Response(
                429,
                json={"error": {"message": "Rate limited", "code": 429}},
            )
        )
        with self.assertRaisesRegex(EmbeddingError, "rate limit"):
            embedder.embed_texts(["a"])

    def test_no_texts_make_no_request(self):
        self.assertEqual(self.embedder(self.vectors()).embed_texts([]), [])
        self.assertEqual(self.requests, [])


class RankCandidatesTests(unittest.TestCase):
    def test_scores_are_grouped_per_item_and_ranked_by_best_kind(self):
        ranked = rank_candidates(
            [
                ("title", "a", 0.62),
                ("summary", "a", 0.55),
                ("facts", "b", 0.91),
                ("title", "c", 0.30),
            ],
            SimilaritySettings(min_similarity=0.5),
        )
        self.assertEqual([candidate.item_id for candidate in ranked], ["b", "a"])
        self.assertEqual(ranked[1].scores, {"title": 0.62, "summary": 0.55})
        self.assertEqual(ranked[1].similarity, 0.62)

    def test_one_strong_kind_is_enough(self):
        # A shared case number can surface an item whose headline differs.
        ranked = rank_candidates(
            [("title", "a", 0.2), ("facts", "a", 0.8)],
            SimilaritySettings(min_similarity=0.5),
        )
        self.assertEqual([candidate.item_id for candidate in ranked], ["a"])

    def test_ties_prefer_items_matching_more_kinds_and_list_is_capped(self):
        matches = [
            ("title", "one-kind", 0.7),
            ("title", "two-kinds", 0.7),
            ("summary", "two-kinds", 0.6),
        ]
        matches += [("title", f"extra-{n}", 0.5) for n in range(5)]
        ranked = rank_candidates(
            matches, SimilaritySettings(min_similarity=0.4, max_candidates=3)
        )
        self.assertEqual(
            [candidate.item_id for candidate in ranked][:2], ["two-kinds", "one-kind"]
        )
        self.assertEqual(len(ranked), 3)

    def test_candidate_scores_serialize_for_storage(self):
        [candidate] = rank_candidates([("facts", "a", 0.876543)], SimilaritySettings())
        self.assertEqual(
            candidate.to_dict(),
            {
                "item_id": "a",
                "similarity": 0.8765,
                "scores": {"facts": 0.8765},
            },
        )
        json.dumps(candidate.to_dict())

    def test_settings_are_validated(self):
        for options in (
            {"top_k_per_kind": 0},
            {"max_candidates": 0},
            {"min_similarity": 1.5},
        ):
            with self.subTest(options=options), self.assertRaises(ValueError):
                SimilaritySettings(**options)


if __name__ == "__main__":
    unittest.main()
