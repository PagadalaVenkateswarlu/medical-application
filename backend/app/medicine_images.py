"""Validation and Google Cloud Storage helpers for public medicine pack photos."""

from __future__ import annotations

import hashlib
import io
import os
from urllib.parse import quote, urlsplit
from uuid import uuid4

from google.auth.exceptions import DefaultCredentialsError
from google.api_core.exceptions import GoogleAPIError, NotFound
from google.cloud import storage
from PIL import Image, ImageOps, UnidentifiedImageError

MAX_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024
MAX_PRODUCT_IMAGE_PIXELS = 24_000_000
MAX_PRODUCT_IMAGE_EDGE = 8_000
PRODUCT_IMAGE_TYPES = {
    "image/jpeg": "JPEG",
    "image/png": "PNG",
    "image/webp": "WEBP",
}


class ProductImageValidationError(ValueError):
    """The uploaded bytes are not a supported, safe product image."""


class ProductImageStorageError(RuntimeError):
    """A product image could not be stored or removed from Cloud Storage."""


def normalize_product_image(data: bytes, content_type: str) -> bytes:
    if not data:
        raise ProductImageValidationError("Choose a non-empty product photo.")
    if len(data) > MAX_PRODUCT_IMAGE_BYTES:
        raise ProductImageValidationError("Product photos must be no larger than 5 MB.")
    expected_format = PRODUCT_IMAGE_TYPES.get(content_type.lower().split(";", 1)[0].strip())
    if expected_format is None:
        raise ProductImageValidationError("Choose a JPEG, PNG, or WebP product photo.")

    try:
        source = Image.open(io.BytesIO(data))
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as error:
        raise ProductImageValidationError("The uploaded file is not a valid image.") from error

    with source:
        if source.format != expected_format:
            raise ProductImageValidationError("The file contents do not match the selected image type.")
        width, height = source.size
        if (
            width < 1
            or height < 1
            or width > MAX_PRODUCT_IMAGE_EDGE
            or height > MAX_PRODUCT_IMAGE_EDGE
            or width * height > MAX_PRODUCT_IMAGE_PIXELS
        ):
            raise ProductImageValidationError("The product photo dimensions are too large.")
        try:
            source.load()
            image = ImageOps.exif_transpose(source)
            image.thumbnail((1200, 1200), Image.Resampling.LANCZOS)
            has_alpha = image.mode in {"RGBA", "LA"} or "transparency" in image.info
            image = image.convert("RGBA" if has_alpha else "RGB")
            output = io.BytesIO()
            image.save(output, format="WEBP", quality=84, method=5)
        except (OSError, ValueError, Image.DecompressionBombError) as error:
            raise ProductImageValidationError("The product photo could not be processed.") from error
    return output.getvalue()


def save_product_image(owner_id: str, medicine_id: int, image_bytes: bytes) -> str:
    bucket_name = os.environ.get("MEDICINE_IMAGE_BUCKET", "").strip()
    if not bucket_name or bucket_name.startswith(("__REQUIRED_", "YOUR_")):
        raise ProductImageStorageError("Product image storage is not configured. Set MEDICINE_IMAGE_BUCKET.")

    owner_key = hashlib.sha256(owner_id.encode("utf-8")).hexdigest()[:16]
    object_name = f"medicine-images/{owner_key}/{medicine_id}/{uuid4().hex}.webp"
    try:
        blob = storage.Client().bucket(bucket_name).blob(object_name)
        blob.cache_control = "public, max-age=31536000, immutable"
        blob.upload_from_string(
            image_bytes,
            content_type="image/webp",
            if_generation_match=0,
            timeout=30,
        )
    except (DefaultCredentialsError, GoogleAPIError) as error:
        raise ProductImageStorageError("Google Cloud Storage could not save the product photo.") from error
    return f"gs://{bucket_name}/{object_name}"


def delete_product_image(object_uri: str) -> None:
    parsed = urlsplit(object_uri)
    bucket_name = os.environ.get("MEDICINE_IMAGE_BUCKET", "").strip()
    object_name = parsed.path.lstrip("/")
    if (
        not bucket_name
        or bucket_name.startswith(("__REQUIRED_", "YOUR_"))
        or parsed.scheme != "gs"
        or not parsed.netloc
        or not object_name.startswith("medicine-images/")
        or parsed.netloc != bucket_name
    ):
        raise ProductImageStorageError("The saved product photo does not belong to the configured image bucket.")

    try:
        storage.Client().bucket(parsed.netloc).blob(object_name).delete(timeout=30)
    except NotFound:
        return
    except (DefaultCredentialsError, GoogleAPIError) as error:
        raise ProductImageStorageError("Google Cloud Storage could not remove the product photo.") from error


def public_product_image_url(object_uri: str | None) -> str | None:
    if not object_uri:
        return None
    parsed = urlsplit(object_uri)
    object_name = parsed.path.lstrip("/")
    if parsed.scheme != "gs" or not parsed.netloc or not object_name.startswith("medicine-images/"):
        raise ProductImageStorageError("The saved product photo reference is invalid.")
    return f"https://storage.googleapis.com/{parsed.netloc}/{quote(object_name, safe='/')}"
