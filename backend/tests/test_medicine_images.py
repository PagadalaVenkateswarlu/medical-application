import asyncio
import io
import os
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://test:test@localhost/test")
os.environ.setdefault("GOOGLE_CLOUD_PROJECT", "medicine-test-project")
os.environ.setdefault("APP_ENV", "test")

from fastapi import HTTPException
from google.auth.exceptions import DefaultCredentialsError
from PIL import Image
from pydantic import ValidationError

from app.main import MedicineInput, delete_medicine, update_medicine, upload_medicine_image
from app.medicine_images import (
    ProductImageStorageError,
    ProductImageValidationError,
    normalize_product_image,
    public_product_image_url,
    save_product_image,
)


def make_image(image_format: str = "PNG") -> bytes:
    output = io.BytesIO()
    Image.new("RGB", (20, 30), color=(200, 30, 50)).save(output, format=image_format)
    return output.getvalue()


def make_medicine(**overrides):
    medicine = {
        "id": 17,
        "owner_id": "store-owner",
        "name": "DEMO product",
        "generic": "DEMO product",
        "brand": "DEMO",
        "company": "DEMO supplier",
        "category": "Other",
        "stock": 1,
        "price": 1,
        "sales": 0,
        "expiry": None,
        "icon": "pill",
        "tone": "mint",
        "public_listed": True,
        "prescription_required": False,
        "label_information": None,
        "image_object_name": None,
    }
    medicine.update(overrides)
    return SimpleNamespace(**medicine)


class FakeImageRequest:
    def __init__(self, content: bytes, content_type: str = "image/png"):
        self.headers = {
            "content-type": content_type,
            "content-length": str(len(content)),
        }
        self.content = content

    async def stream(self):
        yield self.content


