# FastAPI service

The API is designed for Google Cloud Identity Platform ID tokens and PostgreSQL. It uses the compatible Firebase Admin SDK for token verification and account administration; no separate Firebase project or service is required. It does not expose a SQLite fallback. Store-owner, staff, and customer endpoints require a verified email and the appropriate account role. A phone number linked by SMS OTP is an additional identity credential only; phone-only API sessions are not supported. Staff section grants are stored on the owner-scoped invitation and checked by the API on workspace reads and sales writes; owner-only customer, financial-history, privacy, and team endpoints remain unavailable to staff. Platform administrators require a trusted `platform_admin` custom claim and an MFA second-factor claim; existing user roles do not require MFA by default.

## Local development

1. Enable Identity Platform in a non-production Google Cloud project and enable email/password. Configure authorized domains and email verification. Store and customer sign-in need not require MFA; platform-admin sessions are rejected by the API unless the verified ID token carries an MFA second-factor claim.
2. Create a local PostgreSQL database. Connect to it as a database administrator and create the grant-target roles before applying migrations:

   ```sql
   DO $$
   BEGIN
       IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_runtime') THEN
           CREATE ROLE app_runtime NOLOGIN;
       END IF;
       IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_retention') THEN
           CREATE ROLE app_retention NOLOGIN;
       END IF;
   END
   $$;
   ```

   For local development, the `DATABASE_URL` below may use your local schema-owner login. If you run the API or retention job as these roles, configure login credentials and apply the least-privilege grants documented in the root README. Production roles must be provisioned separately; do not use `NOLOGIN` roles there.
3. Configure:

   ```powershell
   $env:APP_ENV = "development"
   $env:GOOGLE_CLOUD_PROJECT = "your-test-project-id"
   $env:VERTEX_AI_LOCATION = "asia-south1"
   $env:VERTEX_AI_MODEL = "gemini-3.5-flash"
   $env:DATABASE_URL = "postgresql+psycopg://user:password@localhost:5432/medicine"
   $env:DB_SSLMODE = "prefer"
   $env:ALLOWED_ORIGINS = "http://localhost:5173"
   ```

4. Install dependencies and apply the schema as the local migration/schema owner:

   ```powershell
   py -m pip install -r backend\requirements.txt
   $env:PYTHONPATH = "backend"
   alembic -c backend\alembic.ini upgrade head
   uvicorn app.main:app --app-dir backend --reload
   ```

### Backend tests

Install the development test dependency and run the regression suite from the
repository root:

```sh
python -m pip install -r backend/requirements-dev.txt
PYTHONPATH=backend python -m pytest backend/tests -q
```

The Firebase Admin SDK and optional Vertex AI integration obtain Google Cloud Application Default Credentials from `gcloud auth application-default login` locally. Set `GOOGLE_CLOUD_PROJECT` to the same GCP project, enable the Vertex AI API, and grant the local principal the required Vertex AI permissions before enabling AI assist. Never check credentials into the repository.

### Feature flags and Phase 0 consent records

`GET /api/features` returns server-side feature states. New roadmap flags in
`.env.example` default to false; set them only in the API environment, never as
`VITE_*` values. The new consent/audit migration is `20261206_0014`; apply it
with the normal forward-only Alembic upgrade before deploying the API and
verify that the migration granted only the required runtime access. Customer
consent endpoints require a verified customer account. Consent records include
only purpose, notice version, and timestamps; customer audit records contain
actor/resource metadata, not request bodies or clinical notes. Consent reads
and changes are audited; future sensitive-record views/uploads must add audit
events in their own API paths.

The private cabinet is behind `FEATURE_MEDICINE_CABINET` (default false) and
uses the owner-scoped `medicine_cabinet_items` RLS policy. Migration
`20261207_0023` adds quantity, package/storage condition, batch, and medicine
flags while leaving existing values unknown rather than assuming old records
are sealed or safe. The safety engine defaults to country `IN`, a configurable
90-day expiry threshold, and no listing permission. `MEDICINE_SHARE_COUNTRY_ALLOW_LISTINGS`
is a policy switch only; it is not legal approval and does not create sharing
routes. No authoritative recall feed or real clinic verification exists, so
the API returns a blocking recall-check-unavailable reason for every cabinet
item. The admin-only manual recall registry is not connected to cabinet
matching or safety decisions. It requires migration `20261207_0024`,
`FEATURE_MEDICINE_RECALL_ADMIN=true`, a verified `platform_admin` custom claim,
and an MFA second-factor claim. Recall sources use HTTPS but are not
independently validated or authoritative.

