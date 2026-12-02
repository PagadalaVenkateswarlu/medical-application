import os
import unittest
from unittest.mock import Mock, patch

from app.vertex_ai import VertexAIError, match_catalog_ids, match_catalog_request


class VertexAITests(unittest.TestCase):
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
                            {"text": '{"matched_ids":[7,999,true],"intent":"catalog"}'}
                        ]
                    }
                }
            ]
        }
        authorized_session.return_value.post.return_value = response
        default_credentials.return_value = (Mock(), None)

        with patch.dict(os.environ, {"GOOGLE_CLOUD_PROJECT": "test-project"}):
            matched = match_catalog_ids(
                "Sampl medicine",
                [{"id": 7, "name": "Sample medicine", "generic": "", "brand": ""}],
            )

        self.assertEqual(matched, {7})
        request = authorized_session.return_value.post.call_args
        self.assertIn("gemini-3.5-flash:generateContent", request.args[0])
        self.assertEqual(request.kwargs["timeout"], (3, 8))

    @patch("app.vertex_ai.AuthorizedSession")
    @patch("app.vertex_ai.google.auth.default")
    def test_returns_only_a_supported_nonmedical_chat_intent(
        self, default_credentials, authorized_session
    ):
        response = Mock(ok=True, status_code=200)
        response.json.return_value = {
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {"text": '{"matched_ids":[],"intent":"store_location"}'}
                        ]
                    }
                }
            ]
        }
        authorized_session.return_value.post.return_value = response
        default_credentials.return_value = (Mock(), None)

        with patch.dict(os.environ, {"GOOGLE_CLOUD_PROJECT": "test-project"}):
            matched, intent = match_catalog_request("Where are you located?", [])

        self.assertEqual(matched, set())
        self.assertEqual(intent, "store_location")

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
                match_catalog_ids("medicine", [{"id": 1, "name": "Medicine"}])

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
                match_catalog_ids("medicine", [{"id": 1, "name": "Medicine"}])
