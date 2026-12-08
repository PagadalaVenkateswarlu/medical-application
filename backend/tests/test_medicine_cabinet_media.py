import asyncio
import os
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from fastapi import HTTPException

from app.auth import AuthenticatedUser
from app.main import (
    _read_cabinet_image,
    _send_order_notification,
    _validate_cabinet_image,
    recognize_medicine_cabinet_photo,
    save_medicine_cabinet_photo,
)


class FakeImageRequest:
    def __init__(self, image: bytes, media_type: str = "image/png"):
        self.headers = {
            "content-type": media_type,
            "content-length": str(len(image)),
        }
        self.image = image

    async def stream(self):
        yield self.image


class MedicineCabinetMediaTests(unittest.TestCase):
    def setUp(self):
        self.user = AuthenticatedUser(
            uid="customer-1",
            email="customer@example.test",
            name=None,
        )
        self.consent = SimpleNamespace(consented=True, revoked_at=None)
        self.png = b"\x89PNG\r\n\x1a\n" + b"synthetic-image"

    def test_image_validation_rejects_mismatched_mime_and_oversized_content(self):
        with self.assertRaises(HTTPException) as mismatch:
            _validate_cabinet_image(self.png, "image/jpeg")
        self.assertEqual(mismatch.exception.status_code, 415)

        with self.assertRaises(HTTPException) as oversized:
            _validate_cabinet_image(b"x" * (5 * 1024 * 1024 + 1), "image/png")
        self.assertEqual(oversized.exception.status_code, 413)

    def test_image_body_is_limited_and_validated(self):
        image, media_type = asyncio.run(_read_cabinet_image(FakeImageRequest(self.png)))
        self.assertEqual(image, self.png)
        self.assertEqual(media_type, "image/png")

    def test_photo_upload_stores_only_ciphertext(self):
        db = Mock()
        db.get.return_value = self.consent
        db.scalar.side_effect = [
            SimpleNamespace(id=12, subject_uid=self.user.uid),
            None,
        ]
        with patch.dict(os.environ, {"FEATURE_MEDICINE_CABINET": "true"}), patch(
            "app.main.validate_keyring", return_value="key-v1"
        ), patch(
            "app.main.encrypt_bytes", return_value=("key-v1", b"encrypted-bytes")
        ) as encrypt:
            result = asyncio.run(
                save_medicine_cabinet_photo(
                    12,
                    FakeImageRequest(self.png),
                    self.user,
                    db,
                )
            )

        self.assertEqual(result["photo_available"], True)
        self.assertEqual(result["encrypted"], True)
        saved_photo = db.add.call_args_list[0].args[0]
        self.assertEqual(saved_photo.encrypted_image, b"encrypted-bytes")
        self.assertNotEqual(saved_photo.encrypted_image, self.png)
        encrypt.assert_called_once_with(
            self.png,
            b"medicine-cabinet-photo:customer-1:12",
        )

    def test_ocr_fails_closed_when_local_tesseract_is_not_installed(self):
        db = Mock()
        db.get.return_value = self.consent
        with patch.dict(os.environ, {"FEATURE_MEDICINE_CABINET": "true"}), patch(
            "app.main.shutil.which", return_value=None
        ), patch("app.main.subprocess.run") as run:
            with self.assertRaises(HTTPException) as raised:
                asyncio.run(
                    recognize_medicine_cabinet_photo(
                        FakeImageRequest(self.png),
                        self.user,
                        db,
                    )
                )

        self.assertEqual(raised.exception.status_code, 503)
        run.assert_not_called()

    def test_ocr_returns_untrusted_text_for_manual_review(self):
        db = Mock()
        db.get.return_value = self.consent
        with patch.dict(os.environ, {"FEATURE_MEDICINE_CABINET": "true"}), patch(
            "app.main.shutil.which", return_value="/usr/bin/tesseract"
        ), patch(
            "app.main.subprocess.run",
            return_value=SimpleNamespace(returncode=0, stdout=b"Sample label text"),
        ) as run:
            result = asyncio.run(
                recognize_medicine_cabinet_photo(
                    FakeImageRequest(self.png),
                    self.user,
                    db,
                )
            )

        self.assertEqual(result["text"], "Sample label text")
        self.assertTrue(result["requires_manual_confirmation"])
        self.assertEqual(result["provider"], "local_tesseract")
        self.assertEqual(run.call_args.kwargs["input"], self.png)

    def test_development_order_notifications_do_not_call_external_email(self):
        with patch.dict(
            os.environ,
            {
                "APP_ENV": "development",
                "SENDGRID_API_KEY": "test-key",
                "INVITE_FROM_EMAIL": "store@example.test",
            },
            clear=True,
        ), patch("app.main.urllib.request.urlopen") as send:
            result = _send_order_notification("store@example.test")

        self.assertEqual(result, "local_only")
        send.assert_not_called()


if __name__ == "__main__":
    unittest.main()