Migration `20261207_0025` adds a **local development-only mock clinic and
pharmacy verification workflow**. Set both `APP_ENV=development` and
`FEATURE_CLINIC_VERIFICATION_MOCK=true` for local tests. Synthetic staging
may enable it only with `APP_ENV=staging`, `ALLOW_SYNTHETIC_DATA=true`, and
the configured `SYNTHETIC_TEST_USER_IDS` allowlist; use the isolated staging
overlay and test identities only. The owner profile form records business/
license metadata plus the selected file's MIME type and size only.
File bytes, filenames, and document contents are never sent or stored. The
admin queue requires the verified `platform_admin` claim and MFA. Its mock
decisions do not verify a license, populate a trusted-clinic status, change
medicine-safety results, or enable public listing/sharing/transfer routes.
Production must keep the flag false. Cabinet entries are manual.
Cabinet item responses include an `expiry_reminder` object in the 30-day
window (8–30 days remaining) or 7-day window (0–7 days remaining), and `null`
outside those windows. The customer UI displays these when the cabinet is
opened; there is no background job or SMS/remote-push delivery.

Migration `20261216_0026` adds encrypted cabinet-photo storage with an
independent `medicine_cabinet_photo` consent. Photos are encrypted with the
AES-256-GCM keyring configured by `PRESCRIPTION_ENCRYPTION_KEY_FILE`, stored
in PostgreSQL, and scoped by customer RLS. Photo access is audited. Revoking
photo consent deletes the photos; deleting an item or cabinet consent deletes
its associated photo. The UI will not upload a photo without the separate
consent. Local OCR uses the `tesseract` executable on the API host (`eng`
language); it does not call an external service, and extracted text is a
temporary, untrusted draft that the customer must verify and enter manually.
The API container installs Tesseract. For local macOS development, install it
with `brew install tesseract`. Set `PRESCRIPTION_ENCRYPTION_KEY_FILE` to the
existing keyring file outside the repository. If the keyring or executable is
unavailable, the API reports that capability as unavailable and rejects the
relevant operation; it never stores an unencrypted fallback.

Migration `20261217_0027` adds optional owner-managed public medicine-pack
photos. The owner can upload only for a publicly listed medicine; the API
accepts JPEG/PNG/WebP up to 5 MB, validates the bytes, strips metadata by
re-encoding to WebP, and writes versioned objects to the dedicated
`MEDICINE_IMAGE_BUCKET`. The bucket is intentionally public-read because
catalog images are public, while the API Workload Identity receives only
object-create/delete permissions on that bucket. Configure a separate bucket
with uniform bucket-level access and a bucket-scoped `allUsers` object-viewer
binding; do not place prescriptions or customer/private uploads there. Owners
must have commercial rights to each uploaded image and must not include
customer labels or personal information. The local demo stores mock pack
photos in browser IndexedDB only and never contacts Cloud Storage.

Order requests continue to appear in the owner dashboard. In
`APP_ENV=development`, order-alert email delivery defaults to local-only even
if SendGrid credentials are present. Set `ORDER_NOTIFICATION_MODE=provider`
only when intentionally testing the external email provider. SMS and remote
push adapters are not configured.

`FEATURE_PRESCRIPTION_SCAN` defaults to false. While it is off, customers
cannot upload prescriptions and the owner review queue is unavailable. The
owner's Online orders page displays this disabled state; after applying the
prescription migrations, set the flag in the backend environment and restart
the API to enable the flow. Do not expose this setting as a `VITE_*` variable.

### Advanced security baseline

`FEATURE_ADVANCED_SECURITY=false` disables all new baseline controls. When
enabled, mutation requests are limited per bearer subject or client IP, and
the API adds stricter cache and browser security headers. Privileged roles can
optionally require an MFA second-factor claim with
`ADVANCED_SECURITY_REQUIRE_MFA=true`; choose roles with
`ADVANCED_SECURITY_MFA_ROLES=owner,staff`. Platform administrators always
require an MFA second-factor claim independently of this optional setting.
The app cannot enroll Identity Platform authenticators; configure and test MFA
in Identity Platform before provisioning platform-admin claims. These controls are additive and do not replace
Cloud Armor, distributed rate limiting, key management, restore testing or a
professional security assessment.

