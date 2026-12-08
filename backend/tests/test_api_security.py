import asyncio
import base64
import os
import unittest
from types import SimpleNamespace
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from unittest.mock import Mock, patch

os.environ.setdefault(
    "DATABASE_URL", "postgresql+psycopg://test:test@localhost:5432/medicine"
)
os.environ.setdefault("GOOGLE_CLOUD_PROJECT", "test-project")
os.environ.setdefault("APP_ENV", "test")

from fastapi import HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import ValidationError

from app.auth import AuthenticatedUser, _local_development_user, get_current_user, get_verified_user, require_customer, require_owner, require_platform_admin
from app.database import get_customer_db, get_platform_admin_db, get_tenant_db
from app.main import (
    CustomerChatInput,
    ClinicVerificationApplicationInput,
    ClinicVerificationReviewInput,
    PublicCatalogSearchInput,
    CustomerRequestInput,
    NearbyCatalogSearchInput,
    MedicineLabelInformationInput,
    MedicineRecallInput,
    MedicineRecallStatusInput,
    OrderStatusInput,
    PrescriptionReviewDecisionInput,
    PrivacySettingsInput,
    PublicOrderInput,
    PublicMedicineSuggestionsInput,
    StaffInvitationInput,
    StaffPermissionsInput,
    SourcingOrderInput,
    StorefrontSettingsInput,
    TransactionInput,
    _build_order_bill,
    _jsonable_order,
    _jsonable_medicine,
    _public_label_information,
    _reject_sensitive_workspace_fields,
    _is_medical_advice_request,
    _is_medical_advice_request,
    _rank_public_medicine_suggestions,
    _store_support_intent,
    get_public_catalog,
    get_nearby_public_catalog,
    send_customer_chat,
    _haversine_km,
    get_store_order_screenshot,
    _store_chat_bot_reply,
    _staff_workspace_data,
    _send_staff_invitation,
    require_staff_permission,
    _validate_order_transition,
    app,
    create_public_order,
    disable_api_response_caching,
    suggest_public_medicines,
    record_transaction,
    set_medicine_recall_status,
    submit_clinic_verification_application,
    review_clinic_verification_application,
    invite_staff,
    update_staff_permissions,
)


