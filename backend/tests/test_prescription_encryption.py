import json
import os
import tempfile
import unittest

from app.prescription_encryption import (
    PrescriptionEncryptionError,
    decrypt_bytes,
    encrypt_bytes,
)


class PrescriptionEncryptionTests(unittest.TestCase):
    def setUp(self):
        fd, self.keyring_path = tempfile.mkstemp()
        os.close(fd)
        with open(self.keyring_path, "w", encoding="utf-8") as keyring:
            json.dump(
                {
                    "active_version": "v1",
                    "keys": {
                        "v1": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="
                    },
                },
                keyring,
            )
        self.previous_keyring = os.environ.get("PRESCRIPTION_ENCRYPTION_KEY_FILE")
        os.environ["PRESCRIPTION_ENCRYPTION_KEY_FILE"] = self.keyring_path

    def tearDown(self):
        os.unlink(self.keyring_path)
        if self.previous_keyring is None:
            os.environ.pop("PRESCRIPTION_ENCRYPTION_KEY_FILE", None)
        else:
            os.environ["PRESCRIPTION_ENCRYPTION_KEY_FILE"] = self.previous_keyring

    def test_encrypt_decrypt_round_trip(self):
        version, ciphertext = encrypt_bytes(
            b"encrypted prescription",
            b"prescription-scan:123:image",
        )
        plaintext = decrypt_bytes(
            ciphertext,
            b"prescription-scan:123:image",
            version,
        )
        self.assertEqual(plaintext, b"encrypted prescription")

    def test_associated_data_is_verified(self):
        version, ciphertext = encrypt_bytes(
            b"encrypted prescription",
            b"prescription-scan:123:image",
        )
        with self.assertRaises(PrescriptionEncryptionError):
            decrypt_bytes(
                ciphertext,
                b"prescription-scan:999:image",
                version,
            )


if __name__ == "__main__":
    unittest.main()