The feature-flagged customer catalog assistant calls the Claude gateway through
`POST /api/ai/chat`. It requires both `FEATURE_AI_CHAT=true` and
`FEATURE_CLAUDE_CATALOG_MATCH=true`, a verified customer, and persisted
`ai_chat` consent. It only returns IDs from the selected store's public
catalog; the raw prompt is not retained, and symptom/medical-advice questions
receive a fixed human handoff without a model call. The gateway sends only
sanitized matching terms and retrieved public listing names to Claude.
Product-name terms can still reveal health interests, so do not enable this
feature with real customer data until privacy and legal review is complete.
Existing Vertex catalog search and store-chat behavior remains unchanged.
Configure any Claude key only in the backend environment or Secret Manager
file mount. The in-process limiter is per-replica, not a production-wide quota;
Cloud Armor and a shared rate-limit store are still required before public
rollout. Never send reports, prescriptions, identity, contact, address, or
order data to this gateway.

### Synthetic local demo data

To explore the store sections before onboarding real customers, run `scripts/seed_local_demo.py` with the same database environment as the local API and with `APP_ENV=development` and `DEV_AUTH_BYPASS=true`. The script only accepts the loopback `medicine_demo` database, the non-owner `app_runtime` role, and an otherwise empty local store; it refuses to mix fixtures with existing customer or transaction records and is safe to rerun.

The fixture store, medicine names, contact values, customer records, requests, messages, and financial entries are synthetic and visibly marked `DEMO`. The sample storefront is enabled only in the local database. No notification email or external request is sent by the seed script. Keep this database disposable and separate from any environment that contains real customer data; do not enable development authentication or seed fixtures in staging or production.

For the private medicine cabinet, set `FEATURE_MEDICINE_CABINET=true` in the
local API environment and run `scripts/seed_medicine_cabinet_demo.py` with the
same database settings. It also requires `APP_ENV=development`,
`DEV_AUTH_BYPASS=true`, and the loopback `medicine_demo` database with the
non-owner `app_runtime` role. It inserts synthetic examples for expiry,
opened/refrigerated packs, prescription review, and unknown details. It never
creates a consent record; grant cabinet consent explicitly in the local app to
view the fixtures. It refuses to mix fixtures with other cabinet records.
Sharing stays blocked, and no real provider keys or external services are used.

The local admin panel is available using the synthetic platform-admin role
only when both `VITE_DEV_AUTH_BYPASS=true` in the Vite development client and
`APP_ENV=development` plus `DEV_AUTH_BYPASS=true` in the API are set. Set
`FEATURE_MEDICINE_RECALL_ADMIN=true` and apply migration `20261207_0024` to
exercise it. Never enable the development role or this workflow with real
data. Production custom claims must be assigned only by a trusted
Identity Platform administrator after MFA enrollment and operational review.

## Production

Use the provided Docker and GKE scaffold. The API builds its SQLAlchemy URL from the mounted `DB_USER_FILE`/`DB_PASSWORD_FILE`, database host/name, and the Cloud SQL Auth Proxy endpoint. Do not put database credentials in ConfigMaps or frontend variables. Use a distinct non-owner `app_runtime` PostgreSQL login for the API, `medicine_migrator` only for Alembic, and `app_retention` only for the suspended retention Job. Keep `app_runtime` non-superuser, without `BYPASSRLS`, and without ownership of RLS-protected tables.

The API sets `app.user_id` transaction-locally from a verified Identity Platform UID, and each business request requires a verified email and the appropriate owner/staff role. Run the provided Alembic Job explicitly with a separate migration identity; do not make every API replica run schema upgrades. Apply the documented grants to runtime and retention roles after migrations. Keep DB pool sizes within Cloud SQL connection limits and size the proxy/API replicas together.

## Current limitations

