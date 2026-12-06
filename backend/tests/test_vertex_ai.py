import os
import unittest
from unittest.mock import Mock, patch

from app.vertex_ai import (
    MAX_AI_MATCH_CANDIDATES,
    VertexAIError,
    match_catalog_ids,
    retrieve_catalog_candidates,
)


class VertexAITests(unittest.TestCase):
    def test_retrieves_spelling_close_candidates_and_strips_unmatched_text(self):
        safe_query, candidates = retrieve_catalog_candidates(
            "I need Paracetmol 500 mg for fever",
            [
                {
                    "id": 7,
                    "name": "Paracetamol 500 mg tablet",
                    "generic": "Paracetamol",
                    "brand": "Calpol",
                },
                {
                    "id": 8,
                    "name": "Paracetamol 650 mg tablet",
                    "generic": "Paracetamol",
                    "brand": "Calpol",
                },
                {
                    "id": 9,
                    "name": "Amoxicillin 500 mg capsule",
                    "generic": "Amoxicillin",
                    "brand": "",
                },
            ],
        )

        self.assertEqual(safe_query, "Paracetmol 500 mg")
        self.assertEqual([item["id"] for item in candidates], [7])

    def test_rejects_different_strength_forms_and_unlisted_synonyms(self):
        for query, candidate in (
            (
                "Dolo 650 mg tablet",
                {
                    "id": 1,
                    "name": "Dolo 500 mg tablet",
                    "generic": "Paracetamol",
                    "brand": "Dolo",
                },
            ),
            (
                "Dolo 650 mg syrup",
                {
                    "id": 2,
                    "name": "Dolo 650 mg tablet",
                    "generic": "Paracetamol",
                    "brand": "Dolo",
                },
            ),
            (
                "Acetaminophen",
                {
                    "id": 3,
                    "name": "Paracetamol 500 mg tablet",
                    "generic": "Paracetamol",
                    "brand": "Dolo",
                },
            ),
        ):
            with self.subTest(query=query):
                safe_query, candidates = retrieve_catalog_candidates(query, [candidate])
                self.assertEqual(safe_query, "")
                self.assertEqual(candidates, [])

    def test_caps_reranking_context_to_forty_listings(self):
        all_candidates = [
            {
                "id": candidate_id,
                "name": "Paracetamol 500 mg tablet",
                "generic": "Paracetamol",
                "brand": "",
            }
            for candidate_id in range(MAX_AI_MATCH_CANDIDATES + 10)
        ]

        safe_query, candidates = retrieve_catalog_candidates(
            "Paracetamol 500 mg",
            all_candidates,
        )

        self.assertEqual(safe_query, "Paracetamol 500 mg")
        self.assertEqual(len(candidates), MAX_AI_MATCH_CANDIDATES)

    @patch("app.vertex_ai.AuthorizedSession")
    @patch("app.vertex_ai.google.auth.default")
    def test_returns_only_integer_ids_from_the_supplied_catalog(
        self, default_credentials, authorized_session
    ):
        response = Mock(ok=True, status_code=200)
        response.json.return_value = {
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {"text": '{"matched_ids":[7,999,true]}'}
                        ]
                    }
                }
            ]
        }
        authorized_session.return_value.post.return_value = response
        default_credentials.return_value = (Mock(), None)
        candidates = [
            {"id": 7, "name": "Sample medicine", "generic": "", "brand": ""}
        ]

        with patch.dict(os.environ, {"GOOGLE_CLOUD_PROJECT": "test-project"}):
            matched = match_catalog_ids("Sampl", candidates)

        self.assertEqual(matched, {7})
        request = authorized_session.return_value.post.call_args
        self.assertIn("gemini-3.5-flash:generateContent", request.args[0])
        self.assertEqual(request.kwargs["timeout"], (3, 8))
        payload = request.kwargs["json"]
        self.assertEqual(payload["generationConfig"]["responseSchema"]["required"], ["matched_ids"])
        self.assertIn("Do not use synonyms", payload["systemInstruction"]["parts"][0]["text"])
        self.assertIn('"query":"Sampl"', payload["contents"][0]["parts"][0]["text"])

    @patch("app.vertex_ai.google.auth.default")
    def test_skips_vertex_when_there_are_no_retrieved_candidates(self, default_credentials):
        self.assertEqual(match_catalog_ids("fever", []), set())
        default_credentials.assert_not_called()

    def test_rejects_missing_project_configuration(self):
        with patch.dict(os.environ, {"GOOGLE_CLOUD_PROJECT": ""}):
            with self.assertRaises(VertexAIError):
                match_catalog_ids("medicine", [{"id": 1, "name": "Medicine"}])

    @patch("app.vertex_ai.AuthorizedSession")
    @patch("app.vertex_ai.google.auth.default")
    def test_surfaces_vertex_service_failures(
        self, default_credentials, authorized_session
    ):
        response = Mock(ok=False, status_code=429)
        authorized_session.return_value.post.return_value = response
        default_credentials.return_value = (Mock(), None)

        with patch.dict(os.environ, {"GOOGLE_CLOUD_PROJECT": "test-project"}):
            with self.assertRaisesRegex(VertexAIError, "HTTP 429"):
                match_catalog_ids(
                    "medicine",
                    [{"id": 1, "name": "Medicine", "generic": "", "brand": ""}],
                )

    @patch("app.vertex_ai.AuthorizedSession")
    @patch("app.vertex_ai.google.auth.default")
    def test_rejects_malformed_model_responses(
        self, default_credentials, authorized_session
    ):
        response = Mock(ok=True, status_code=200)
        response.json.return_value = {"candidates": []}
        authorized_session.return_value.post.return_value = response
        default_credentials.return_value = (Mock(), None)

        with patch.dict(os.environ, {"GOOGLE_CLOUD_PROJECT": "test-project"}):
            with self.assertRaisesRegex(VertexAIError, "valid catalog match"):
                match_catalog_ids(
                    "medicine",
                    [{"id": 1, "name": "Medicine", "generic": "", "brand": ""}],
                )


if __name__ == "__main__":
    unittest.main()
