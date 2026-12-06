import os
import unittest
from unittest.mock import patch

from fastapi import HTTPException

from app.feature_flags import (
    FEATURE_ENV_VARS,
    FeatureFlagConfigurationError,
    feature_enabled,
    feature_flags,
    require_feature,
)


class FeatureFlagTests(unittest.TestCase):
    def test_all_new_features_default_to_disabled(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertEqual(feature_flags(), {name: False for name in FEATURE_ENV_VARS})

    def test_feature_flag_accepts_explicit_boolean_values(self):
        with patch.dict(os.environ, {"FEATURE_AI_CHAT": "true"}):
            self.assertTrue(feature_enabled("ai_chat"))
        with patch.dict(os.environ, {"FEATURE_AI_CHAT": "off"}):
            self.assertFalse(feature_enabled("ai_chat"))

    def test_invalid_configuration_fails_explicitly(self):
        with patch.dict(os.environ, {"FEATURE_AI_CHAT": "sometimes"}):
            with self.assertRaises(FeatureFlagConfigurationError):
                feature_enabled("ai_chat")

    def test_disabled_feature_rejects_access(self):
        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaises(HTTPException) as raised:
                require_feature("medical_reports")
        self.assertEqual(raised.exception.status_code, 404)

    def test_advanced_security_flag_is_allowlisted_and_disabled_by_default(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertFalse(feature_enabled("advanced_security"))


if __name__ == "__main__":
    unittest.main()