- The schema normalizes medicines, customers, sales, purchases, privacy settings, and audit events. Notes, notifications, and provider placeholders remain JSONB collections.
- Manual public catalog search uses `POST /api/public/catalog` with medicine text, city/locality, and PIN in a validated JSON body rather than a URL. A location-only request returns participating store profiles first; a medicine query then returns those stores with matching listed availability where present. Stores without a matching listing remain visible so customers can request sourcing from a store in the selected location. Each owner manages their own public storefront profile. Owners must set the city/locality and PIN in their storefront profile.
- Customers may separately opt in to a nearby search. A POST request carries the browser's current coordinates (not persisted in application tables); the API uses a 25 km radius and returns the nearest 100 enabled stores that have owner-supplied coordinates. Customer latitude/longitude are not returned. Owners can capture their device coordinates or enter them manually in the storefront profile; coordinate fields are optional and must be supplied as a valid pair. Manual city/PIN search includes stores without coordinates.
- Optional AI assist is off by default and requires explicit customer opt-in plus a verified customer account. Exact database matches stay local. For a no-match search, the API first retrieves spelling-close listings from the selected area, enforces any requested strength and dosage form, and sends only the sanitized product-name words plus up to 40 public listing names to Gemini for structured ID verification. Only IDs from those retrieved listings can be returned; synonyms, substitutions, and generated medical advice are disallowed. Store-support intents use fixed local rules. Raw chat text is never sent; if a customer chat includes a possible medicine name, only the sanitized matching words and retrieved public listings may be sent under the same opt-in. Unmatched query text, customer identity, contact details, addresses, and orders are not included in model requests. The medicine name itself can reveal sensitive information, so matching remains opt-in. Medical/symptom keyword checks are not complete moderation, and customers are told not to enter symptoms or personal details. AI matching does not search the internet.
- Customers can submit non-binding catalog or medicine-sourcing requests, including a private screenshot and delivery details. The assigned store can issue a manual bill with item prices, delivery, tax, and payment instructions; no payment is captured online. Request creation rejects a store outside the customer's selected city/locality and PIN.
- Sourcing screenshots are stored on the private order record in PostgreSQL and exposed only to the requesting customer and assigned store. There is no object-storage lifecycle, automated image scanning, or prescription-file workflow.
- Prescription photo and review routes are simulation-only in development and allowlisted synthetic staging. Synthetic uploads skip external AI extraction; mock decisions do not verify pharmacist credentials or authorize dispensing. Production disables the routes, rejects prescription-required catalog orders, and blocks confirmation/completion where pharmacist review is required. Do not enter real prescription/medical records; keep regulated flows disabled pending qualified pharmacy/legal review and the required controls. Any encrypted-media configuration does not mean these workflows are production-ready.
- Order notification email is optional and contains only a prompt to review the owner dashboard; order/customer data and invoices are not sent by email. When configured, the selected store's notification email is used, falling back to its contact email. The owner inbox polls for new requests every 15 seconds while open. Customer bills are downloadable from their account.
- The new customer order/chat tables use RLS for owner/customer access. The retention job is suspended and also refuses to access the database unless `RETENTION_POLICY_APPROVED=true`; do not set this flag until counsel-approved retention periods and operational controls are in place.
- Customer identity data and linked medicine sales are highly sensitive. Do not use real data until cross-tenant isolation, consent, retention, deletion, backups, and incident-response paths pass staging tests and qualified legal review. Email/password-only authentication is a security tradeoff; use a unique strong password, verified email, and abuse protections.
- API responses are marked `no-store` and include browser hardening headers. The frontend security policy does not load third-party fonts; it explicitly permits same-origin location and display capture for the optional nearby-pharmacy and screenshot flows.
- Vertex AI requests use the API workload's Google credentials, not an API key. Configure `VERTEX_AI_LOCATION` and `VERTEX_AI_MODEL`, enable `aiplatform.googleapis.com`, grant only the API workload identity `roles/aiplatform.user`, and set budget, quota, and Cloud Armor protections before public use. Vertex AI billing is usage-based; budgets are alerts, not hard caps. A regional endpoint is not a data-residency guarantee. Review current model availability and Google Cloud data-use terms before processing customer data.
- Identity Platform configuration is managed by a project administrator. For password-only sign-in, ensure the project does not require MFA and remove any enrolled second factors from existing accounts using supported account-management tools. Email verification is still enforced by the API.
- The initial schema and RLS policies are PostgreSQL-specific. Add reviewed, forward-only Alembic revisions for later schema changes; do not use `create_all()` in production.
- The retention CronJob is suspended by default. Keep it suspended until anonymization/deletion periods have been reviewed, tested with disposable data, and validated against backup restoration and legal/accounting retention requirements.
