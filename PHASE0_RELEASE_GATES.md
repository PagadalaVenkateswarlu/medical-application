# Phase 0 CI, region, and mock-mode gates

Status: Approved by product owner, 2026-12-07.

This final Phase 0 artifact describes how future changes will be checked and
how local mock-only development will be kept separate from deployment. It does
not add or change application behavior. Existing customer, store, identity,
inventory, ordering, privacy, and cabinet flows remain the baseline; new
features must be additive, separately testable, and feature-gated where
appropriate.

## Current repository baseline

- `cloudbuild.yaml` already runs backend compilation, offline Alembic SQL
  generation, backend unit tests, frontend dependency audit, lint, build, and
  frontend/API container builds.
- The repository has GKE/Cloud SQL deployment templates, but no
  `.github/workflows` CI pipeline was found. Cloud Build is the existing CI
  path; this proposal does not add a competing GitHub Actions workflow.
- Kustomize intentionally leaves the API Deployment and Ingress out of the
  base set so they can be applied only after migration and database-grant
  checks. Cloud Build does not provision infrastructure or deploy the service.
- Deployment templates currently target `asia-south1`. This is a configuration
  target, not proof of data residency or a verified production environment.
- Existing development bypasses and provider-backed AI routes must retain
  their current explicit feature/environment guards. CI must use synthetic
  fixtures and must not require real provider credentials.

## Implemented release-policy slice

The approved first slice adds `scripts/check_release_policy.py` and runs it at
the start of the existing Cloud Build backend step. It checks the configured
production environment and Vertex AI location, the Artifact Registry and Cloud
SQL regions in the current deployment/build templates, and rejects enabled
development-auth bypass flags in Kubernetes manifests or the CI environment.
Focused synthetic tests cover accepted configuration and rejection cases.

This static check does not verify provisioned cloud resources or prove data
residency. Separate mock-provider enforcement, rendered-manifest validation,
placeholder rejection at deployment time, and external infrastructure
verification remain future gates; do not treat them as implemented by this
slice.

## Proposed CI gates

Keep all existing Cloud Build checks. Add the following gates before container
publication; none should require customer data, secret values, or live
provider calls.

1. **Environment and mock isolation**
   - Backend unit tests use `APP_ENV=test`, synthetic databases/fixtures, and no
     live Identity Platform, Vertex AI, Claude, Maps, SMS, payment, storage, or
     notification credentials.
   - Test doubles must be selected explicitly. Provider errors remain visible;
     a missing provider must not silently return mock success.
   - Reject production configuration that enables `DEV_AUTH_BYPASS`,
     `VITE_DEV_AUTH_BYPASS`, local-demo write paths, or mock provider adapters.
     Existing local demo behavior remains development-only and read-only.
   - Test authorization, tenant isolation, consent boundaries, migration
     reversibility/compatibility where supported, and fail-closed safety
     behavior before packaging images.

2. **India-region configuration guard**
   - Validate that regional GCP resources and regional model configuration in
     deployment manifests remain in `asia-south1` unless a reviewed exception
     is recorded in this policy.
   - Explicitly distinguish global resources from regional ones; do not
     blindly reject global HTTPS, DNS, IAM, or identity resources for lacking
     an India region.
   - Reject unresolved `__REQUIRED_...__` deployment placeholders at any
     future deployment stage. Placeholder rejection is not required for local
     builds that do not deploy.
   - Later, deployment automation may query cloud resource configuration and
     fail if provisioned database, object storage, logs, backups, or model
     endpoints violate the approved region policy. Static manifest checks
     alone cannot establish residency.

3. **Migration, manifest, and build safety**
   - Preserve offline migration generation and unit tests; do not run a live
     schema migration from pull-request CI.
   - Validate rendered Kubernetes resources and require the API and Ingress
     deployment gates to remain separate from the base Kustomize apply.
   - Verify runtime database identities remain non-owner and never receive
     `BYPASSRLS`; verify migration identity is separate from application
     runtime.
   - Build images only after checks pass. Image publication is not
     authorization to deploy, enable real-data access, or claim production
     readiness.

## Additive change contract

- Keep current React/Vite + Capacitor, FastAPI, PostgreSQL, Identity Platform,
  routes, and existing user journeys. Do not migrate to Expo/Express or replace
  working auth, catalog, orders, or privacy flows as part of feature work.
- Add new routes, tables, jobs, flags, and screens alongside current ones.
  Preserve current API response shapes and database records; use forward-only
  migrations with explicit compatibility and rollback notes.
- Do not enable a new feature for existing users until its server-side flag,
  tenant/role checks, consent, audit, failure behavior, and test coverage are
  complete.
- Keep current non-medical and commerce behavior intact. AI remains opt-in,
  allowlisted, mock-only in development, and unable to make clinical,
  dispensing, payment, or safety decisions.
- During implementation, compare old and new user journeys and run focused
  regression tests for existing flows touched by each slice.

## Implementation sequence after approval

Proceed in small, reviewable increments following the already approved
architecture and product order:

1. Identity and account workflows: retain verified email and existing linked
   phone OTP; add only missing behavior after API and role checks are tested.
2. Cabinet and medicine logging: extend the existing private, consent-gated
   cabinet and fail-closed safety engine; do not enable redistribution or
   listing without verified legal/policy prerequisites.
3. Nearby discovery: build on existing location-first public pharmacy search;
   preserve customer-location minimization and never infer therapeutic
   substitution.
4. Requests and fulfillment: extend existing order/sourcing requests through
   explicit state transitions; do not imply payment, reservation, pickup, or
   delivery without an approved provider and operational workflow.
5. Notifications: use a local deterministic adapter until provider, template,
   consent, rate-limit, and delivery-failure behavior are approved.
6. Administration: add narrowly scoped review workflows with server-side role
   enforcement, audit history, and separation of duties.

At each increment, run its focused tests plus the relevant existing-flow
regressions. Only consider deployment after all implementation tests pass,
mock paths are disabled in production builds, the region guard passes, and the
separate staging, legal, privacy, security, and operational gates are satisfied.
Passing CI is not evidence of legal compliance, data residency, or production
readiness.
