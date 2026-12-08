"""Check deployment-region and local-only settings before image builds."""

from __future__ import annotations

import os
import re
import sys
from collections.abc import Mapping
from pathlib import Path


EXPECTED_REGION = "asia-south1"
REGISTRY_FILES = (
    "cloudbuild.yaml",
    "deploy/k8s/30-frontend.yaml",
    "deploy/k8s/35-schema-migration.yaml",
    "deploy/k8s/40-api.yaml",
    "deploy/k8s/45-retention-cronjob.yaml",
)
CLOUD_SQL_FILES = (
    "deploy/k8s/35-schema-migration.yaml",
    "deploy/k8s/40-api.yaml",
    "deploy/k8s/45-retention-cronjob.yaml",
)
PRODUCTION_FORBIDDEN_FLAGS = (
    "DEV_AUTH_BYPASS",
    "VITE_DEV_AUTH_BYPASS",
    "VITE_DEMO_BUILD",
    "VITE_LOCAL_DEMO_DATA",
    "ALLOW_SYNTHETIC_DATA",
    "RETENTION_POLICY_APPROVED",
)
_REGISTRY_REGION = re.compile(r"([a-z0-9-]+)-docker\.pkg\.dev/")
_CLOUD_SQL_REGION = re.compile(
    r"__REQUIRED_PROJECT_ID__:([^:\s]+):__REQUIRED_CLOUD_SQL_INSTANCE__"
)
_ENABLED_VALUES = frozenset({"1", "true", "yes", "on"})


def _section_values(text: str, section: str) -> dict[str, list[str]]:
    lines = text.splitlines()
    section_start = next(
        (index for index, line in enumerate(lines) if line == f"{section}:"),
        None,
    )
    if section_start is None:
        return {}

    values: dict[str, list[str]] = {}
    for line in lines[section_start + 1 :]:
        if line and not line[0].isspace():
            break
        match = re.fullmatch(r"  ([A-Za-z0-9_]+):[ \t]*(.*?)[ \t]*", line)
        if match:
            values.setdefault(match.group(1), []).append(
                _unquote(match.group(2))
            )
    return values


def _unquote(value: str) -> str:
    if len(value) >= 2 and value[0] == value[-1] and value[0] in {"'", '"'}:
        return value[1:-1]
    return value


def _enabled(value: str) -> bool:
    return _unquote(value.strip()).casefold() in _ENABLED_VALUES


def _deployment_local_mode_errors(path: Path) -> list[str]:
    errors: list[str] = []
    lines = path.read_text(encoding="utf-8").splitlines()
    for index, line in enumerate(lines):
        direct_setting = re.match(
            r"^\s*(DEV_AUTH_BYPASS|VITE_DEV_AUTH_BYPASS|VITE_DEMO_BUILD|VITE_LOCAL_DEMO_DATA|ALLOW_SYNTHETIC_DATA|RETENTION_POLICY_APPROVED):\s*(.*?)\s*$",
            line,
        )
        if direct_setting and _enabled(direct_setting.group(2)):
            errors.append(
                f"{path}: {direct_setting.group(1)} must not be enabled."
            )
            continue

        env_setting = re.match(r"^\s*-\s*name:\s*(\S+)\s*$", line)
        if not env_setting or env_setting.group(1) not in PRODUCTION_FORBIDDEN_FLAGS:
            continue
        for following_line in lines[index + 1 :]:
            if re.match(r"^\s*-\s*name:", following_line):
                break
            value_setting = re.match(r"^\s*value:\s*(.*?)\s*$", following_line)
            if value_setting and _enabled(value_setting.group(1)):
                errors.append(
                    f"{path}: {env_setting.group(1)} must not be enabled."
                )
                break
    return errors


def check_release_policy(
    root: Path,
    environ: Mapping[str, str] | None = None,
) -> list[str]:
    """Return policy violations found in deployment configuration and CI env."""
    root = Path(root)
    errors: list[str] = []
    config_path = root / "deploy/k8s/10-config.yaml"
    if not config_path.is_file():
        return [f"Required deployment config is missing: {config_path}."]

    config_values = _section_values(
        config_path.read_text(encoding="utf-8"), "data"
    )
    for key, expected in (
        ("APP_ENV", "production"),
        ("VERTEX_AI_LOCATION", EXPECTED_REGION),
    ):
        values = config_values.get(key, [])
        if len(values) != 1 or values[0].casefold() != expected.casefold():
            errors.append(
                f"{config_path}: data.{key} must be set exactly once to "
                f"{expected!r}."
            )

    for relative_path in REGISTRY_FILES:
        path = root / relative_path
        if not path.is_file():
            errors.append(f"Required regional build/deployment file is missing: {path}.")
            continue
        regions = _REGISTRY_REGION.findall(path.read_text(encoding="utf-8"))
        if not regions:
            errors.append(
                f"{path}: expected a regional Artifact Registry image reference."
            )
        elif any(region != EXPECTED_REGION for region in regions):
            errors.append(
                f"{path}: Artifact Registry images must use {EXPECTED_REGION}."
            )

    for relative_path in CLOUD_SQL_FILES:
        path = root / relative_path
        if not path.is_file():
            continue
        regions = _CLOUD_SQL_REGION.findall(path.read_text(encoding="utf-8"))
        if not regions:
            errors.append(
                f"{path}: expected a regional Cloud SQL instance connection."
            )
        elif any(region != EXPECTED_REGION for region in regions):
            errors.append(
                f"{path}: Cloud SQL instances must use {EXPECTED_REGION}."
            )

    for path in sorted((root / "deploy/k8s").glob("*.yaml")):
        errors.extend(_deployment_local_mode_errors(path))

    ci_environment = os.environ if environ is None else environ
    for flag in PRODUCTION_FORBIDDEN_FLAGS:
        if _enabled(ci_environment.get(flag, "")):
            errors.append(f"CI environment must not enable {flag}.")
    if ci_environment.get("SYNTHETIC_TEST_USER_IDS", "").strip():
        errors.append("CI environment must not configure synthetic staging user IDs.")
    return errors


def main() -> int:
    repository_root = Path(__file__).resolve().parents[1]
    errors = check_release_policy(repository_root)
    if errors:
        print("Release policy checks failed:", file=sys.stderr)
        for error in errors:
            print(f"- {error}", file=sys.stderr)
        return 1
    print(
        "Release policy checks passed "
        f"(deployment region: {EXPECTED_REGION}; development auth and local demo flags: disabled)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
