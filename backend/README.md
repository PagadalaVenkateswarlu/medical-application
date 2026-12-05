# FastAPI service

The API is designed for Google Cloud Identity Platform ID tokens and PostgreSQL. It uses the compatible Firebase Admin SDK for token verification and account administration; no separate Firebase project or service is required. It does not expose a SQLite fallback. Store-owner, staff, and customer endpoints require a verified email and the appropriate account role. Staff section grants are stored on the owner-scoped invitation and checked by the API on workspace reads and sales writes; owner-only customer, financial-history, privacy, and team endpoints remain unavailable to staff. No MFA claim is required.

## Local development

1. Enable Identity Platform in a non-production Google Cloud project and enable email/password. Configure authorized domains and email verification; do not require MFA if password-only sign-in is desired.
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

The Firebase Admin SDK and optional Vertex AI integration obtain Google Cloud Application Default Credentials from `gcloud auth application-default login` locally. Set `GOOGLE_CLOUD_PROJECT` to the same GCP project, enable the Vertex AI API, and grant the local principal the required Vertex AI permissions before enabling AI assist. Never check credentials into the repository.

### Synthetic local demo data

To explore the store sections before onboarding real customers, run `scripts/seed_local_demo.py` with the same database environment as the local API and with `APP_ENV=development` and `DEV_AUTH_BYPASS=true`. The script only accepts the loopback `medicine_demo` database, the non-owner `app_runtime` role, and an otherwise empty local store; it refuses to mix fixtures with existing customer or transaction records and is safe to rerun.

The fixture store, medicine names, contact values, customer records, requests, messages, and financial entries are synthetic and visibly marked `DEMO`. The sample storefront is enabled only in the local database. No notification email or external request is sent by the seed script. Keep this database disposable and separate from any environment that contains real customer data; do not enable development authentication or seed fixtures in staging or production.

## Production

Use the provided Docker and GKE scaffold. The API builds its SQLAlchemy URL from the mounted `DB_USER_FILE`/`DB_PASSWORD_FILE`, database host/name, and the Cloud SQL Auth Proxy endpoint. Do not put database credentials in ConfigMaps or frontend variables. Use a distinct non-owner `app_runtime` PostgreSQL login for the API, `medicine_migrator` only for Alembic, and `app_retention` only for the suspended retention Job. Keep `app_runtime` non-superuser, without `BYPASSRLS`, and without ownership of RLS-protected tables.

The API sets `app.user_id` transaction-locally from a verified Identity Platform UID, and each business request requires a verified email and the appropriate owner/staff role. Run the provided Alembic Job explicitly with a separate migration identity; do not make every API replica run schema upgrades. Apply the documented grants to runtime and retention roles after migrations. Keep DB pool sizes within Cloud SQL connection limits and size the proxy/API replicas together.

## Current limitations

- The schema normalizes medicines, customers, sales, purchases, privacy settings, and audit events. Notes, notifications, and provider placeholders remain JSONB collections.
- Manual public catalog search uses `POST /api/public/catalog` with medicine text, city/locality, and PIN in a validated JSON body rather than a URL. A location-only request returns participating store profiles first; a medicine query then returns those stores with matching listed availability where present. Stores without a matching listing remain visible so customers can request sourcing from a store in the selected location. Each owner manages their own public storefront profile. Owners must set the city/locality and PIN in their storefront profile.
- Customers may separately opt in to a nearby search. A POST request carries the browser's current coordinates (not persisted in application tables); the API uses a 25 km radius and returns the nearest 100 enabled stores that have owner-supplied coordinates. Customer latitude/longitude are not returned. Owners can capture their device coordinates or enter them manually in the storefront profile; coordinate fields are optional and must be supplied as a valid pair. Manual city/PIN search includes stores without coordinates.
- Optional AI assist is off by default and requires explicit customer opt-in plus a verified customer account. Exact database matches do not call Vertex AI; when opted in, a no-match search or non-medical chat may send the entered text and up to 250 public medicine name/generic/brand fields to the configured Gemini model. No customer email, address, or order is sent. The model returns allowlisted catalog IDs or a restricted store-support intent; the API creates fixed, inventory-grounded replies and does not use generative medical advice. Medical/symptom keyword checks are not complete moderation, so customers are told not to enter symptoms or personal details. AI matching does not search the internet.
- Customers can submit non-binding catalog or medicine-sourcing requests, including a private screenshot and delivery details. The assigned store can issue a manual bill with item prices, delivery, tax, and payment instructions; no payment is captured online. Request creation rejects a store outside the customer's selected city/locality and PIN.
- Sourcing screenshots are stored on the private order record in PostgreSQL and exposed only to the requesting customer and assigned store. There is no object-storage lifecycle, automated image scanning, or prescription-file workflow.
- Prescription-required requests cannot be confirmed until a responsible pharmacist explicitly attests to review. This app does not verify pharmacist credentials or automate prescription review.
- Order notification email is optional and contains only a prompt to review the owner dashboard; order/customer data and invoices are not sent by email. When configured, the selected store's notification email is used, falling back to its contact email. The owner inbox polls for new requests every 15 seconds while open. Customer bills are downloadable from their account.
- The new customer order/chat tables use RLS for owner/customer access and the retention job can delete aged requests/messages using the configured customer retention period.
- Customer identity data and linked medicine sales are highly sensitive. Do not use real data until cross-tenant isolation, consent, retention, deletion, backups, and incident-response paths pass staging tests and qualified legal review. Email/password-only authentication is a security tradeoff; use a unique strong password, verified email, and abuse protections.
- API responses are marked `no-store` and include browser hardening headers. The frontend security policy does not load third-party fonts; it explicitly permits same-origin location and display capture for the optional nearby-pharmacy and screenshot flows.
- Vertex AI requests use the API workload's Google credentials, not an API key. Configure `VERTEX_AI_LOCATION` and `VERTEX_AI_MODEL`, enable `aiplatform.googleapis.com`, grant only the API workload identity `roles/aiplatform.user`, and set budget, quota, and Cloud Armor protections before public use. Vertex AI billing is usage-based; budgets are alerts, not hard caps. A regional endpoint is not a data-residency guarantee. Review current model availability and Google Cloud data-use terms before processing customer data.
- Identity Platform configuration is managed by a project administrator. For password-only sign-in, ensure the project does not require MFA and remove any enrolled second factors from existing accounts using supported account-management tools. Email verification is still enforced by the API.
- The initial schema and RLS policies are PostgreSQL-specific. Add reviewed, forward-only Alembic revisions for later schema changes; do not use `create_all()` in production.
- The retention CronJob is suspended by default. Keep it suspended until anonymization/deletion periods have been reviewed, tested with disposable data, and validated against backup restoration and legal/accounting retention requirements.
