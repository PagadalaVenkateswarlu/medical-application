import tempfile
import unittest
from pathlib import Path

from scripts.check_release_policy import check_release_policy


class ReleasePolicyTests(unittest.TestCase):
    def setUp(self):
        self.temporary_directory = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary_directory.name)
        self._write(
            "deploy/k8s/10-config.yaml",
            """apiVersion: v1
kind: ConfigMap
data:
  APP_ENV: production
  VERTEX_AI_LOCATION: asia-south1
""",
        )
        self._write("cloudbuild.yaml", self._registry_image())
        self._write(
            "deploy/k8s/30-frontend.yaml",
            self._registry_image(),
        )
        self._write(
            "deploy/k8s/35-schema-migration.yaml",
            self._registry_image() + self._cloud_sql_connection(),
        )
        self._write(
            "deploy/k8s/40-api.yaml",
            self._registry_image() + self._cloud_sql_connection(),
        )
        self._write(
            "deploy/k8s/45-retention-cronjob.yaml",
            self._registry_image() + self._cloud_sql_connection(),
        )

    def tearDown(self):
        self.temporary_directory.cleanup()

    def _write(self, relative_path, content):
        path = self.root / relative_path
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
        return path

    @staticmethod
    def _registry_image(region="asia-south1"):
        return f"image: {region}-docker.pkg.dev/project/repository/image:tag\n"

    @staticmethod
    def _cloud_sql_connection(region="asia-south1"):
        return (
            "            - __REQUIRED_PROJECT_ID__:"
            f"{region}:__REQUIRED_CLOUD_SQL_INSTANCE__\n"
        )

    def test_accepts_approved_region_and_disabled_auth_bypass(self):
        self.assertEqual(
            check_release_policy(self.root, {"APP_ENV": "test"}),
            [],
        )

    def test_rejects_non_india_vertex_ai_location(self):
        config_path = self.root / "deploy/k8s/10-config.yaml"
        config_path.write_text(
            config_path.read_text(encoding="utf-8").replace(
                "asia-south1", "us-central1"
            ),
            encoding="utf-8",
        )

        errors = check_release_policy(self.root, {})

        self.assertTrue(any("VERTEX_AI_LOCATION" in error for error in errors))

    def test_rejects_non_india_cloud_sql_region(self):
        path = self.root / "deploy/k8s/35-schema-migration.yaml"
        path.write_text(
            self._registry_image() + self._cloud_sql_connection("us-central1"),
            encoding="utf-8",
        )

        errors = check_release_policy(self.root, {})

        self.assertTrue(any("Cloud SQL instances" in error for error in errors))

    def test_rejects_enabled_auth_bypass_in_deployment_manifest(self):
        self._write(
            "deploy/k8s/10-config.yaml",
            """apiVersion: v1
kind: ConfigMap
data:
  APP_ENV: production
  VERTEX_AI_LOCATION: asia-south1
  DEV_AUTH_BYPASS: "true"
""",
        )

        errors = check_release_policy(self.root, {})

        self.assertTrue(any("DEV_AUTH_BYPASS" in error for error in errors))

    def test_rejects_enabled_demo_flags_in_deployment_manifest(self):
        for flag in (
            "VITE_DEMO_BUILD",
            "VITE_LOCAL_DEMO_DATA",
            "ALLOW_SYNTHETIC_DATA",
            "RETENTION_POLICY_APPROVED",
        ):
            with self.subTest(flag=flag):
                self._write(
                    "deploy/k8s/10-config.yaml",
                    f"""apiVersion: v1
kind: ConfigMap
data:
  APP_ENV: production
  VERTEX_AI_LOCATION: asia-south1
  {flag}: "true"
""",
                )

                errors = check_release_policy(self.root, {})

                self.assertTrue(any(flag in error for error in errors))

    def test_rejects_enabled_auth_bypass_in_ci_environment(self):
        for flag in (
            "DEV_AUTH_BYPASS",
            "VITE_DEV_AUTH_BYPASS",
            "VITE_DEMO_BUILD",
            "VITE_LOCAL_DEMO_DATA",
            "ALLOW_SYNTHETIC_DATA",
            "RETENTION_POLICY_APPROVED",
        ):
            with self.subTest(flag=flag):
                errors = check_release_policy(self.root, {flag: "TRUE"})
                self.assertTrue(any("CI environment" in error for error in errors))
        self.assertTrue(
            any(
                "synthetic staging user IDs" in error
                for error in check_release_policy(
                    self.root, {"SYNTHETIC_TEST_USER_IDS": "test-user"}
                )
            )
        )

    def test_rejects_enabled_frontend_auth_bypass_in_kubernetes_environment(self):
        self._write(
            "deploy/k8s/30-frontend.yaml",
            """apiVersion: apps/v1
kind: Deployment
spec:
  template:
    spec:
      containers:
        - name: frontend
          env:
            - name: VITE_DEV_AUTH_BYPASS
              value: "true"
          image: asia-south1-docker.pkg.dev/project/repository/image:tag
""",
        )

        errors = check_release_policy(self.root, {})

        self.assertTrue(any("VITE_DEV_AUTH_BYPASS" in error for error in errors))

    def test_rejects_non_india_artifact_registry(self):
        self._write(
            "deploy/k8s/30-frontend.yaml",
            self._registry_image("us-central1"),
        )

        errors = check_release_policy(self.root, {})

        self.assertTrue(any("Artifact Registry" in error for error in errors))


if __name__ == "__main__":
    unittest.main()
