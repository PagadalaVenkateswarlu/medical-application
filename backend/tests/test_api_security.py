import asyncio
import base64
import os
import unittest
from types import SimpleNamespace
from datetime import datetime, timezone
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

from app.auth import AuthenticatedUser, get_current_user, get_verified_user, require_customer, require_owner
from app.database import get_tenant_db
from app.main import (
    PublicCatalogSearchInput,
    CustomerRequestInput,
    NearbyCatalogSearchInput,
    OrderStatusInput,
    PrivacySettingsInput,
    PublicOrderInput,
    SourcingOrderInput,
    StorefrontSettingsInput,
    _build_order_bill,
    _jsonable_order,
    _reject_sensitive_workspace_fields,
    _is_medical_advice_request,
    _is_medical_advice_request,
    get_public_catalog,
    get_nearby_public_catalog,
    _haversine_km,
    get_store_order_screenshot,
    _store_chat_bot_reply,
    _staff_workspace_data,
    _validate_order_transition,
    app,
    disable_api_response_caching,
)


class ApiSecurityTests(unittest.TestCase):
    def test_requires_bearer_token(self):
        with self.assertRaises(HTTPException) as raised:
            get_current_user(None)
        self.assertEqual(raised.exception.status_code, 401)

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

    def test_staff_workspace_excludes_customer_data_and_owner_collections(self):
        data = {
            "medicines": [{"name": "Sample medicine"}],
            "sales": [{
                "reference": "SALE-1",
                "customer": "Customer",
                "phone": "1234567890",
                "customerConsent": True,
            }],
            "purchases": [{"reference": "PURCHASE-1"}],
            "notes": [{"private": "owner-only"}],
        }

        staff_data = _staff_workspace_data(data)

        self.assertEqual(set(staff_data), {"medicines", "sales", "purchases"})
        self.assertEqual(staff_data["sales"], [{"reference": "SALE-1"}])
        self.assertIn("notes", data)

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
            "postal_code": "500001",
            "phone": "1234567890",
            "email": "shop@example.test",
            "medicines": [],
        }])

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

    def test_catalog_search_requires_both_region_and_pin(self):
        with self.assertRaises(HTTPException) as raised:
            get_public_catalog(query="medicine", postal_code="500001", db=Mock())
        self.assertEqual(raised.exception.status_code, 422)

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
        self.assertNotIn("latitude", result[0])
        self.assertNotIn("longitude", result[0])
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
