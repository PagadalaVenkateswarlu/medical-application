"""Field encryption for prescription content using a Secret Manager-mounted keyring."""

from __future__ import annotations

import base64
import json
import os
from pathlib import Path
from typing import Any

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM


class PrescriptionEncryptionError(RuntimeError):
    """Raised when prescription content cannot be encrypted or decrypted safely."""


def _keyring() -> tuple[str, dict[str, bytes]]:
    key_file = os.environ.get("PRESCRIPTION_ENCRYPTION_KEY_FILE", "").strip()
    if not key_file:
        raise PrescriptionEncryptionError(
            "Prescription encryption is not configured."
        )
    try:
        data = json.loads(Path(key_file).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise PrescriptionEncryptionError(
            "Prescription encryption keyring is unavailable."
        ) from error
    if not isinstance(data, dict) or not isinstance(data.get("keys"), dict):
        raise PrescriptionEncryptionError("Prescription encryption keyring is invalid.")

    active_version = data.get("active_version")
    keys: dict[str, bytes] = {}
    for version, encoded_key in data["keys"].items():
        if not isinstance(version, str) or not isinstance(encoded_key, str):
            raise PrescriptionEncryptionError("Prescription encryption keyring is invalid.")
        try:
            key = base64.b64decode(encoded_key, validate=True)
        except ValueError as error:
            raise PrescriptionEncryptionError(
                "Prescription encryption keyring is invalid."
            ) from error
        if len(key) != 32:
            raise PrescriptionEncryptionError(
                "Prescription encryption keys must be 32 bytes."
            )
        keys[version] = key
    if not isinstance(active_version, str) or active_version not in keys:
        raise PrescriptionEncryptionError(
            "Prescription encryption active key is unavailable."
        )
    return active_version, keys


def encrypt_bytes(plaintext: bytes, associated_data: bytes) -> tuple[str, bytes]:
    version, keys = _keyring()
    nonce = os.urandom(12)
    ciphertext = nonce + AESGCM(keys[version]).encrypt(nonce, plaintext, associated_data)
    return version, ciphertext


def validate_keyring() -> str:
    """Fail closed before sending an uploaded prescription to an AI provider."""
    version, _ = _keyring()
    return version


def decrypt_bytes(
    ciphertext: bytes, associated_data: bytes, key_version: str
) -> bytes:
    _, keys = _keyring()
    key = keys.get(key_version)
    if key is None:
        raise PrescriptionEncryptionError(
            "The key needed to read this prescription is unavailable."
        )
    if len(ciphertext) < 13:
        raise PrescriptionEncryptionError("Encrypted prescription content is invalid.")
    try:
        return AESGCM(key).decrypt(ciphertext[:12], ciphertext[12:], associated_data)
    except InvalidTag as error:
        raise PrescriptionEncryptionError(
            "Encrypted prescription content could not be verified."
        ) from error


def encrypt_json(value: Any, associated_data: bytes, key_version: str | None = None) -> tuple[str, bytes]:
    version, keys = _keyring()
    if key_version is not None:
        if key_version not in keys:
            raise PrescriptionEncryptionError(
                "The key needed to protect this prescription is unavailable."
            )
        version = key_version
    plaintext = json.dumps(value, separators=(",", ":"), ensure_ascii=True).encode("utf-8")
    nonce = os.urandom(12)
    ciphertext = nonce + AESGCM(keys[version]).encrypt(nonce, plaintext, associated_data)
    return version, ciphertext


def decrypt_json(ciphertext: bytes, associated_data: bytes, key_version: str) -> Any:
    try:
        return json.loads(decrypt_bytes(ciphertext, associated_data, key_version))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise PrescriptionEncryptionError(
            "Encrypted prescription data could not be decoded."
        ) from error