class MedicineImageTests(unittest.TestCase):
    def test_normalizes_valid_product_image_to_webp(self):
        normalized = normalize_product_image(make_image(), "image/png")

        with Image.open(io.BytesIO(normalized)) as image:
            self.assertEqual(image.format, "WEBP")
            self.assertEqual(image.size, (20, 30))

    def test_rejects_mismatched_mime_and_invalid_image_data(self):
        with self.assertRaises(ProductImageValidationError):
            normalize_product_image(make_image("PNG"), "image/jpeg")
        with self.assertRaises(ProductImageValidationError):
            normalize_product_image(b"not an image", "image/png")

    def test_public_url_is_built_only_for_saved_product_image_objects(self):
        self.assertEqual(
            public_product_image_url("gs://product-images/medicine-images/store/1/photo.webp"),
            "https://storage.googleapis.com/product-images/medicine-images/store/1/photo.webp",
        )
        self.assertIsNone(public_product_image_url(None))
        with self.assertRaises(ProductImageStorageError):
            public_product_image_url("https://example.test/untrusted.jpg")

    @patch("app.medicine_images.storage.Client")
    def test_saves_immutable_webp_to_configured_bucket(self, storage_client):
        with patch.dict(os.environ, {"MEDICINE_IMAGE_BUCKET": "product-images"}):
            object_uri = save_product_image("owner-uid", 17, b"normalized-webp")

        self.assertTrue(object_uri.startswith("gs://product-images/medicine-images/"))
        blob = storage_client.return_value.bucket.return_value.blob.return_value
        self.assertEqual(blob.cache_control, "public, max-age=31536000, immutable")
        blob.upload_from_string.assert_called_once_with(
            b"normalized-webp",
            content_type="image/webp",
            if_generation_match=0,
            timeout=30,
        )

    @patch(
        "app.medicine_images.storage.Client",
        side_effect=DefaultCredentialsError("No local credentials configured."),
    )
    def test_missing_cloud_credentials_are_reported_as_storage_errors(self, _storage_client):
        with patch.dict(os.environ, {"MEDICINE_IMAGE_BUCKET": "product-images"}):
            with self.assertRaises(ProductImageStorageError):
                save_product_image("owner-uid", 17, b"normalized-webp")

    def test_upload_rejects_staff_before_accessing_storage(self):
        user = SimpleNamespace(uid="store-owner", role="staff")

        with self.assertRaises(HTTPException) as error:
            asyncio.run(
                upload_medicine_image(
                    17,
                    FakeImageRequest(make_image()),
                    user,
                    Mock(),
                )
            )

        self.assertEqual(error.exception.status_code, 403)

    def test_upload_saves_photo_for_public_listing_and_returns_url(self):
        medicine = make_medicine()
        db = Mock()
        db.scalar.return_value = medicine
        user = SimpleNamespace(uid="store-owner", role="owner", actor_uid="store-owner")

        with (
            patch("app.main.normalize_product_image", return_value=b"normalized-webp"),
            patch(
                "app.main.save_product_image",
                return_value="gs://product-images/medicine-images/store/17/photo.webp",
            ) as save_image,
            patch("app.main._audit"),
        ):
            result = asyncio.run(
                upload_medicine_image(
                    17,
                    FakeImageRequest(make_image()),
                    user,
                    db,
                )
            )

        self.assertEqual(medicine.image_object_name, "gs://product-images/medicine-images/store/17/photo.webp")
        self.assertEqual(
            result["image_url"],
            "https://storage.googleapis.com/product-images/medicine-images/store/17/photo.webp",
        )
        self.assertTrue(result["image_available"])
        save_image.assert_called_once_with("store-owner", 17, b"normalized-webp")
        db.commit.assert_called_once()

    def test_upload_is_scoped_to_owner_and_requires_public_listing(self):
        medicine = make_medicine(public_listed=False)
        db = Mock()
        db.scalar.return_value = medicine
        user = SimpleNamespace(uid="store-owner", role="owner", actor_uid="store-owner")

        with patch("app.main.save_product_image") as save_image:
            with self.assertRaises(HTTPException) as error:
                asyncio.run(
                    upload_medicine_image(
                        17,
                        FakeImageRequest(make_image()),
                        user,
                        db,
                    )
                )

        self.assertEqual(error.exception.status_code, 409)
        save_image.assert_not_called()
        self.assertIn("medicines.owner_id", str(db.scalar.call_args.args[0]))

    def test_unlisting_clears_the_photo_reference_before_cloud_cleanup(self):
        medicine = make_medicine(
            image_object_name="gs://product-images/medicine-images/store/17/photo.webp"
        )
        db = Mock()
        db.scalar.return_value = medicine
        events = []
        db.commit.side_effect = lambda: events.append("commit")
        user = SimpleNamespace(uid="store-owner", role="owner", actor_uid="store-owner")

        with (
            patch("app.main.delete_product_image", side_effect=lambda _uri: events.append("delete")),
            patch("app.main._audit"),
        ):
            result = update_medicine(
                17,
                MedicineInput(name="DEMO product", public_listed=False),
                user,
                db,
            )

        self.assertEqual(events, ["commit", "delete"])
        self.assertIsNone(medicine.image_object_name)
        self.assertFalse(result["image_available"])

    def test_staff_cannot_unlist_a_medicine_or_delete_its_image(self):
        medicine = make_medicine(
            image_object_name="gs://product-images/medicine-images/store/17/photo.webp"
        )
        db = Mock()
        db.scalar.return_value = medicine
        user = SimpleNamespace(uid="store-owner", role="staff", actor_uid="staff-user")

        with self.assertRaises(HTTPException) as update_error:
            update_medicine(17, MedicineInput(name="DEMO product", public_listed=False), user, db)
        self.assertEqual(update_error.exception.status_code, 403)
        db.commit.assert_not_called()

        with patch("app.main.delete_product_image") as delete_image:
            with self.assertRaises(HTTPException) as delete_error:
                delete_medicine(17, user, db)

        self.assertEqual(delete_error.exception.status_code, 403)
        delete_image.assert_not_called()
        db.delete.assert_not_called()

    def test_product_delete_stops_if_cloud_photo_cleanup_fails(self):
        medicine = make_medicine(
            image_object_name="gs://product-images/medicine-images/store/17/photo.webp"
        )
        db = Mock()
        db.scalar.return_value = medicine
        user = SimpleNamespace(uid="store-owner", role="owner", actor_uid="store-owner")

        with patch(
            "app.main.delete_product_image",
            side_effect=ProductImageStorageError("storage unavailable"),
        ):
            with self.assertRaises(HTTPException) as error:
                delete_medicine(17, user, db)

        self.assertEqual(error.exception.status_code, 503)
        db.delete.assert_not_called()
        db.commit.assert_not_called()

    def test_client_cannot_set_product_image_storage_reference(self):
        with self.assertRaises(ValidationError):
            MedicineInput(
                name="DEMO product",
                image_object_name="gs://someone-else/private-object",
            )


if __name__ == "__main__":
    unittest.main()