class ApiSecurityTests(unittest.TestCase):
    def test_medicine_label_summaries_require_https_and_pharmacist_review(self):
        information = {
            "uses": "Use text from the official insert.",
            "precautions": "Precautions from the official insert.",
            "side_effects": "Effects from the official insert.",
            "source_title": "Manufacturer package insert",
            "source_url": "https://manufacturer.example/insert.pdf",
            "reviewer_name": "Responsible pharmacist",
            "pharmacist_review_confirmed": True,
        }
        validated = MedicineLabelInformationInput(**information)
        self.assertEqual(validated.source_url, information["source_url"])

        with self.assertRaises(ValidationError):
            MedicineLabelInformationInput(**{**information, "source_url": "http://example.test/insert"})
        with self.assertRaises(ValidationError):
            MedicineLabelInformationInput(**{**information, "pharmacist_review_confirmed": False})

    def test_public_label_information_omits_reviewer_identity_and_unreviewed_content(self):
        information = {
            "uses": "Use text",
            "precautions": "Precautions",
            "side_effects": "Effects",
            "source_title": "Package insert",
            "source_url": "https://manufacturer.example/insert.pdf",
            "reviewer_name": "Private reviewer name",
            "reviewed_at": "2026-12-05T00:00:00+00:00",
        }
        public = _public_label_information(information)
        self.assertEqual(public["source_url"], information["source_url"])
        self.assertNotIn("reviewer_name", public)
        self.assertIsNone(_public_label_information({**information, "reviewed_at": None}))
        self.assertIsNone(
            _public_label_information(
                {**information, "source_url": "http://manufacturer.example/insert.pdf"}
            )
        )

    def test_requires_bearer_token(self):
        with self.assertRaises(HTTPException) as raised:
            get_current_user(None)
        self.assertEqual(raised.exception.status_code, 401)

    def test_local_development_sessions_require_both_explicit_gates_and_preserve_roles(self):
        owner_credentials = HTTPAuthorizationCredentials(
            scheme="Bearer", credentials="local-dev-owner-session"
        )
        staff_credentials = HTTPAuthorizationCredentials(
            scheme="Bearer", credentials="local-dev-staff-session"
        )
        customer_credentials = HTTPAuthorizationCredentials(
            scheme="Bearer", credentials="local-dev-customer-session"
        )
        with patch.dict(
            os.environ, {"APP_ENV": "development", "DEV_AUTH_BYPASS": "true"}
        ):
            owner = get_current_user(owner_credentials)
            staff = get_current_user(staff_credentials)
            customer = get_current_user(customer_credentials)

        self.assertEqual(owner.role, "owner")
        self.assertEqual(owner.uid, "local-dev-store-owner")
        self.assertIs(require_owner(owner), owner)
        self.assertEqual(staff.role, "staff")
        self.assertEqual(staff.uid, owner.uid)
        self.assertEqual(staff.actor_uid, "local-dev-sales-staff")
        self.assertEqual(customer.role, "customer")
        self.assertEqual(customer.uid, "local-dev-customer")
        self.assertIs(require_customer(customer), customer)
        with self.assertRaises(HTTPException) as raised:
            require_owner(customer)
        self.assertEqual(raised.exception.status_code, 403)

    @patch("app.auth.verify_id_token", side_effect=ValueError("Invalid local token"))
    def test_local_development_sessions_are_rejected_without_both_gates(self, verify):
        credentials = [
            HTTPAuthorizationCredentials(scheme="Bearer", credentials="local-dev-owner-session"),
            HTTPAuthorizationCredentials(scheme="Bearer", credentials="local-dev-staff-session"),
        ]
        for environment in (
            {"APP_ENV": "production", "DEV_AUTH_BYPASS": "true"},
            {"APP_ENV": "development", "DEV_AUTH_BYPASS": "false"},
        ):
            for credential in credentials:
                with self.subTest(environment=environment, token=credential.credentials):
                    with patch.dict(os.environ, environment):
                        with self.assertRaises(HTTPException) as raised:
                            get_current_user(credential)
                    self.assertEqual(raised.exception.status_code, 401)
        self.assertEqual(verify.call_count, 4)

    @patch("app.auth.verify_id_token", side_effect=RuntimeError("ADC is unavailable"))
    def test_logs_identity_verification_failure_without_changing_response(self, verify):
        credentials = HTTPAuthorizationCredentials(
            scheme="Bearer", credentials="test-token"
        )
        with self.assertLogs("app.auth", level="ERROR") as captured:
            with self.assertRaises(HTTPException) as raised:
                get_current_user(credentials)

        self.assertEqual(raised.exception.status_code, 503)
        self.assertIn("Identity token verification failed.", captured.output[0])

    @patch("app.auth.verify_id_token")
    def test_rejects_unverified_email(self, verify):
        verify.return_value = {
            "uid": "store-1",
            "email": "owner@example.test",
            "email_verified": False,
        }
        credentials = HTTPAuthorizationCredentials(
            scheme="Bearer", credentials="test-token"
        )
        with self.assertRaises(HTTPException) as raised:
            get_current_user(credentials)
        self.assertEqual(raised.exception.status_code, 403)

    @patch("app.auth.verify_id_token")
    def test_accepts_verified_password_sign_in_without_mfa(self, verify):
        verify.return_value = {
            "uid": "store-1",
            "email": "owner@example.test",
            "name": "Store owner",
            "email_verified": True,
            "firebase": {"sign_in_provider": "password"},
        }
        credentials = HTTPAuthorizationCredentials(
            scheme="Bearer", credentials="test-token"
        )
        user = get_current_user(credentials)
        self.assertEqual(user.uid, "store-1")
        self.assertEqual(user.name, "Store owner")
        self.assertEqual(user.role, "owner")
        self.assertEqual(user.actor_uid, "store-1")

    @patch("app.auth.verify_id_token")
    def test_platform_admin_claim_requires_mfa_and_maps_to_separate_role(self, verify):
        credentials = HTTPAuthorizationCredentials(
            scheme="Bearer", credentials="admin-token"
        )
        verify.return_value = {
            "uid": "admin-1",
            "email": "admin@example.test",
            "email_verified": True,
            "platform_admin": True,
            "firebase": {"sign_in_second_factor": "phone"},
        }

        user = get_current_user(credentials)

        self.assertEqual(user.role, "platform_admin")
        self.assertEqual(user.uid, "admin-1")
        self.assertIs(require_platform_admin(user), user)

        verify.return_value["firebase"] = {"sign_in_provider": "password"}
        with self.assertRaises(HTTPException) as raised:
            get_current_user(credentials)
        self.assertEqual(raised.exception.status_code, 403)
        self.assertIn("Multi-factor authentication", raised.exception.detail)

    def test_non_admin_cannot_satisfy_platform_admin_dependency(self):
        user = AuthenticatedUser(
            uid="customer-1",
            email="customer@example.test",
            name=None,
            role="customer",
        )
        with self.assertRaises(HTTPException) as raised:
            require_platform_admin(user)
        self.assertEqual(raised.exception.status_code, 403)

    def test_platform_admin_database_context_is_transaction_local_and_separate(self):
        admin = AuthenticatedUser(
            uid="admin-1",
            email="admin@example.test",
            name=None,
            actor_uid="admin-1",
            role="platform_admin",
        )
        session = Mock()

        result = get_platform_admin_db(admin, session)

        self.assertIs(result, session)
        statement = str(session.execute.call_args.args[0])
        self.assertIn("app.platform_admin", statement)
        self.assertNotIn("app.user_id", statement)

        with self.assertRaises(RuntimeError):
            get_platform_admin_db(
                AuthenticatedUser(
                    uid="store-1",
                    email="owner@example.test",
                    name=None,
                    role="owner",
                ),
                Mock(),
            )

    def test_synthetic_platform_admin_requires_both_backend_development_gates(self):
        with patch.dict(
            os.environ,
            {"APP_ENV": "development", "DEV_AUTH_BYPASS": "true"},
        ):
            local_admin = _local_development_user("local-dev-platform-admin-session")
            self.assertIsNotNone(local_admin)
            self.assertEqual(local_admin.role, "platform_admin")

        with patch.dict(
            os.environ,
            {"APP_ENV": "production", "DEV_AUTH_BYPASS": "true"},
        ):
            self.assertIsNone(
                _local_development_user("local-dev-platform-admin-session")
            )

    def test_recall_input_requires_https_source_and_normalizes_country_code(self):
        recall = MedicineRecallInput(
            country_code="in",
            medicine_name="  Synthetic tablet ",
            recall_reason="  Synthetic test reason ",
            source_title="Synthetic source",
            source_url="https://example.test/recall",
        )
        self.assertEqual(recall.country_code, "IN")
        self.assertEqual(recall.medicine_name, "Synthetic tablet")
        self.assertEqual(recall.recall_reason, "Synthetic test reason")

        for unsafe_url in ("http://example.test/recall", "https://user:pass@example.test/recall"):
            with self.subTest(source_url=unsafe_url):
                with self.assertRaises(ValidationError):
                    MedicineRecallInput(
                        medicine_name="Synthetic tablet",
                        recall_reason="Synthetic test reason",
                        source_title="Synthetic source",
                        source_url=unsafe_url,
                    )

        with self.assertRaises(ValidationError):
            MedicineRecallInput(
                country_code="IND",
                medicine_name="Synthetic tablet",
                recall_reason="Synthetic test reason",
                source_title="Synthetic source",
                source_url="https://example.test/recall",
            )

    def test_recall_status_change_writes_audit_event(self):
        admin = AuthenticatedUser(
            uid="admin-1",
            email="admin@example.test",
            name=None,
            actor_uid="admin-1",
            role="platform_admin",
        )
        recall = SimpleNamespace(
            id=17,
            country_code="IN",
            medicine_name="Synthetic tablet",
            manufacturer=None,
            batch_number=None,
            recall_reason="Synthetic test reason",
            source_title="Synthetic source",
            source_url="https://example.test/recall",
            effective_date=None,
            is_active=True,
            created_by="admin-1",
            created_at=datetime.now(timezone.utc),
            updated_at=None,
        )
        db = Mock()
        db.get.return_value = recall

        with patch("app.main.require_feature"):
            result = set_medicine_recall_status(
                17,
                MedicineRecallStatusInput(is_active=False),
                admin,
                db,
            )

        self.assertFalse(recall.is_active)
        self.assertFalse(result["is_active"])
        audit_event = next(
            call.args[0]
            for call in db.add.call_args_list
            if hasattr(call.args[0], "action")
        )
        self.assertEqual(audit_event.recall_id, 17)
        self.assertEqual(audit_event.actor_uid, "admin-1")
        self.assertEqual(audit_event.action, "deactivated")
        self.assertEqual(audit_event.details, {"was_active": True, "is_active": False})
        db.commit.assert_called_once()

    def test_clinic_verification_input_accepts_metadata_only_and_rejects_file_bytes(self):
        body = ClinicVerificationApplicationInput(
            business_type="pharmacy",
            legal_name="  Synthetic Pharmacy ",
            license_number="  LIC-123 ",
            license_expires_on=date.today(),
            document_media_type="application/pdf",
            document_size_bytes=1024,
        )
        self.assertEqual(body.legal_name, "Synthetic Pharmacy")
        self.assertEqual(body.license_number, "LIC-123")

        with self.assertRaises(ValidationError):
            ClinicVerificationApplicationInput(
                business_type="pharmacy",
                legal_name="Synthetic Pharmacy",
                license_number="LIC-123",
                license_expires_on=date.today(),
                document_media_type="application/pdf",
                document_size_bytes=1024,
                document_bytes=b"not accepted",
            )
        with self.assertRaises(ValidationError):
            ClinicVerificationApplicationInput(
                business_type="pharmacy",
                legal_name="Synthetic Pharmacy",
                license_number="LIC-123",
                license_expires_on=date.today(),
                document_media_type="application/pdf",
                document_size_bytes=10 * 1024 * 1024 + 1,
            )
        with self.assertRaises(ValidationError):
            ClinicVerificationReviewInput(status="mock_rejected")

    def test_clinic_verification_submission_stores_only_metadata_and_audits(self):
        owner = AuthenticatedUser(
            uid="store-1",
            email="owner@example.test",
            name=None,
            actor_uid="owner-1",
            role="owner",
        )
        body = ClinicVerificationApplicationInput(
            business_type="clinic",
            legal_name="Synthetic Clinic",
            license_number="CLINIC-123",
            license_expires_on=date.today(),
            document_media_type="image/png",
            document_size_bytes=5000,
        )
        db = Mock()
        db.get.return_value = None

        with patch.dict(os.environ, {"APP_ENV": "development"}), patch(
            "app.main.APP_ENV", "development"
        ), patch("app.main.require_feature"):
            result = submit_clinic_verification_application(body, owner, db)

        application = db.add.call_args_list[0].args[0]
        audit_event = db.add.call_args_list[1].args[0]
        self.assertEqual(application.store_id, owner.uid)
        self.assertEqual(application.status, "submitted")
        self.assertTrue(application.is_mock)
        self.assertEqual(application.document_size_bytes, 5000)
        self.assertFalse(hasattr(application, "document_bytes"))
        self.assertEqual(audit_event.action, "submitted")
        self.assertEqual(audit_event.actor_uid, "owner-1")
        self.assertTrue(result["is_mock"])
        self.assertEqual(result["application"]["status"], "submitted")
        db.commit.assert_called_once()

    def test_clinic_verification_submission_rejects_duplicate_pending_application(self):
        owner = AuthenticatedUser(
            uid="store-1",
            email="owner@example.test",
            name=None,
            role="owner",
        )
        db = Mock()
        db.get.return_value = SimpleNamespace(status="submitted")
        body = ClinicVerificationApplicationInput(
            business_type="pharmacy",
            legal_name="Synthetic Pharmacy",
            license_number="LIC-123",
            license_expires_on=date.today(),
            document_media_type="application/pdf",
            document_size_bytes=1024,
        )

        with patch.dict(os.environ, {"APP_ENV": "development"}), patch(
            "app.main.APP_ENV", "development"
        ), patch("app.main.require_feature"):
            with self.assertRaises(HTTPException) as raised:
                submit_clinic_verification_application(body, owner, db)

        self.assertEqual(raised.exception.status_code, 409)
        db.commit.assert_not_called()

    def test_clinic_verification_review_rejects_expired_license_and_audits_valid_mock_decision(self):
        admin = AuthenticatedUser(
            uid="admin-1",
            email="admin@example.test",
            name=None,
            actor_uid="admin-1",
            role="platform_admin",
        )
        application = SimpleNamespace(
            store_id="store-1",
            business_type="pharmacy",
            legal_name="Synthetic Pharmacy",
            license_number="LIC-123",
            license_expires_on=date.today(),
            document_media_type="application/pdf",
            document_size_bytes=1024,
            mock_document_ref="mock-ref",
            status="submitted",
            review_note=None,
            reviewed_by=None,
            submitted_at=datetime.now(timezone.utc),
            reviewed_at=None,
        )
        db = Mock()
        db.get.return_value = application

        with patch.dict(os.environ, {"APP_ENV": "development"}), patch(
            "app.main.APP_ENV", "development"
        ), patch("app.main.require_feature"):
            result = review_clinic_verification_application(
                "store-1",
                ClinicVerificationReviewInput(status="mock_approved"),
                admin,
                db,
            )

        self.assertTrue(result["is_mock"])
        self.assertEqual(application.status, "mock_approved")
        audit_event = next(
            call.args[0]
            for call in db.add.call_args_list
            if hasattr(call.args[0], "action")
        )
        self.assertEqual(audit_event.action, "mock_approved")
        self.assertEqual(audit_event.actor_uid, "admin-1")
        db.commit.assert_called_once()

        application.status = "submitted"
        application.license_expires_on = date.today() - timedelta(days=1)
        db.reset_mock()
        with patch.dict(os.environ, {"APP_ENV": "development"}), patch(
            "app.main.APP_ENV", "development"
        ), patch("app.main.require_feature"):
            with self.assertRaises(HTTPException) as raised:
                review_clinic_verification_application(
                    "store-1",
                    ClinicVerificationReviewInput(status="mock_approved"),
                    admin,
                    db,
                )
        self.assertEqual(raised.exception.status_code, 422)
        self.assertEqual(application.status, "submitted")
        db.commit.assert_not_called()

    @patch("app.auth.verify_id_token")
    def test_mfa_can_be_required_for_privileged_roles_when_enabled(self, verify):
        verify.return_value = {
            "uid": "store-1",
            "email": "owner@example.test",
            "email_verified": True,
            "firebase": {"sign_in_provider": "password"},
        }
        credentials = HTTPAuthorizationCredentials(
            scheme="Bearer", credentials="test-token"
        )
        with patch.dict(
            os.environ,
            {
                "FEATURE_ADVANCED_SECURITY": "true",
                "ADVANCED_SECURITY_REQUIRE_MFA": "true",
                "ADVANCED_SECURITY_MFA_ROLES": "owner,staff",
            },
        ):
            with self.assertRaises(HTTPException) as raised:
                get_current_user(credentials)
        self.assertEqual(raised.exception.status_code, 403)

    @patch("app.auth.verify_id_token")
    def test_staff_claim_maps_to_store_and_preserves_actor(self, verify):
        verify.return_value = {
            "uid": "staff-1",
            "email": "staff@example.test",
            "email_verified": True,
            "store_role": "staff",
            "store_owner_id": "store-1",
        }
        credentials = HTTPAuthorizationCredentials(
            scheme="Bearer", credentials="test-token"
        )
        user = get_current_user(credentials)
        self.assertEqual(user.uid, "store-1")
        self.assertEqual(user.actor_uid, "staff-1")
        self.assertEqual(user.role, "staff")

    @patch("app.auth.verify_id_token")
    def test_customer_account_needs_verified_email_but_not_mfa(self, verify):
        verify.return_value = {
            "uid": "customer-1",
            "email": "customer@example.test",
            "email_verified": True,
            "store_role": "customer",
        }
        credentials = HTTPAuthorizationCredentials(
            scheme="Bearer", credentials="customer-token"
        )

        user = get_verified_user(credentials)

        self.assertEqual(user.role, "customer")
        self.assertEqual(user.uid, "customer-1")
        self.assertIs(require_customer(user), user)

    @patch("app.auth.verify_id_token")
    def test_rejects_unrecognized_store_role(self, verify):
        verify.return_value = {
            "uid": "staff-1",
            "email": "staff@example.test",
            "email_verified": True,
            "store_role": "admin",
        }
        credentials = HTTPAuthorizationCredentials(
            scheme="Bearer", credentials="test-token"
        )
        with self.assertRaises(HTTPException) as raised:
            get_current_user(credentials)
        self.assertEqual(raised.exception.status_code, 403)

    def test_staff_cannot_use_owner_only_services(self):
        user = AuthenticatedUser(
            uid="store-1",
            email="staff@example.test",
            name=None,
            actor_uid="staff-1",
            role="staff",
        )
        with self.assertRaises(HTTPException) as raised:
            require_owner(user)
        self.assertEqual(raised.exception.status_code, 403)

    def test_rejects_customer_and_health_fields_in_misc_collections(self):
        for field in ("phone", "customer_email", "diagnosis", "clinical_notes", "reason"):
            with self.subTest(field=field):
                with self.assertRaises(HTTPException) as raised:
                    _reject_sensitive_workspace_fields([{field: "sensitive"}])
                self.assertEqual(raised.exception.status_code, 422)

    def test_allows_product_only_notes(self):
        _reject_sensitive_workspace_fields(
            [{"name": "Example product", "company": "Manufacturer", "status": "To review"}]
        )

    def test_staff_workspace_excludes_transaction_history_and_owner_collections(self):
        data = {
            "medicines": [{"name": "Sample medicine"}],
            "sales": [{
                "reference": "SALE-1",
                "amount": 125,
                "customer": "Customer",
                "phone": "1234567890",
                "customerConsent": True,
            }],
            "purchases": [{"reference": "PURCHASE-1", "amount": 250}],
            "notes": [{"private": "owner-only"}],
        }

        staff_data = _staff_workspace_data(data, ("inventory", "sales"))

        self.assertEqual(set(staff_data), {"medicines", "sales", "purchases"})
        self.assertEqual(staff_data["sales"], [])
        self.assertEqual(staff_data["purchases"], [])
        self.assertIn("notes", data)

    def test_staff_sales_permission_only_exposes_sellable_current_medicines(self):
        data = {
            "medicines": [
                {"id": 1, "stock": 5, "prescription_required": False},
                {"id": 2, "stock": 0, "prescription_required": False},
                {"id": 3, "stock": 5, "prescription_required": True},
            ],
            "sales": [{"amount": 10}],
            "purchases": [{"amount": 20}],
        }

        staff_data = _staff_workspace_data(data, ("sales",))

        self.assertEqual([item["id"] for item in staff_data["medicines"]], [1])
        self.assertEqual(staff_data["sales"], [])
        self.assertEqual(staff_data["purchases"], [])

    def test_staff_permission_dependency_uses_store_grant(self):
        user = AuthenticatedUser(
            uid="store-1",
            email="staff@example.test",
            name=None,
            actor_uid="staff-1",
            role="staff",
        )
        db = Mock()
        db.scalar.return_value = SimpleNamespace(permissions=["inventory"])

        authorized_user = require_staff_permission("inventory")(user, db)

        self.assertEqual(authorized_user.staff_permissions, ("inventory",))
        with self.assertRaises(HTTPException) as raised:
            require_staff_permission("sales")(user, db)
        self.assertEqual(raised.exception.status_code, 403)

    def test_owner_can_update_permissions_only_for_owned_invitation(self):
        invitation = SimpleNamespace(
            id=9,
            owner_id="store-1",
            permissions=["inventory", "sales"],
            accepted_at=datetime.now(timezone.utc),
            accepted_by="staff-1",
            expires_at=datetime.now(timezone.utc),
            revoked_at=None,
        )
        duplicate_invitation = SimpleNamespace(permissions=["inventory", "sales"])
        owner = AuthenticatedUser(uid="store-1", email="owner@example.test", name=None)
        db = Mock()
        db.scalar.return_value = invitation
        db.scalars.return_value.all.return_value = [invitation, duplicate_invitation]

        with patch("app.main._audit") as audit:
            result = update_staff_permissions(
                9,
                StaffPermissionsInput(permissions=["inventory"]),
                owner,
                db,
            )

        self.assertEqual(result["permissions"], ["inventory"])
        self.assertEqual(invitation.permissions, ["inventory"])
        self.assertEqual(duplicate_invitation.permissions, ["inventory"])
        audit.assert_called_once()
        db.commit.assert_called_once()

        db.scalar.return_value = None
        with self.assertRaises(HTTPException) as raised:
            update_staff_permissions(
                9,
                StaffPermissionsInput(permissions=["sales"]),
                owner,
                db,
            )
        self.assertEqual(raised.exception.status_code, 404)

    def test_owner_cannot_invite_an_already_active_staff_email(self):
        owner = AuthenticatedUser(uid="store-1", email="owner@example.test", name=None)
        db = Mock()
        db.scalar.return_value = 41

        with patch("app.main._ensure_store"), patch("app.main._send_staff_invitation") as send_invite:
            with self.assertRaises(HTTPException) as raised:
                invite_staff(StaffInvitationInput(email="staff@example.test"), owner, db)

        self.assertEqual(raised.exception.status_code, 409)
        send_invite.assert_not_called()

    def test_staff_invitation_timeout_is_reported_as_gateway_failure(self):
        environment = {
            "SENDGRID_API_KEY": "test-key",
            "INVITE_FROM_EMAIL": "invites@example.test",
            "PUBLIC_APP_URL": "http://localhost:5173",
        }
        with patch.dict(os.environ, environment), patch(
            "app.main.urllib.request.urlopen",
            side_effect=TimeoutError,
        ):
            with self.assertRaises(HTTPException) as raised:
                _send_staff_invitation("staff@example.test", "test-token")

        self.assertEqual(raised.exception.status_code, 502)
        self.assertIn("temporarily unavailable", raised.exception.detail)

    def test_staff_permissions_input_rejects_unknown_and_duplicate_values(self):
        self.assertEqual(StaffPermissionsInput(permissions=["sales", "inventory"]).permissions, ["inventory", "sales"])
        with self.assertRaises(ValidationError):
            StaffPermissionsInput(permissions=["owner"])
        with self.assertRaises(ValidationError):
            StaffPermissionsInput(permissions=["sales", "sales"])
        self.assertEqual(StaffInvitationInput(email="staff@example.test").permissions, ["inventory", "sales"])

    def test_sales_staff_cannot_record_purchases(self):
        user = AuthenticatedUser(
            uid="store-1",
            email="staff@example.test",
            name=None,
            role="staff",
            staff_permissions=("sales",),
        )
        db = Mock()

        with patch("app.main._ensure_store") as ensure_store:
            with self.assertRaises(HTTPException) as raised:
                record_transaction(
                    TransactionInput(
                        type="purchase",
                        medicineId=1,
                        quantity=1,
                        unitPrice=Decimal("10.00"),
                    ),
                    user,
                    db,
                )

        self.assertEqual(raised.exception.status_code, 403)
        ensure_store.assert_not_called()

    def test_staff_without_sales_permission_cannot_record_sales(self):
        user = AuthenticatedUser(
            uid="store-1",
            email="staff@example.test",
            name=None,
            role="staff",
            staff_permissions=("inventory",),
        )
        with self.assertRaises(HTTPException) as raised:
            record_transaction(
                TransactionInput(
                    type="sale",
                    medicineId=1,
                    quantity=1,
                    unitPrice=Decimal("10.00"),
                ),
                user,
                Mock(),
            )
        self.assertEqual(raised.exception.status_code, 403)

    def test_staff_medicine_payload_omits_historical_sales_count(self):
        medicine = SimpleNamespace(
            id=1,
            name="Sample medicine",
            generic="",
            brand="",
            company="",
            category="Other",
            stock=3,
            price=Decimal("10.00"),
            sales=12,
            expiry=None,
            icon="pill",
            tone="mint",
            public_listed=False,
            prescription_required=False,
        )

        payload = _jsonable_medicine(medicine, include_sales=False)

        self.assertNotIn("sales", payload)
        self.assertEqual(payload["stock"], 3)

    def test_only_owner_can_record_prescription_required_sale_after_review(self):
        medicine = SimpleNamespace(id=1, prescription_required=True, stock=5)
        owner = AuthenticatedUser(uid="store-1", email="owner@example.test", name=None, role="owner")
        db = Mock()
        db.scalar.return_value = medicine

        with patch("app.main._ensure_store"):
            with self.assertRaises(HTTPException) as raised:
                record_transaction(
                    TransactionInput(
                        type="sale",
                        medicineId=1,
                        quantity=1,
                        unitPrice=Decimal("10.00"),
                        pharmacistReviewCompleted=True,
                    ),
                    AuthenticatedUser(
                        uid="staff-1",
                        email="staff@example.test",
                        name=None,
                        role="staff",
                        staff_permissions=("sales",),
                    ),
                    db,
                )

            self.assertEqual(raised.exception.status_code, 403)
            with self.assertRaises(HTTPException) as missing_review:
                record_transaction(
                    TransactionInput(
                        type="sale",
                        medicineId=1,
                        quantity=1,
                        unitPrice=Decimal("10.00"),
                    ),
                    owner,
                    db,
                )

        self.assertEqual(missing_review.exception.status_code, 422)

    def test_sets_verified_uid_for_transaction_local_rls_context(self):
        session = Mock()
        user = AuthenticatedUser(uid="store-1", email="owner@example.test", name=None)

        self.assertIs(get_tenant_db(user, session), session)
        statement, parameters = session.execute.call_args.args
        self.assertIn("set_config('app.user_id'", str(statement))
        self.assertIn(", true)", str(statement))
        self.assertEqual(
            parameters, {"user_id": "store-1", "actor_id": "store-1"}
        )

    def test_sets_store_and_actor_context_for_staff_database_requests(self):
        session = Mock()
        user = AuthenticatedUser(
            uid="store-1",
            email="staff@example.test",
            name=None,
            actor_uid="staff-1",
            role="staff",
        )

        self.assertIs(get_tenant_db(user, session), session)
        _, parameters = session.execute.call_args.args
        self.assertEqual(parameters, {"user_id": "store-1", "actor_id": "staff-1"})

    def test_staging_database_access_requires_allowlisted_synthetic_identity(self):
        test_environment = {
            "APP_ENV": "staging",
            "ALLOW_SYNTHETIC_DATA": "true",
            "SYNTHETIC_TEST_USER_IDS": "test-owner,test-customer,test-admin",
        }
        with patch.dict(os.environ, test_environment, clear=False):
            owner_session = Mock()
            get_tenant_db(
                AuthenticatedUser(
                    uid="test-owner",
                    email="owner@example.test",
                    name=None,
                    role="owner",
                ),
                owner_session,
            )
            customer_session = Mock()
            get_customer_db(
                AuthenticatedUser(
                    uid="test-customer",
                    email="customer@example.test",
                    name=None,
                    role="customer",
                ),
                customer_session,
            )
            admin_session = Mock()
            get_platform_admin_db(
                AuthenticatedUser(
                    uid="test-admin",
                    email="admin@example.test",
                    name=None,
                    role="platform_admin",
                ),
                admin_session,
            )
            for dependency, user in (
                (
                    get_tenant_db,
                    AuthenticatedUser(
                        uid="real-owner",
                        email="owner@example.test",
                        name=None,
                        role="owner",
                    ),
                ),
                (
                    get_customer_db,
                    AuthenticatedUser(
                        uid="real-customer",
                        email="customer@example.test",
                        name=None,
                        role="customer",
                    ),
                ),
                (
                    get_platform_admin_db,
                    AuthenticatedUser(
                        uid="real-admin",
                        email="admin@example.test",
                        name=None,
                        role="platform_admin",
                    ),
                ),
            ):
                with self.subTest(role=user.role):
                    session = Mock()
                    with self.assertRaises(HTTPException) as raised:
                        dependency(user, session)
                    self.assertEqual(raised.exception.status_code, 403)
                    session.execute.assert_not_called()

    def test_api_responses_are_not_cached(self):
        request = Request(
            {
                "type": "http",
                "method": "GET",
                "scheme": "https",
                "path": "/api/workspace",
                "raw_path": b"/api/workspace",
                "query_string": b"",
                "headers": [],
                "server": ("test", 443),
                "client": ("test", 1),
                "root_path": "",
            }
        )

        async def next_response(received_request):
            self.assertEqual(received_request.url.path, "/api/workspace")
            return Response()

        response = asyncio.run(disable_api_response_caching(request, next_response))
        self.assertEqual(response.headers["cache-control"], "no-store")
        self.assertEqual(response.headers["pragma"], "no-cache")
        self.assertEqual(response.headers["x-content-type-options"], "nosniff")
        self.assertEqual(response.headers["x-frame-options"], "DENY")
        self.assertEqual(response.headers["referrer-policy"], "no-referrer")
        self.assertEqual(
            response.headers["permissions-policy"],
            "camera=(), microphone=(), geolocation=(self), display-capture=(self)",
        )

    def test_public_catalog_search_uses_post_and_normalizes_search_body(self):
        route = next(
            route
            for route in app.routes
            if getattr(route, "path", None) == "/api/public/catalog"
        )
        self.assertEqual(route.methods, {"POST"})

        search = PublicCatalogSearchInput(
            query="  Sample medicine  ",
            region="  Hyderabad  ",
            postal_code=" 500001 ",
        )

        self.assertEqual(search.query, "Sample medicine")
        self.assertEqual(search.region, "Hyderabad")
        self.assertEqual(search.postal_code, "500001")

    def test_privacy_inputs_reject_invalid_email_and_unverified_requests(self):
        with self.assertRaises(ValidationError):
            PrivacySettingsInput(privacy_contact_email="not-an-email")
        with self.assertRaises(ValidationError):
            CustomerRequestInput(
                name="Customer",
                verification_method="in_person",
                identity_verified=False,
            )

    def test_online_order_requires_explicit_privacy_acknowledgement(self):
        with self.assertRaises(ValidationError):
            PublicOrderInput(
                store_id="store-1",
                region="Hyderabad",
                region_postal_code="500001",
                customer_name="Customer",
                customer_phone="1234567890",
                delivery_address="123 Example Road",
                privacy_notice_accepted=False,
                items=[{"medicine_id": 1, "quantity": 1}],
            )

    def test_sourcing_request_requires_private_image_and_customer_consent(self):
        image_data = "data:image/png;base64," + base64.b64encode(
            b"\x89PNG\r\n\x1a\nexample"
        ).decode()
        request = SourcingOrderInput(
            store_id="store-1",
            region="Hyderabad",
            region_postal_code="500001",
            customer_name="Customer",
            customer_phone="1234567890",
            delivery_address="123 Example Road",
            medicine_name="Requested medicine",
            quantity=2,
            screenshot_data=image_data,
            privacy_notice_accepted=True,
        )
        self.assertEqual(request.quantity, 2)
        with self.assertRaises(ValidationError):
            SourcingOrderInput(
                store_id="store-1",
                region="Hyderabad",
                region_postal_code="500001",
                customer_name="Customer",
                customer_phone="1234567890",
                delivery_address="123 Example Road",
                medicine_name="Requested medicine",
                quantity=2,
                screenshot_data="not an image",
                privacy_notice_accepted=True,
            )
        with self.assertRaises(ValidationError):
            SourcingOrderInput(
                store_id="store-1",
                region="Hyderabad",
                region_postal_code="500001",
                customer_name="Customer",
                customer_phone="1234567890",
                delivery_address="123 Example Road",
                medicine_name="Requested medicine",
                quantity=2,
                screenshot_data=image_data,
                privacy_notice_accepted=False,
            )

    def test_customer_order_payload_does_not_expose_screenshot(self):
        timestamp = datetime.now(timezone.utc)
        order = SimpleNamespace(
            id=1,
            owner_id="store-1",
            customer_email="customer@example.test",
            store_name="Local Pharmacy",
            customer_name="Customer",
            customer_phone="1234567890",
            delivery_address="123 Example Road",
            region="Hyderabad",
            items=[],
            sourcing_medicine_name="Requested medicine",
            sourcing_quantity=1,
            region_postal_code="500001",
            screenshot_data="private image data",
            bill=None,
            status="requested",
            requires_pharmacist_review=True,
            created_at=timestamp,
            updated_at=timestamp,
        )
        self.assertNotIn("screenshot_data", _jsonable_order(order))

    def test_owner_can_load_only_a_store_scoped_order_screenshot(self):
        user = AuthenticatedUser(
            uid="store-1",
            email="owner@example.test",
            name=None,
        )
        db = Mock()
        db.scalar.return_value = SimpleNamespace(screenshot_data="private image data")

        result = get_store_order_screenshot(3, user, db)

        self.assertEqual(result, {"screenshot_data": "private image data"})
        self.assertIn("online_orders.owner_id =", str(db.scalar.call_args.args[0]))

    def test_issued_bill_calculates_total_and_matches_requested_items(self):
        order = SimpleNamespace(
            sourcing_medicine_name="Requested medicine",
            sourcing_quantity=2,
            items=[],
        )
        store = SimpleNamespace(
            store_name="Local Pharmacy",
            store_address="123 Example Road",
            region="Hyderabad",
            postal_code="500001",
            contact_phone="1234567890",
            contact_email="shop@example.test",
        )
        body = OrderStatusInput(
            status="confirmed",
            bill_lines=[{"name": "Requested medicine", "quantity": 2, "unit_price": "125.50"}],
            delivery_fee="30.00",
            tax_amount="5.00",
            payment_details="Pay at delivery",
            pharmacist_review_completed=True,
        )

        bill = _build_order_bill(order, store, body)

        self.assertEqual(bill["subtotal"], "251.00")
        self.assertEqual(bill["total"], "286.00")
        self.assertEqual(bill["store"]["name"], "Local Pharmacy")
        self.assertIn("No online payment", bill["payment_note"])
        mismatched = OrderStatusInput(
            status="confirmed",
            bill_lines=[{"name": "Different medicine", "quantity": 2, "unit_price": "125.50"}],
            payment_details="Pay at delivery",
            pharmacist_review_completed=True,
        )
        with self.assertRaises(HTTPException):
            _build_order_bill(order, store, mismatched)

    def test_prescription_order_cannot_be_confirmed_without_review_workflow(self):
        order = SimpleNamespace(status="reviewing", requires_pharmacist_review=True)
        with self.assertRaises(HTTPException) as raised:
            _validate_order_transition(order, "confirmed")
        self.assertEqual(raised.exception.status_code, 409)

    def test_non_prescription_order_can_be_confirmed_after_review(self):
        order = SimpleNamespace(status="reviewing", requires_pharmacist_review=False)
        _validate_order_transition(order, "confirmed")

    def test_production_cannot_simulate_pharmacist_approval_or_completion(self):
        order = SimpleNamespace(status="reviewing", requires_pharmacist_review=True)
        with patch.dict(os.environ, {"APP_ENV": "production"}, clear=False):
            with self.assertRaises(HTTPException) as approval_error:
                _validate_order_transition(
                    order,
                    "confirmed",
                    pharmacist_review_completed=True,
                )
            self.assertEqual(approval_error.exception.status_code, 409)

            completed_order = SimpleNamespace(
                status="confirmed",
                requires_pharmacist_review=False,
            )
            with self.assertRaises(HTTPException) as completion_error:
                _validate_order_transition(completed_order, "completed")
            self.assertEqual(completion_error.exception.status_code, 409)

    def test_allowlisted_synthetic_staging_can_exercise_review_transitions(self):
        order = SimpleNamespace(status="reviewing", requires_pharmacist_review=True)
        with patch.dict(
            os.environ,
            {
                "APP_ENV": "staging",
                "ALLOW_SYNTHETIC_DATA": "true",
                "SYNTHETIC_TEST_USER_IDS": "test-owner,test-customer",
            },
            clear=False,
        ):
            _validate_order_transition(
                order,
                "confirmed",
                pharmacist_review_completed=True,
            )
            _validate_order_transition(
                SimpleNamespace(status="confirmed", requires_pharmacist_review=False),
                "completed",
            )

    def test_chat_bot_reports_public_availability_and_prescription_review(self):
        medicine = SimpleNamespace(
            name="Sample medicine",
            generic="Sample generic",
            brand="",
            stock=4,
            price="12.50",
            prescription_required=True,
        )

        reply = _store_chat_bot_reply("Do you have Sample medicine?", [medicine])

        self.assertIn("currently listed as available", reply)
        self.assertIn("₹12.50", reply)
        self.assertIn("pharmacist must review", reply)
        self.assertIn("can’t advise", reply)

    def test_chat_bot_will_not_answer_medical_advice_requests(self):
        medicine = SimpleNamespace(
            name="Sample medicine",
            generic="",
            brand="",
            stock=4,
            price="12.50",
            prescription_required=False,
        )

        reply = _store_chat_bot_reply(
            "Can I take Sample medicine for these symptoms?", [medicine]
        )

        self.assertIn("can’t provide medical advice", reply)
        self.assertNotIn("₹12.50", reply)

    def test_chat_ai_matches_catalog_items_and_uses_fixed_safe_store_replies(self):
        medicine = SimpleNamespace(
            id=5,
            name="Sample medicine",
            generic="Sample generic",
            brand="",
            stock=4,
            price="12.50",
            prescription_required=False,
        )
        store = SimpleNamespace(
            store_name="Local Pharmacy",
            store_address="123 Example Road",
            contact_phone="1234567890",
            contact_email="shop@example.test",
        )

        matched_reply = _store_chat_bot_reply(
            "Do you have Sampl medicine?", [medicine], {5}
        )
        location_reply = _store_chat_bot_reply(
            "Where are you located?", [], set(), "store_location", store
        )
        medical_reply = _store_chat_bot_reply(
            "Can this help my headache?", [medicine], {5}
        )

        self.assertIn("Sample medicine is currently listed as available", matched_reply)
        self.assertEqual(location_reply, "Local Pharmacy is located at 123 Example Road.")
        self.assertIn("can’t provide medical advice", medical_reply)
        self.assertTrue(_is_medical_advice_request("I have a fever"))

    def test_chat_ai_matches_only_a_catalog_item_and_never_overrides_medical_guard(self):
        medicine = SimpleNamespace(
            id=5,
            name="Sample medicine",
            generic="Sample generic",
            brand="",
            stock=4,
            price="12.50",
            prescription_required=False,
        )

        matched_reply = _store_chat_bot_reply(
            "Do you have Sampl medicine?", [medicine], {5}
        )
        medical_reply = _store_chat_bot_reply(
            "Can this help my headache?", [medicine], {5}
        )

        self.assertIn("Sample medicine is currently listed as available", matched_reply)
        self.assertIn("can’t provide medical advice", medical_reply)
        self.assertTrue(_is_medical_advice_request("I have a fever"))

    def test_chat_bot_routes_unmatched_requests_to_store_staff(self):
        reply = _store_chat_bot_reply("Can you help me?", [])

        self.assertIn("store team member", reply)

    def test_store_support_intents_use_fixed_local_phrases(self):
        self.assertEqual(
            _store_support_intent("Where are you located?"),
            "store_location",
        )
        self.assertEqual(
            _store_support_intent("What is your phone number?"),
            "store_contact",
        )
        self.assertEqual(
            _store_support_intent("How do I place an order?"),
            "order_process",
        )
        self.assertIsNone(_store_support_intent("Can you help me?"))

    @patch("app.main.match_catalog_ids")
    def test_ai_chat_sends_only_catalog_words_not_the_full_chat(self, match):
        store = SimpleNamespace(
            id="store-1",
            store_name="Matching Pharmacy",
            store_address="123 Example Road",
            contact_phone=None,
            contact_email=None,
            public_storefront_enabled=True,
        )
        medicine = SimpleNamespace(
            id=5,
            owner_id="store-1",
            name="Sample medicine",
            generic="",
            brand="",
            stock=3,
            price=Decimal("10.00"),
            prescription_required=False,
        )
        db = Mock()
        db.get.return_value = store
        db.scalar.return_value = None
        db.scalars.return_value.all.return_value = [medicine]
        db.add_all.side_effect = lambda messages: [
            setattr(message, "created_at", datetime.now(timezone.utc))
            for message in messages
        ]
        match.return_value = {5}

        result = send_customer_chat(
            CustomerChatInput(
                store_id="store-1",
                body="Do you have Sampl medicine? My email is alice@example.test",
                ai_assist=True,
            ),
            user=AuthenticatedUser(
                uid="customer-1",
                email="customer@example.test",
                name=None,
                actor_uid="customer-1",
                role="customer",
            ),
            db=db,
        )

        match.assert_called_once_with(
            "Sampl",
            [{"id": 5, "name": "Sample medicine", "generic": "", "brand": ""}],
        )
        self.assertIn("Sample medicine is currently listed as available", result["bot_message"]["body"])

    @patch("app.main.match_catalog_ids")
    def test_ai_search_sends_only_retrieved_product_words(self, match):
        store = SimpleNamespace(
            id="store-1",
            store_name="Matching Pharmacy",
            store_address="123 Example Road",
            region="Hyderabad",
            postal_code="500001",
            contact_phone=None,
            contact_email=None,
        )
        candidate = SimpleNamespace(
            id=5,
            owner_id="store-1",
            name="Sample medicine",
            generic="",
            brand="",
            company="",
            category="Other",
            price=Decimal("10.00"),
            stock=3,
            prescription_required=False,
        )
        db = Mock()
        db.scalars.side_effect = [
            Mock(all=Mock(return_value=[store])),
            Mock(all=Mock(return_value=[])),
            Mock(all=Mock(return_value=[candidate])),
        ]
        match.return_value = {5}

        get_public_catalog(
            query="I need Sampl medicine for my note",
            region="Hyderabad",
            postal_code="500001",
            ai_assist=True,
            db=db,
            user=AuthenticatedUser(
                uid="customer-1",
                email="customer@example.test",
                name=None,
                actor_uid="customer-1",
                role="customer",
            ),
        )

        match.assert_called_once_with(
            "Sampl",
            [{"id": 5, "name": "Sample medicine", "generic": "", "brand": ""}],
        )

    @patch("app.main.match_catalog_ids")
    def test_ai_search_does_not_call_vertex_without_a_name_match(self, match):
        store = SimpleNamespace(
            id="store-1",
            store_name="Matching Pharmacy",
            store_address="123 Example Road",
            region="Hyderabad",
            postal_code="500001",
            contact_phone=None,
            contact_email=None,
        )
        candidate = SimpleNamespace(
            id=5,
            owner_id="store-1",
            name="Amoxicillin 500 mg capsule",
            generic="Amoxicillin",
            brand="",
            company="",
            category="Other",
            price=Decimal("10.00"),
            stock=3,
            prescription_required=False,
        )
        db = Mock()
        db.scalars.side_effect = [
            Mock(all=Mock(return_value=[store])),
            Mock(all=Mock(return_value=[])),
            Mock(all=Mock(return_value=[candidate])),
        ]

        result = get_public_catalog(
            query="Something for my personal note",
            region="Hyderabad",
            postal_code="500001",
            ai_assist=True,
            db=db,
            user=AuthenticatedUser(
                uid="customer-1",
                email="customer@example.test",
                name=None,
                actor_uid="customer-1",
                role="customer",
            ),
        )

        match.assert_not_called()
        self.assertEqual(result[0]["medicines"], [])

    def test_catalog_search_keeps_pharmacies_when_no_medicine_matches(self):
        store = SimpleNamespace(
            id="store-1",
            store_name="Local Pharmacy",
            store_address="123 Example Road",
            region="Hyderabad",
            postal_code="500001",
            contact_phone="1234567890",
            contact_email="shop@example.test",
        )
        db = Mock()
        db.scalars.side_effect = [
            Mock(all=Mock(return_value=[store])),
            Mock(all=Mock(return_value=[])),
        ]

        result = get_public_catalog(query="medicine not listed", db=db)

        self.assertEqual(result, [{
            "id": "store-1",
            "name": "Local Pharmacy",
            "address": "123 Example Road",
            "region": "Hyderabad",
            "phone": "1234567890",
            "email": "shop@example.test",
            "medicines": [],
        }])

    def test_location_search_returns_store_profiles_without_loading_medicines(self):
        store = SimpleNamespace(
            id="store-1",
            store_name="Local Pharmacy",
            store_address="123 Example Road",
            region="Hyderabad",
            contact_phone="1234567890",
            contact_email="shop@example.test",
        )
        db = Mock()
        db.scalars.return_value.all.return_value = [store]

        result = get_public_catalog(query="", region="Hyderabad", db=db)

        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["name"], "Local Pharmacy")
        self.assertEqual(result[0]["medicines"], [])
        db.scalars.assert_called_once()

    def test_public_medicine_suggestions_are_region_scoped_and_correct_a_typo(self):
        store = SimpleNamespace(id="store-1", store_name="Local Pharmacy")
        medicine = SimpleNamespace(
            id=5,
            owner_id="store-1",
            name="Paracetamol 500 mg",
            generic="Paracetamol",
            brand="",
        )
        db = Mock()
        db.scalars.side_effect = [
            Mock(all=Mock(return_value=[store])),
            Mock(all=Mock(return_value=[medicine])),
        ]

        result = suggest_public_medicines(
            PublicMedicineSuggestionsInput(query="paracetmol", region="Hyderabad"),
            db,
        )

        self.assertEqual(result, {
            "suggestions": ["Paracetamol 500 mg"],
            "correction": "Paracetamol 500 mg",
        })
        self.assertIn(
            "lower(stores.region)",
            str(db.scalars.call_args_list[0].args[0]).lower(),
        )
        medicine_query = str(db.scalars.call_args_list[1].args[0]).lower()
        self.assertIn("medicines.owner_id", medicine_query)
        self.assertIn("medicines.public_listed is true", medicine_query)

    def test_public_medicine_suggestions_do_not_autocorrect_ambiguous_or_distant_names(self):
        medicines = [
            SimpleNamespace(
                name="Paracetamol 500 mg",
                generic="Paracetamol",
                brand="",
            ),
            SimpleNamespace(
                name="Paracetamol 650 mg",
                generic="Paracetamol",
                brand="",
            ),
        ]

        ambiguous = _rank_public_medicine_suggestions("paracetmol", medicines)
        direct_match = _rank_public_medicine_suggestions(
            "paracetmol",
            [
                SimpleNamespace(name="Paracetmol Care", generic="", brand=""),
                SimpleNamespace(
                    name="Paracetamol 500 mg",
                    generic="Paracetamol",
                    brand="",
                ),
            ],
        )
        unrelated = _rank_public_medicine_suggestions(
            "amoxicillin", [SimpleNamespace(name="Metformin", generic="", brand="")]
        )

        self.assertEqual(
            ambiguous["suggestions"],
            ["Paracetamol 500 mg", "Paracetamol 650 mg"],
        )
        self.assertIsNone(ambiguous["correction"])
        self.assertIsNone(direct_match["correction"])
        self.assertEqual(unrelated, {"suggestions": [], "correction": None})

    def test_public_medicine_suggestion_requires_selected_area_or_complete_coordinates(self):
        with self.assertRaises(ValidationError):
            PublicMedicineSuggestionsInput(query="para")
        with self.assertRaises(ValidationError):
            PublicMedicineSuggestionsInput(query="++", region="Hyderabad")
        with self.assertRaises(ValidationError):
            PublicMedicineSuggestionsInput(
                query="paracetamol",
                latitude=17.385,
            )

    def test_catalog_search_filters_region_and_pin_and_includes_pharmacies_to_request_from(self):
        matching_store = SimpleNamespace(
            id="store-1",
            store_name="Matching Pharmacy",
            store_address="123 Example Road",
            region="Hyderabad",
            postal_code="500001",
            contact_phone="1234567890",
            contact_email="shop@example.test",
        )
        no_stock_store = SimpleNamespace(
            id="store-2",
            store_name="No Stock Pharmacy",
            store_address="456 Example Road",
            region="Hyderabad",
            postal_code="500001",
            contact_phone="1234567891",
            contact_email="other@example.test",
        )
        available_medicine = SimpleNamespace(
            id=5,
            owner_id="store-1",
            name="Sample medicine",
            generic="",
            brand="",
            company="",
            category="Other",
            price=Decimal("10.00"),
            stock=3,
            prescription_required=False,
        )
        out_of_stock = SimpleNamespace(
            id=6,
            owner_id="store-2",
            name="Sample medicine",
            generic="",
            brand="",
            company="",
            category="Other",
            price=Decimal("11.00"),
            stock=0,
            prescription_required=False,
        )
        db = Mock()
        db.scalars.side_effect = [
            Mock(all=Mock(return_value=[matching_store, no_stock_store])),
            Mock(all=Mock(return_value=[available_medicine, out_of_stock])),
        ]

        result = get_public_catalog(
            query="Sample medicine", region="Hyderabad", postal_code="500001", db=db
        )

        self.assertEqual([store["id"] for store in result], ["store-1", "store-2"])
        self.assertTrue(result[0]["medicines"][0]["available"])
        self.assertFalse(result[0]["medicines"][0]["ai_assisted"])
        self.assertFalse(result[1]["medicines"][0]["available"])
        self.assertIn("stores.postal_code =", str(db.scalars.call_args_list[0].args[0]))
        self.assertIn("lower(stores.region)", str(db.scalars.call_args_list[0].args[0]).lower())

    def test_catalog_search_rejects_invalid_pin(self):
        with self.assertRaises(HTTPException) as raised:
            get_public_catalog(query="medicine", postal_code="bad", db=Mock())
        self.assertEqual(raised.exception.status_code, 422)

    def test_catalog_search_rejects_pin_without_region(self):
        with self.assertRaises(HTTPException) as raised:
            get_public_catalog(query="medicine", postal_code="500001", db=Mock())
        self.assertEqual(raised.exception.status_code, 422)

    def test_catalog_search_accepts_region_without_pin_and_returns_public_store_coordinates(self):
        store = SimpleNamespace(
            id="store-1",
            store_name="Local Pharmacy",
            store_address="123 Example Road",
            region="Hyderabad",
            postal_code="500001",
            latitude=17.385,
            longitude=78.4867,
            contact_phone=None,
            contact_email=None,
        )
        db = Mock()
        db.scalars.side_effect = [
            Mock(all=Mock(return_value=[store])),
            Mock(all=Mock(return_value=[])),
        ]

        result = get_public_catalog(query="medicine", region="Hyderabad", db=db)

        self.assertEqual(result[0]["latitude"], 17.385)
        self.assertEqual(result[0]["longitude"], 78.4867)
        self.assertNotIn("postal_code", result[0])
        self.assertNotIn("stores.postal_code =", str(db.scalars.call_args_list[0].args[0]))

    def test_customer_order_payloads_do_not_require_store_pin_code(self):
        order = PublicOrderInput(
            store_id="store-1",
            region="Hyderabad",
            customer_name="Customer",
            customer_phone="1234567890",
            delivery_address="123 Example Road",
            privacy_notice_accepted=True,
            items=[{"medicine_id": 1, "quantity": 1}],
        )
        image_data = "data:image/png;base64," + base64.b64encode(
            b"\x89PNG\r\n\x1a\nexample"
        ).decode()
        sourcing = SourcingOrderInput(
            store_id="store-1",
            region="Hyderabad",
            customer_name="Customer",
            customer_phone="1234567890",
            delivery_address="123 Example Road",
            medicine_name="Requested medicine",
            quantity=1,
            screenshot_data=image_data,
            privacy_notice_accepted=True,
        )

        self.assertIsNone(order.region_postal_code)
        self.assertIsNone(sourcing.region_postal_code)

    @patch("app.main._jsonable_order", return_value={})
    @patch("app.main._send_order_notification", return_value="sent")
    def test_public_order_derives_store_pin_from_selected_pharmacy(self, _notify, _serialize):
        store = SimpleNamespace(
            id="store-1",
            public_storefront_enabled=True,
            region="Hyderabad",
            postal_code="500001",
            store_name="Local Pharmacy",
            notification_email=None,
            contact_email="shop@example.test",
        )
        medicine = SimpleNamespace(
            id=1,
            owner_id="store-1",
            name="Sample medicine",
            stock=5,
            price=Decimal("10.00"),
            prescription_required=False,
        )
        db = Mock()
        db.get.return_value = store
        db.scalars.return_value.all.return_value = [medicine]
        user = AuthenticatedUser(
            uid="customer-1",
            email="customer@example.test",
            name=None,
            role="customer",
        )
        body = PublicOrderInput(
            store_id="store-1",
            region="Hyderabad",
            customer_name="Customer",
            customer_phone="1234567890",
            delivery_address="123 Example Road",
            privacy_notice_accepted=True,
            items=[{"medicine_id": 1, "quantity": 1}],
        )

        create_public_order(body, user, db)

        created_order = db.add.call_args_list[0].args[0]
        self.assertEqual(created_order.region_postal_code, store.postal_code)

    def test_storefront_coordinates_must_be_a_valid_pair(self):
        with self.assertRaises(ValidationError):
            StorefrontSettingsInput(
                enabled=True,
                store_name="Local Pharmacy",
                store_address="123 Example Road",
                region="Hyderabad",
                postal_code="500001",
                latitude=17.385,
                contact_phone="1234567890",
                contact_email="shop@example.test",
            )
        with self.assertRaises(ValidationError):
            StorefrontSettingsInput(
                enabled=True,
                store_name="Local Pharmacy",
                store_address="123 Example Road",
                region="Hyderabad",
                postal_code="500001",
                latitude=91,
                longitude=78.4867,
                contact_phone="1234567890",
                contact_email="shop@example.test",
            )

    def test_nearby_search_returns_only_stores_in_radius_sorted_by_distance(self):
        store_far = SimpleNamespace(
            id="far",
            store_name="Far Pharmacy",
            store_address="Far Road",
            region="Hyderabad",
            postal_code="500002",
            latitude=17.55,
            longitude=78.4867,
            contact_phone=None,
            contact_email=None,
        )
        store_near = SimpleNamespace(
            id="near",
            store_name="Near Pharmacy",
            store_address="Near Road",
            region="Hyderabad",
            postal_code="500001",
            latitude=17.39,
            longitude=78.49,
            contact_phone=None,
            contact_email=None,
        )
        db = Mock()
        db.scalars.side_effect = [
            Mock(all=Mock(return_value=[store_far, store_near])),
            Mock(all=Mock(return_value=[])),
        ]

        result = get_nearby_public_catalog(
            body=NearbyCatalogSearchInput(
                query="Sample medicine",
                latitude=17.385,
                longitude=78.4867,
            ),
            db=db,
            user=None,
        )

        self.assertEqual([store["id"] for store in result], ["near", "far"])
        self.assertLess(result[0]["distance_km"], result[1]["distance_km"])
        self.assertEqual(result[0]["latitude"], store_near.latitude)
        self.assertEqual(result[0]["longitude"], store_near.longitude)
        self.assertIn("asin", str(db.scalars.call_args_list[0].args[0]).lower())
        self.assertAlmostEqual(
            _haversine_km(17.385, 78.4867, 17.55, 78.4867),
            18.35,
            delta=0.1,
        )

    def test_nearby_search_excludes_stores_beyond_25_kilometers(self):
        far_store = SimpleNamespace(
            id="far",
            store_name="Far Pharmacy",
            store_address="Far Road",
            region="Hyderabad",
            postal_code="500002",
            latitude=18.0,
            longitude=78.4867,
            contact_phone=None,
            contact_email=None,
        )
        db = Mock()
        db.scalars.return_value.all.return_value = [far_store]

        result = get_nearby_public_catalog(
            body=NearbyCatalogSearchInput(
                query="Sample medicine",
                latitude=17.385,
                longitude=78.4867,
            ),
            db=db,
            user=None,
        )

        self.assertEqual(result, [])

    def test_ai_catalog_search_requires_verified_customer_authentication(self):
        with self.assertRaises(HTTPException) as raised:
            get_public_catalog(
                query="medicine",
                region="Hyderabad",
                postal_code="500001",
                ai_assist=True,
                db=Mock(),
                user=None,
            )
        self.assertEqual(raised.exception.status_code, 401)

    @patch("app.main.match_catalog_ids")
    def test_ai_catalog_search_only_returns_allowlisted_regional_medicines(self, match):
        store = SimpleNamespace(
            id="store-1",
            store_name="Matching Pharmacy",
            store_address="123 Example Road",
            region="Hyderabad",
            postal_code="500001",
            contact_phone="1234567890",
            contact_email="shop@example.test",
        )
        candidate = SimpleNamespace(
            id=5,
            owner_id="store-1",
            name="Sample medicine",
            generic="Sample generic",
            brand="",
            company="",
            category="Other",
            price=Decimal("10.00"),
            stock=3,
            prescription_required=False,
        )
        db = Mock()
        db.scalars.side_effect = [
            Mock(all=Mock(return_value=[store])),
            Mock(all=Mock(return_value=[])),
            Mock(all=Mock(return_value=[candidate])),
        ]
        match.return_value = {5}

        result = get_public_catalog(
            query="Sampl medicine",
            region="Hyderabad",
            postal_code="500001",
            ai_assist=True,
            db=db,
            user=AuthenticatedUser(
                uid="customer-1",
                email="customer@example.test",
                name=None,
                actor_uid="customer-1",
                role="customer",
            ),
        )

        self.assertEqual(result[0]["medicines"][0]["id"], 5)
        self.assertTrue(result[0]["medicines"][0]["ai_assisted"])

    def test_ai_catalog_search_requires_verified_customer_authentication(self):
        with self.assertRaises(HTTPException) as raised:
            get_public_catalog(
                query="medicine",
                region="Hyderabad",
                postal_code="500001",
                ai_assist=True,
                db=Mock(),
                user=None,
            )
        self.assertEqual(raised.exception.status_code, 401)

    @patch("app.main.match_catalog_ids")
    def test_ai_catalog_search_only_returns_allowlisted_regional_medicines(self, match):
        store = SimpleNamespace(
            id="store-1",
            store_name="Matching Pharmacy",
            store_address="123 Example Road",
            region="Hyderabad",
            postal_code="500001",
            contact_phone="1234567890",
            contact_email="shop@example.test",
        )
        candidate = SimpleNamespace(
            id=5,
            owner_id="store-1",
            name="Sample medicine",
            generic="Sample generic",
            brand="",
            company="",
            category="Other",
            price=Decimal("10.00"),
            stock=3,
            prescription_required=False,
        )
        db = Mock()
        db.scalars.side_effect = [
            Mock(all=Mock(return_value=[store])),
            Mock(all=Mock(return_value=[])),
            Mock(all=Mock(return_value=[candidate])),
        ]
        match.return_value = {5}

        result = get_public_catalog(
            query="Sampl medicine",
            region="Hyderabad",
            postal_code="500001",
            ai_assist=True,
            db=db,
            user=AuthenticatedUser(
                uid="customer-1",
                email="customer@example.test",
                name=None,
                actor_uid="customer-1",
                role="customer",
            ),
        )

        self.assertEqual(result[0]["medicines"][0]["id"], 5)
        self.assertTrue(result[0]["medicines"][0]["ai_assisted"])


if __name__ == "__main__":
    unittest.main()
