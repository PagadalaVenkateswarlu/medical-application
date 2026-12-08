import os
import unittest
from unittest.mock import patch

from fastapi import HTTPException

from app.feature_flags import (
    FEATURE_ENV_VARS,
    FeatureFlagConfigurationError,
    feature_enabled,
    feature_flags,
    require_synthetic_test_identity,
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

    def test_mock_clinic_verification_cannot_be_enabled_outside_development(self):
        with patch.dict(
            os.environ,
            {"APP_ENV": "production", "FEATURE_CLINIC_VERIFICATION_MOCK": "true"},
            clear=True,
        ):
            self.assertFalse(feature_enabled("clinic_verification_mock"))
        with patch.dict(
            os.environ,
            {"APP_ENV": "development", "FEATURE_CLINIC_VERIFICATION_MOCK": "true"},
            clear=True,
        ):
            self.assertTrue(feature_enabled("clinic_verification_mock"))

    def test_synthetic_medical_features_are_disabled_in_production(self):
        with patch.dict(
            os.environ,
            {
                "APP_ENV": "production",
                "FEATURE_PRESCRIPTION_SCAN": "true",
                "FEATURE_CLINIC_VERIFICATION_MOCK": "true",
                "ALLOW_SYNTHETIC_DATA": "true",
                "SYNTHETIC_TEST_USER_IDS": "test-user-1",
            },
            clear=True,
        ):
            self.assertFalse(feature_enabled("prescription_scan"))
            self.assertFalse(feature_enabled("clinic_verification_mock"))

    def test_synthetic_staging_requires_explicit_flag_and_test_user_ids(self):
        with patch.dict(
            os.environ,
            {
                "APP_ENV": "staging",
                "FEATURE_PRESCRIPTION_SCAN": "true",
                "FEATURE_CLINIC_VERIFICATION_MOCK": "true",
                "ALLOW_SYNTHETIC_DATA": "true",
                "SYNTHETIC_TEST_USER_IDS": "test-owner,test-customer",
            },
            clear=True,
        ):
            self.assertTrue(feature_enabled("prescription_scan"))
            self.assertTrue(feature_enabled("clinic_verification_mock"))
            require_synthetic_test_identity(
                type("TestUser", (), {"uid": "test-customer", "actor_uid": "test-customer"})()
            )
            with self.assertRaises(HTTPException) as raised:
                require_synthetic_test_identity(
                    type("OtherUser", (), {"uid": "real-user", "actor_uid": "real-user"})()
                )
            self.assertEqual(raised.exception.status_code, 403)

    def test_staging_synthetic_features_fail_closed_without_test_user_allowlist(self):
        with patch.dict(
            os.environ,
            {
                "APP_ENV": "staging",
                "FEATURE_PRESCRIPTION_SCAN": "true",
                "ALLOW_SYNTHETIC_DATA": "true",
                "SYNTHETIC_TEST_USER_IDS": "__REQUIRED_SYNTHETIC_TEST_USER_IDS__",
            },
            clear=True,
        ):
            self.assertFalse(feature_enabled("prescription_scan"))


if __name__ == "__main__":
    unittest.main()
