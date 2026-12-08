# Venkateswara Medical Store

React/Vite frontend with Google Cloud Identity Platform and a FastAPI/PostgreSQL API. Identity Platform is the sole end-user authentication service; its compatible Firebase Web/Admin SDKs are client and server libraries, not a separate Firebase project or service. The deployment scaffold targets Google Cloud in Mumbai (`asia-south1`): GKE Autopilot, Cloud SQL for PostgreSQL, Artifact Registry, Secret Manager, and the Cloud SQL Auth Proxy.

**This is deployment scaffolding, not authorization to store real customer or medicine-linked data.** There is no provisioned GCP project, verified production Identity Platform configuration, live PostgreSQL migration, restore test, independent security test, or legal review in this workspace. Prescription content and cabinet photos have field encryption when configured; customer contact, address, order, and chat data do not. Customer contact information linked to a medicine sale can reveal health information. Start with synthetic staging data only.

The India/Andhra Pradesh launch checklist is available at [`/compliance.html`](./public/compliance.html). It is informational, not legal advice or proof of licensing; each store and the platform operator must obtain qualified review and required approvals before launch.

## What is implemented

- Identity Platform email/password sign-up and sign-in, email verification, and password recovery. Signed-in store and customer accounts can link a phone number after SMS OTP verification and use OTP to sign in later; the phone must belong to an existing account with a verified email, and phone-only accounts cannot access the API. Email sign-in remains available. The API independently verifies Identity Platform ID tokens, revoked sessions, email verification, and account roles. Platform administrators require a verified email and an MFA second-factor claim; other existing roles retain their current sign-in flow.
- A feature-flagged private medicine cabinet supports manual medicine, strength, expiry-month, quantity, pack, storage, batch, and label-flag entry. After separate photo consent and encryption-key configuration, pack photos can be stored encrypted in PostgreSQL; revoking photo consent deletes them. Optional OCR uses local Tesseract on the API host and returns untrusted text for manual entry; it does not identify medicines or assess safety. The API returns a fail-closed safety assessment with configurable expiry thresholds and 30/7-day in-app expiry alerts when the cabinet is opened. These are not background notifications: SMS and remote push are unavailable. Local development suppresses order-email delivery by default; store requests remain visible in the dashboard. This is not a sharing/listing feature. Separate feature-gated admin panels manage manually entered recall records and a **synthetic-only mock clinic/pharmacy application workflow** in development or allowlisted staging, both with application audit events. Recall records are not checked against an authoritative live source and do not clear cabinet safety checks. The verification form sends only license metadata and selected-file MIME type/size; it does not upload file bytes or verify licensing. Mock decisions do not enable public listings or sharing. Country legal review, real license verification, background notifications, SMS, and remote push are not integrated.
- React data access through the authenticated FastAPI API; the browser no longer connects directly to the database.
- PostgreSQL models for stores, medicines, customers, sales, purchases, privacy requests, staff invitations, public order requests, store/customer availability messages, the isolated recall registry/audit log, and development mock clinic-verification applications/audit events.
- A customer catalog at `/shop` with location-first search using current location, Google Maps/Places selection, or a city/locality. Customers can browse participating stores and listed availability before signing in; a verified customer email is required to send an order or sourcing request. Each store manages its own public profile. Customers do not enter a PIN code. Nearby search is one-time and limited to 25 km; public pharmacy coordinates are shown as map pins when owners enable their storefront and save coordinates. Raw customer coordinates are used only for the search request and are not saved to their account or database. Medicine-name suggestions are limited to public listings in the selected area; a high-confidence, unambiguous spelling match is offered for the customer to select, not silently substituted. Customers should confirm the exact product and strength with the pharmacy. Optional customer-opt-in Vertex AI matching can verify obvious spelling errors against retrieved local listing names; it does not match synonyms or suggest substitutes. Store-support replies are fixed server templates, not model-generated medical advice.
- Medicine catalog searches use POST request bodies instead of URL query strings to avoid placing medicine terms and location data in browser history and routine URL access logs. Customer and owner pages use responsive layouts; production security headers allow the opt-in geolocation, screenshot-capture, and Google Maps flows.
- When a medicine has no available local match, customers can search the wider web and send a sourcing request with a captured/uploaded screenshot, quantity, and full delivery details to a selected pharmacy in their region. The selected store's owner inbox checks for new requests every 15 seconds; order-alert email goes to the store's configured notification email or contact email when SendGrid is configured. The pharmacy reviews the request, prepares a manually priced bill with payment instructions, and the customer can download it from their account. No online payment is collected.
- Store owners can search the web for an official manufacturer package insert, enter a plain-language summary of its uses, precautions, and possible side effects, and attest that a responsible pharmacist reviewed it. The source URL and review date accompany the summary in the store inventory and public medicine listings. The “How to use” section directs customers to the exact leaflet and a pharmacist/clinician rather than giving dosage or treatment instructions. This is manual entry, not automated web scraping or AI-generated medical content. The app does not verify pharmacist credentials, source authenticity, or clinical accuracy. Synthetic demo medicines intentionally have no medical summaries.
- Tenant ownership predicates in API queries and PostgreSQL row-level security (RLS). Runtime connections must use the non-owner `app_runtime` role; the dedicated `app_retention` role is restricted to the scheduled retention job.
- Transactional inventory changes, customer consent attestation and notice version, verified-request attestation for customer export/erasure, data exports, contact anonymization, audit history, and a suspended-by-default retention CronJob.
- Owner-controlled, expiring staff invitations with server-verified Identity Platform custom claims and database-backed section grants. Owners can grant inventory access (Overview, Inventory, and Out of stock) and/or current non-prescription sales entry. The API enforces these grants; sales-only staff receive only currently sellable stock. Customer details, transaction history, bills, purchases, reports, privacy tools, and team management remain owner-only.
- Owners can upload photos of exact medicine packs for publicly listed products. The API validates and converts JPEG/PNG/WebP uploads to WebP, limits input to 5 MB, and stores them in a dedicated Google Cloud Storage bucket. These product images are public marketplace content, not proof of stock or product equivalence; only upload assets with commercial-use rights and no patient/customer details.
- Non-root Docker images, HTTPS GKE Ingress scaffold, Workload Identity service accounts, Secret Manager CSI mounts, one-off migration Job, and Cloud Build image pipeline. Cloud Build checks deployment region and rejects enabled development-auth bypass settings before backend tests and image builds.
- Capacitor Android and iOS project scaffolding that packages the shared React/Vite app, including the customer storefront and owner/staff workspaces with role-based access. The mobile build requires HTTPS API and website origins; native-device authentication, location permission prompts, signing, store disclosures, and app review still need physical-device testing and account-specific setup.

## Guided product tour

The narrated walkthrough of customer and store pages is available from the [Berry-themed video player](./public/demo/index.html). It includes phone and laptop layouts, English captions, and a full-screen option.

The customer purchase-history view is an owner-only, read-only reference built from sales for which the customer agreed to have contact details stored. It does not recommend, preselect, or dispense a repeat medicine; the exact product and current eligibility must be reviewed again for every sale. Do not store diagnoses, prescriptions, or dosage instructions.

Safe AI expansion should stay operational: local or de-identified inventory demand and expiry summaries, with owner opt-in and explicit source data. Keep customer identity, contact, order, and health details out of model requests; do not add diagnosis, treatment, dose, or medicine-substitution features. Any new Vertex AI call needs a documented allowlist, fixed validated output, quotas, monitoring, and a non-AI fallback.

### Phase 0 AI and privacy foundation

The private medicine cabinet requires `FEATURE_MEDICINE_CABINET=true` and
migration `20261207_0023`. Expiry input accepts `MM/YYYY` and stores the final
calendar day of that month; the previous ISO date format remains accepted for
compatibility. Safety defaults use country `IN`, a 90-day minimum expiry window,
and `MEDICINE_SHARE_COUNTRY_ALLOW_LISTINGS=false`. Country, threshold, and
disclaimer can be configured per API deployment in `.env.example`, but
enabling the country setting does not authorize redistribution. The admin
recall registry requires migration `20261207_0024` and
`FEATURE_MEDICINE_RECALL_ADMIN=true`. Access requires a trusted Identity
Platform `platform_admin` custom claim and an MFA second-factor claim. Its
manual records are not matched to cabinet items or verified against an
authoritative source. No listing/transfer endpoint exists, and the API does
not clear any item for sharing. Use synthetic data only and obtain
country-specific legal/pharmacy review before changing policy or using real
data. Migration `20261207_0025` adds a mock clinic/pharmacy application and
audit queue for local development. It requires both
`APP_ENV=development` and `FEATURE_CLINIC_VERIFICATION_MOCK=true`; the owner
profile submits legal/license metadata and only the selected evidence file's
MIME type and byte size. The file contents never leave the browser. The
platform-admin review queue is MFA-protected, but mock approval is not real
licensing verification and is never used by cabinet safety, listing, or
transfer decisions. Keep the flag false outside local development.

The API now exposes server-side feature states at `GET /api/features`; all
roadmap flags default to disabled. Customer consent records and append-only
customer audit metadata are stored separately from health documents and
protected with PostgreSQL RLS. The consent API is customer-authenticated, and
the current records are limited to purpose, notice version, timestamps, and
resource metadata. The existing `audit_events` table and customer transaction
consent fields remain unchanged. Consent reads and changes are audited; later
sensitive-record reads/uploads must add their own audit events before the
corresponding feature is enabled.

A backend-only Claude gateway is present for allowlisted, public-catalog
matching. It requires the `claude_catalog_match` feature flag, a persisted
customer opt-in, a server-side secret, strict JSON validation with one retry,
emergency keyword blocking, and a bounded per-process request limit. The
feature-flagged customer catalog assistant uses a separate `/api/ai/chat` route
and requires persisted `ai_chat` consent; it can only return matches from the
selected pharmacy's public listings. It does not provide medical advice, and
the prompt is not retained by that route. Existing catalog and store-chat
behavior remains unchanged. A per-process limiter is not a shared production
quota; retain Cloud Armor protections and add a shared limiter before scaling
API replicas. The catalog-only route does not send reports, prescriptions,
clinical records, customer identity, contact, address, or order details to
Claude. Product-name terms can still reveal health interests, which is why the
feature requires explicit opt-in. This does not provide field-level
encryption, tamper-proof audit storage, or a full customer health data
export/deletion workflow; those remain prerequisites before storing medical
records.

## Accounts and things you must create

You need a Google account with permission to create a project and manage its billing, plus a registered domain whose DNS you can edit. You do **not** need a separate Firebase project or need to paste credentials, passwords, service-account keys, or secret values into chat.

1. **Google account, project, and billing.** Secure your Google account with 2-Step Verification. Sign in at [Google Cloud Console](https://console.cloud.google.com/), [create a project](https://console.cloud.google.com/projectcreate), link an active billing account, and set budget alerts. Budgets alert; they do not cap spending. GKE and Cloud SQL incur ongoing costs; check the [pricing calculator](https://cloud.google.com/products/calculator) before enabling them. Use your own project ID consistently in the commands and deployment placeholders below; do not share an account or create service-account keys.
   - [Billing account setup](https://cloud.google.com/billing/docs/how-to/manage-billing-account)
   - [Budgets and alerts](https://cloud.google.com/billing/docs/how-to/budgets)
2. **A domain name and DNS access.** Register a domain with a registrar (use [ICANN Lookup](https://lookup.icann.org/en) to check registration details), and confirm you can edit its DNS records. Choose the exact production hostname (for example, `store.example.com`) and use that same hostname for Identity Platform authorized domains, the DNS record, and every `__REQUIRED_DOMAIN__` placeholder. Registration and renewal are paid separately. Do not change DNS yet: first reserve the Google global static IP in deployment step 4, then point an `A` record for the chosen hostname to that IP. This scaffold does not configure IPv6 or a `www` hostname, so do not add an `AAAA` record or assume `www` will work.
3. **Google Cloud resources in that project.** No additional third-party cloud account is required, and the documented Cloud Build workflow does not require GitHub. You will create Identity Platform, Vertex AI, a VPC, Cloud SQL for PostgreSQL, GKE Autopilot, Artifact Registry, Secret Manager secrets, and dedicated IAM identities. These are not created by this code.
   - [Cloud SQL for PostgreSQL](https://cloud.google.com/sql/docs/postgres)
   - [GKE Autopilot](https://cloud.google.com/kubernetes-engine/docs/concepts/autopilot-overview)
   - [Artifact Registry](https://cloud.google.com/artifact-registry/docs)
   - [Secret Manager](https://cloud.google.com/secret-manager/docs)
   - [Vertex AI Gemini](https://cloud.google.com/vertex-ai/generative-ai/docs/model-reference/inference)
   - [Workload Identity Federation for GKE](https://cloud.google.com/kubernetes-engine/docs/how-to/workload-identity)
   - [Cloud SQL Auth Proxy](https://cloud.google.com/sql/docs/postgres/sql-proxy)
   - [Cloud Armor security policies](https://cloud.google.com/armor/docs/security-policy-overview)
   - [Firebase Authentication IAM roles](https://cloud.google.com/iam/docs/roles-permissions/firebaseauth)

## Deployment sequence

### 1. Prepare Identity Platform

In the Google Cloud project, enable Identity Platform and the email/password provider, require verified email, and configure password reset and production email delivery. Do not require multi-factor authentication if users should sign in with email and password only. Add the exact production hostname (without `https://` or a path) to Identity Platform's authorized domains. Register a Web app in that same project and record its public `apiKey`, `authDomain`, `projectId`, and `appId` for the frontend build as `VITE_IDENTITY_PLATFORM_API_KEY`, `VITE_IDENTITY_PLATFORM_AUTH_DOMAIN`, `VITE_IDENTITY_PLATFORM_PROJECT_ID`, and `VITE_IDENTITY_PLATFORM_APP_ID`. These are public client settings from the Identity Platform project, not credentials. The `authDomain` is commonly `<project-id>.firebaseapp.com` and is not automatically the custom website hostname.

To let signed-in users link a phone and later sign in with OTP, also enable the Identity Platform phone provider, configure SMS region policy and abuse protections/quotas, and keep each development/production hostname in the provider's authorized domains for reCAPTCHA. Users start phone verification from the store profile menu or the customer header; the existing verified email remains required for API access. Phone-only identities are rejected and removed after OTP verification where possible. SMS delivery is provider- and region-dependent and may incur charges. Test on the intended browser and Capacitor devices with synthetic accounts before enabling it for real users; this repository does not provision the provider or verify SMS deliverability.

Configure sign-up abuse protections and restrict the Identity Platform web API key to the production hostname and required Identity Toolkit APIs where supported. The web config is public client configuration, not an Admin SDK credential. Do not download or use a service-account JSON key: the backend uses Application Default Credentials through Workload Identity.

### 1a. Configure Google Maps location search

Enable billing and the Google Maps JavaScript API and Places API in the same
Google Cloud project. Create a map ID for Advanced Markers. Set
`VITE_GOOGLE_MAPS_API_KEY` and `VITE_GOOGLE_MAPS_MAP_ID` in `.env.local` for
local development and as the matching Cloud Build substitutions for
deployment. The Maps key is public client configuration, not a secret: restrict
it to the exact production website and Capacitor `https://localhost` referrer,
and restrict its API access to Maps JavaScript API and Places API. Never place
an unrestricted key in source control. Place suggestions are restricted to
India; customers can still use current location or city/locality search if Maps
is unavailable.

### 2. Create private network and database

Create a VPC with Private Services Access and private connectivity for Cloud SQL. Create a PostgreSQL instance and database in `asia-south1`; enable automated backups, point-in-time recovery, deletion protection, maintenance windows, and appropriate storage autoscaling. Restrict connectivity to the private VPC. Keep the Cloud SQL Auth Proxy in front of every application/job connection.

Create three separate database login roles:

- `medicine_migrator`: owns schema objects and runs Alembic migrations only.
- `app_runtime`: used only by the API; it must not own tables, be a superuser, or have `BYPASSRLS`.
- `app_retention`: used only by the suspended retention CronJob.

Create these users through Cloud SQL's user management. Use unique, generated passwords. Put each role's username and password into separate Secret Manager secrets; grant access only to the matching GKE workload identity. Do not use the migration credentials in the API deployment.

After creating the database, grant the migration role `CONNECT` on the database and `USAGE, CREATE` on the `public` schema. Run the initial schema migration first. Then grant runtime and retention permissions as follows (replace `medicine` with your database name and run as a database administrator). Re-run appropriate grants after adding future tables:

Before migration:

```sql
GRANT CONNECT ON DATABASE medicine TO medicine_migrator;
GRANT USAGE, CREATE ON SCHEMA public TO medicine_migrator;
```

After migration:

```sql
GRANT CONNECT ON DATABASE medicine TO app_runtime, app_retention;
GRANT USAGE ON SCHEMA public TO app_runtime, app_retention;

GRANT SELECT, INSERT ON public.stores TO app_runtime;
GRANT SELECT, INSERT, UPDATE ON public.privacy_settings TO app_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.medicines TO app_runtime;
GRANT SELECT, INSERT, UPDATE ON public.customers, public.sales TO app_runtime;
GRANT SELECT, INSERT ON public.purchases, public.audit_events,
  public.privacy_request_log TO app_runtime;
GRANT SELECT, INSERT, UPDATE ON public.workspace_collections TO app_runtime;
GRANT SELECT, INSERT, UPDATE ON public.staff_invitations TO app_runtime;
GRANT UPDATE ON public.stores TO app_runtime;
GRANT SELECT, INSERT, UPDATE ON public.online_orders TO app_runtime;
GRANT SELECT, INSERT ON public.store_chat_messages TO app_runtime;
GRANT USAGE, SELECT ON SEQUENCE public.medicines_id_seq,
  public.customers_id_seq, public.sales_id_seq, public.purchases_id_seq,
  public.audit_events_id_seq, public.privacy_request_log_id_seq,
  public.staff_invitations_id_seq, public.online_orders_id_seq,
  public.store_chat_messages_id_seq TO app_runtime;

GRANT SELECT ON public.stores, public.privacy_settings, public.customers,
  public.sales, public.purchases TO app_retention;
GRANT UPDATE ON public.customers, public.sales TO app_retention;
GRANT DELETE ON public.sales, public.purchases TO app_retention;
GRANT SELECT, DELETE ON public.online_orders, public.store_chat_messages TO app_retention;
GRANT INSERT ON public.audit_events TO app_retention;
GRANT USAGE, SELECT ON SEQUENCE public.audit_events_id_seq TO app_retention;
```

Do not grant blanket access to all future tables. For every new table, grant only the needed operations to each role and record those grants in a reviewed forward-only migration/release procedure. Keep the application role separate from the migration owner. `FORCE ROW LEVEL SECURITY` does not protect data from database administrators or a database role with owner/superuser/bypass privileges.

### 3. Create IAM identities and secrets

Create separate Google service accounts for the API, migration Job, and retention CronJob. Grant each Cloud SQL Client permission and only the Secret Manager access needed by its role; configure Workload Identity bindings for the matching Kubernetes service accounts. The API GSA needs `roles/firebaseauth.viewer` so the compatible Admin SDK can check Identity Platform token revocation. Staff invitations also require looking up Identity Platform users and changing custom claims to assign or revoke staff; grant only the needed user read/update permissions through a project custom role, rather than the broad Firebase Authentication Admin role. If you enable optional AI matching, grant only the API GSA `roles/aiplatform.user`; the backend uses its Workload Identity credentials and does not use an API key. Do not grant the API permission to read migration or retention secrets. For each of the three accounts, apply the following patterns with its own GSA/KSA/secret names:

```powershell
gcloud projects add-iam-policy-binding PROJECT_ID `
  --member="serviceAccount:GSA_EMAIL" `
  --role="roles/cloudsql.client"

gcloud projects add-iam-policy-binding PROJECT_ID `
  --member="serviceAccount:API_GSA_EMAIL" `
  --role="roles/firebaseauth.viewer"

gcloud projects add-iam-policy-binding PROJECT_ID `
  --member="serviceAccount:API_GSA_EMAIL" `
  --role="roles/aiplatform.user"

gcloud iam roles create medicineStaffAccess `
  --project=PROJECT_ID `
  --title="Medical store staff access management" `
  --permissions="firebaseauth.users.get,firebaseauth.users.update" `
  --stage=GA

gcloud projects add-iam-policy-binding PROJECT_ID `
  --member="serviceAccount:API_GSA_EMAIL" `
  --role="projects/PROJECT_ID/roles/medicineStaffAccess"

gcloud iam service-accounts add-iam-policy-binding GSA_EMAIL `
  --project=PROJECT_ID `
  --role="roles/iam.workloadIdentityUser" `
  --member="serviceAccount:PROJECT_ID.svc.id.goog[NAMESPACE/KUBERNETES_SERVICE_ACCOUNT]"

gcloud secrets add-iam-policy-binding DATABASE_USERNAME_SECRET `
  --project=PROJECT_ID `
  --member="serviceAccount:GSA_EMAIL" `
  --role="roles/secretmanager.secretAccessor"
```

Run the secret binding separately for that role's password secret. The API GSA gets only the API DB user/password secrets and SendGrid key; migration and retention GSAs get only their own DB credentials. Grant Artifact Registry Writer to the Cloud Build execution identity on the image repository, and Artifact Registry Reader to the GKE node identity if it does not already have access.

Create Secret Manager secrets for the three database role usernames/passwords and a SendGrid API key for staff/order email notifications. Grant the API GSA access only to its two database credential secrets and the SendGrid secret. Verify the invitation sender domain with SendGrid; `INVITE_FROM_EMAIL` must be an authorized sender. Set the required sender-email and public-domain placeholders in `deploy/k8s/10-config.yaml`. Never put the SendGrid key in a ConfigMap or source control. The Kubernetes templates refer to required secret-name placeholders. Also record your project ID, Cloud SQL instance name, database name, Artifact Registry repository, GKE namespace, and service-account emails for the template placeholders.

### 4. Enable APIs and create infrastructure

Enable the Cloud Build, Cloud SQL Admin, Kubernetes Engine, Artifact Registry, Secret Manager, IAM Service Account Credentials, Compute Engine, Service Networking, Cloud Storage, and Vertex AI APIs. Grant the Cloud Build execution identity permission to push to the specific Artifact Registry repository. Create that Docker repository and a GKE Autopilot regional cluster in `asia-south1` attached to the VPC. Enable the GKE Secret Manager CSI integration. Configure private nodes/network access, restricted control-plane access, and appropriate cluster logging/monitoring. Create and test a Cloud Armor policy with appropriate WAF and rate-limit rules; the GKE Services reference its name through `__REQUIRED_CLOUD_ARMOR_POLICY__`.

Create a dedicated `asia-south1` Cloud Storage bucket for public medicine product photos. Enable uniform bucket-level access, grant `allUsers` the `Storage Object Viewer` role only on this bucket, and grant the API Workload Identity only `Storage Object Creator` and `Storage Object Deleter` on this bucket. Public access prevention must allow this bucket policy; do not weaken controls on other buckets. Set `MEDICINE_IMAGE_BUCKET` in the API ConfigMap. Never store prescriptions, customer uploads, or private documents in this public bucket. Test image upload, replacement, unlisting, and deletion using synthetic products before publishing the web client.

Reserve a **global** static external IP and note both its name and address; the Ingress manifest uses the name. For example, after selecting the correct project with `gcloud config set project PROJECT_ID`:

```powershell
gcloud compute addresses create medicine-frontend-ip --global
gcloud compute addresses describe medicine-frontend-ip --global --format="get(address)"
```

At your DNS provider, create an `A` record for the exact hostname chosen in step 2, pointing to the displayed IP. Wait until DNS resolves to that IP before applying the Ingress manifests. Do not create an `AAAA` record unless you separately configure IPv6 support.

### 5. Build and push images

Install and authenticate the Google Cloud CLI (`gcloud`) and select the project. Build images with Cloud Build from the project root:

```powershell
gcloud builds submit --config cloudbuild.yaml `
  --substitutions=_ARTIFACT_REPOSITORY=medicine-images,_IDENTITY_PLATFORM_API_KEY=YOUR_WEB_API_KEY,_IDENTITY_PLATFORM_AUTH_DOMAIN=YOUR_AUTH_DOMAIN,_IDENTITY_PLATFORM_PROJECT_ID=YOUR_PROJECT_ID,_IDENTITY_PLATFORM_APP_ID=YOUR_WEB_APP_ID,_GOOGLE_MAPS_API_KEY=YOUR_RESTRICTED_MAPS_KEY,_GOOGLE_MAPS_MAP_ID=YOUR_MAP_ID .
```

The command runs the release-policy guard, backend tests/compile checks, frontend audit/lint/build, then pushes both images. Run the standard-library-only policy check locally with `python scripts/check_release_policy.py`. The check validates the configured `asia-south1` deployment references and rejects enabled development-auth bypass flags; it does not prove provisioned resource locations or data residency. Record the unique `BUILD_ID` from the build result; it is the image tag used by the manifests. Identity Platform and restricted Maps web values are public client settings; do not put database credentials or private keys in substitutions.

### 6. Fill deployment placeholders and migrate

In `deploy/k8s/`, replace every `__REQUIRED_...__` placeholder with the values you created. Check that the project/region/instance connection name and DNS name are exact. Confirm GKE Secret Manager CSI and Workload Identity are configured before applying.

Apply the manifests and inspect the migration Job:

```powershell
kubectl apply -k deploy/k8s
kubectl logs job/schema-migration -n YOUR_NAMESPACE
kubectl get jobs,pods -n YOUR_NAMESPACE
```

After the Job succeeds, run the post-migration runtime/retention grants above as a database administrator (for example through the Cloud SQL Query Editor). The base Kustomize set excludes the API and Ingress so the API cannot start before the schema Job and database role grants/RLS have been reviewed. After successful migration and staging configuration, apply the API Deployment, wait for readiness, and then apply the Ingress:

```powershell
kubectl apply -f deploy/k8s/40-api.yaml
kubectl rollout status deployment/api -n YOUR_NAMESPACE
kubectl apply -f deploy/k8s/50-ingress.yaml
```

Wait for the Google-managed certificate and HTTPS Ingress to become active, then test only with synthetic data. Check `kubectl describe managedcertificate frontend-managed-cert -n YOUR_NAMESPACE` and `kubectl describe ingress medicine-application -n YOUR_NAMESPACE`; certificate provisioning can take time and requires the hostname's DNS to point to this Ingress IP. Confirm the Identity Platform authorized domain matches the hostname before testing sign-up. Configure Cloud Armor/WAF and rate limits on the external load balancer before allowing public sign-up; this repository does not implement application-level rate limiting.

### 7. Validate before any real data

- Create two test accounts, verify their emails, and test email/password sign-in, token expiry/revocation, password reset, and account recovery.
- Verify API requests without a token and with unverified email fail. Confirm a verified email/password token works without an MFA claim. Test every business operation with two owners and confirm neither account can read or mutate the other's data; inspect the database RLS policies and confirm `app_runtime` is not a table owner.
- Test inventory/sale/purchase concurrency, no-stock rejection, consent gating, customer export/erasure, audit events, and the retention job using disposable records.
- Configure and perform a backup restore into a separate test instance. Confirm restoration, retention, incident alerting, and account closure procedures.
- Obtain qualified Indian privacy, pharmacy, accounting, and security review. Confirm applicable DPDP requirements, notices and lawful basis, customer identity verification, record-keeping obligations, vendor contracts/sub-processors, region/data residency, backup retention, incident response, and the handling of medicine-linked customer data.

Do not unsuspend `privacy-retention` until its behavior, legal/accounting retention periods, and backup recovery have been tested. The job starts suspended and will anonymize customer contacts/delete transactions according to each store's settings. Only after approval, enable the schedule:

```powershell
kubectl patch cronjob privacy-retention -n YOUR_NAMESPACE `
  --type merge -p '{"spec":{"suspend":false}}'
```

## Local development

1. Create a non-production Identity Platform project with email/password enabled and MFA not required. Configure email verification.
2. Create a local PostgreSQL database and connect as its administrator in pgAdmin. Before running Alembic, create the roles that the customer storefront migration grants permissions to:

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

   These local roles are grant targets only. If you later run the API or retention job using these roles, configure them as login roles with separate strong passwords and apply the documented least-privilege grants. Do not use these local setup instructions for production; provision production roles and credentials as described in the deployment steps.
3. Copy `.env.example` to `.env.local`; set the Identity Platform web app values in the `VITE_IDENTITY_PLATFORM_*` variables, restricted Maps key and map ID in `VITE_GOOGLE_MAPS_*`, and `VITE_API_BASE_URL=` (leave it blank to use Vite's `/api` proxy). Existing local `VITE_FIREBASE_*` values remain supported as a compatibility fallback; replace them with the Identity Platform names when updating your local configuration.
   For temporary local testing without email sign-in, set `VITE_DEV_AUTH_BYPASS=true` in `.env.local` and set `DEV_AUTH_BYPASS=true` in the backend process. The backend must also use `APP_ENV=development`; the two explicit flags are required. This creates fixed local owner/customer identities, not real accounts. Use only a local API and disposable test database—never use real customer data. Leave both flags false or unset outside local development.
   For an isolated, writable mock-data run without PostgreSQL, the API, Identity Platform, Maps, or provider credentials, use the dedicated demo mode instead:

   ```sh
   npm run test:demo
   npm run dev:demo
   ```

   Open `http://localhost:5174/` and choose a mock owner, staff, or platform-admin role; open `http://localhost:5174/shop`, choose **Browse mock demo**, and choose **Continue as mock customer**. The demo uses port 5174 so it can run alongside the regular development server on port 5173. Synthetic workspace, inventory, customer requests, cabinet records, and preferences persist in this browser. Use **Reset mock data** in the signed-in header to clear the local test state. Each browser profile and installed app has separate mock data.

   The mock routes support local workflow testing across the implemented customer, owner, staff, and admin screens: listed-medicine search and requests, order review/manual mock billing, inventory and transactions, team permissions, profile settings, chat, privacy controls, cabinet/reminders/photo consent, fixture OCR/report text, prescription-review records, recall administration, and mock clinic verification. Photo blobs stay in this browser/app's IndexedDB and are **not encrypted**; mock OCR returns fixture text and does not inspect the selected image.

   To test marketplace pack photos, sign in as the mock owner, open **Inventory**, upload a synthetic JPEG, PNG, or WebP (up to 5 MB) for a publicly listed demo medicine, then browse `/shop` as the mock customer. The photo is stored only in this browser's IndexedDB, is cleared by **Reset mock data**, and is not sent to GCP. For a deployed environment, product images require the separate public image bucket and API permissions described in the deployment section below; upload only images the shop has rights to use.

   This is not a full simulation of every roadmap card. Features labeled scaffold or partial in **Feature status** remain incomplete or depend on a provider/clinical workflow; the mock UI cannot validate real OTP, external delivery, payment collection, AI/OCR accuracy, licensed interaction checking, clinical decisions, Maps, or Identity Platform. SMS, push, email, payments, AI, Maps, and Identity Platform are not contacted in the isolated demo. Never enter real personal/health information or fulfill demo orders. This is a local QA build only; never deploy or distribute it.

   The deployed staging API can use synthetic records without the browser-only mock adapter. Use only a separate GCP project, Cloud SQL database, Kubernetes namespace, Identity Platform test users, and test-only secrets. Review the rendered config first with `kubectl kustomize deploy/k8s/staging`; replace every `__REQUIRED_...__` placeholder, set `SYNTHETIC_TEST_USER_IDS` to comma-separated test UIDs, and apply the staging overlay only after the staging checklist passes. The overlay enables synthetic-only prescription/clinic simulation and local notifications; its allowlist is required for those routes. Never put real customer or medical data in this environment.

   Before a real web or mobile build, remove or set `VITE_DEV_AUTH_BYPASS`, `VITE_DEMO_BUILD`, and `VITE_LOCAL_DEMO_DATA` to `false` in `.env.local`. `npm run build` and `npm run mobile:build` now stop if any local-only flag is enabled; the release pipeline also rejects these flags.
4. Open two PowerShell terminals. In terminal 1, start the frontend:

   ```powershell
   npm ci
   npm run dev
   ```

   In terminal 2, configure and start the backend:

   ```powershell
   py -m pip install -r backend\requirements.txt
   $env:APP_ENV = "development"
   $env:DEV_AUTH_BYPASS = "true" # Only for local implementation testing; keep false otherwise.
   $env:GOOGLE_CLOUD_PROJECT = "your-test-project-id"
   $env:DATABASE_URL = "postgresql+psycopg://local_user:local_password@127.0.0.1:5432/medicine"
   $env:ALLOWED_ORIGINS = "http://localhost:5173"
   $env:PYTHONPATH = "backend"
   alembic -c backend\alembic.ini upgrade head
   uvicorn app.main:app --app-dir backend --reload
   ```

Use Application Default Credentials locally with `gcloud auth application-default login`. Never commit `.env.local`, passwords, tokens, or service-account private keys.

### Android and iOS app builds

The mobile app uses Capacitor to package the existing React/Vite client; it is
not a separate native UI. Before a mobile build, set these values in
`.env.local` (or the matching production environment):

- `VITE_API_BASE_URL`: the HTTPS origin serving `/api` (usually the public
  website origin when its reverse proxy serves the API).
- `VITE_PUBLIC_WEB_ORIGIN`: the HTTPS website origin. Email verification,
  password recovery, and staff-invitation links return to this website rather
  than an inaccessible mobile `localhost` URL.
- All four `VITE_IDENTITY_PLATFORM_*` web app settings.
- `VITE_GOOGLE_MAPS_API_KEY` and `VITE_GOOGLE_MAPS_MAP_ID`. Restrict the public
  key to your production website and the Capacitor `https://localhost`
  referrer, and enable only Maps JavaScript API and Places API for that key.

`npm run mobile:build` validates those settings, builds the web client, and
synchronizes it into the native projects; it does not sign or submit a store
release. To open the generated projects, use
Android Studio with `android/` and Xcode with `ios/App/`. The current app ID is
derived from the existing store name; verify it is available and replace it
with an identifier owned by your organization before publishing. The Identity
Platform API key restrictions and authorized domains must permit the
Capacitor `https://localhost` origin, and the backend `ALLOWED_ORIGINS` must
include `https://localhost` for native API requests. The Kubernetes ConfigMap
includes this origin alongside the required production website placeholder.
Use Node.js 24 or newer for Capacitor 9. Android builds require Android Studio
and its Android SDK; iOS builds require macOS with full Xcode installed.

After physical-device testing, create an Android App Bundle (`bundleRelease`)
in Android Studio and sign it with an organization-controlled upload key; use
Play App Signing and keep the key/password outside the repository. In Xcode,
select the organization’s Team and bundle identifier, create an iOS Archive,
validate it, then upload through Organizer/App Store Connect. Increment the
platform version/build numbers for each submission. Complete the Play Console
Data safety form, Apple privacy details, health-app declarations, age rating,
store listing, screenshots, support contact, and privacy-policy URL using
accurate counsel-reviewed disclosures. Neither an unsigned local build nor
this repository proves store acceptance. Google/Apple developer enrollment,
certificates, and review are external steps and are not performed by this code.

For mock testing only, `npm run mobile:demo` builds the isolated demo-mode
client and synchronizes it to Capacitor without requiring production API,
Identity Platform, or Maps settings. Open the same Android Studio/Xcode
projects and run a **debug** build. The demo build uses synthetic role
selection and local-only data; it is not a production release. Do not install
it over a production app or distribute/sign it for release. Run
`npm run mobile:build` again before creating a real-data build.

Test email/password sign-up, verification, password reset, session persistence,
customer and owner roles, map/location search, upload fallbacks, and API error
handling on physical Android and iOS devices. Location permission is requested
only after the user selects the current-location action. Screen capture may not be
available in a mobile WebView; use the existing screenshot upload alternative.
The scaffold does not add push notifications, offline data, native payment,
or store listings. Store assets, signing credentials, privacy disclosures,
Apple/Google developer accounts, and app review are separate release steps.

### Identity Platform authentication errors

- For `auth/too-many-requests`, stop submitting sign-in, sign-up, password-reset, and verification requests. Identity Platform controls the lockout duration; the app cannot clear or bypass it. Wait for the temporary block to lift before retrying.
- For an incorrect email/password message, verify the account exists in the configured Identity Platform project, confirm Email/Password is enabled, and use **Forgot password?** if necessary. Accounts created in a different project cannot sign in here.
- In Google Cloud Console, confirm you are inspecting the same project ID configured as `VITE_IDENTITY_PLATFORM_PROJECT_ID`. Check Identity Platform usage and project configuration for unusual request volume or a mismatched project.
- Confirm Identity Platform and its email/password provider are enabled, email verification is configured, MFA is not required for password-only access, and the current development or production hostname is an authorized domain.
- For phone linking, also confirm the phone provider is enabled, SMS is allowed for the destination country under the project's SMS region policy, the host is authorized for reCAPTCHA, and the project has available SMS quota. Phone linking does not permit phone-only API sessions.
- This app no longer enrolls or verifies authenticators and the API accepts verified email/password tokens without an MFA claim. If sign-in returns `auth/multi-factor-auth-required`, the Identity Platform project still requires MFA or the account has an enrolled factor. A project administrator must disable the project requirement and remove any enrolled factor for that account using Identity Platform's supported account-management tools; this code cannot change settings in your Google Cloud project. Also verify the web API key restrictions and authorized hostname.
- The frontend synchronously prevents overlapping authentication submissions in one browser tab. This reduces accidental duplicate requests but is not a replacement for Identity Platform abuse protections or server-side rate limiting.

### Real account data

Outside local demo development, the store workspace loads only from the authenticated API and PostgreSQL; it does not silently substitute sample data when a provider or database is unavailable. Local demos require explicit development-only auth bypass and are visibly marked; the offline workspace and the clinic, recall, and medicine-cabinet previews are read-only. The optional database-backed seed scripts are documented in the backend README. Synthetic staging is allowed only with an isolated staging project/database, `APP_ENV=staging`, the dedicated staging overlay, and an explicit allowlist of test Identity Platform UIDs. It must never share production identities or data.

## Existing Supabase/local data

This deployment uses a new PostgreSQL schema. It does **not** migrate Supabase records or browser `localStorage`; a new account starts with an empty workspace. Do not apply the historical SQL files under `supabase/migrations/` to Cloud SQL. Before switching an existing live store, arrange a separately reviewed, testable migration/export and reconciliation process.

## Security boundaries and open work

- RLS protects tenant rows in PostgreSQL only when the runtime account is a non-owner, non-superuser role without `BYPASSRLS`; the API sets transaction-local `app.user_id` from the verified Identity Platform UID. Retention uses its separate account/policy.
- Customer contact, address, order, and chat data are not application-encrypted. Cloud SQL managed encryption at rest and encrypted proxy transport are not a substitute for field-level encryption, key lifecycle controls, or legal review.
- Customer consent is an operator attestation and stored timestamp/version, not proof that a customer understood or agreed. Identity verification for customer requests is also an operator attestation. Do not treat these checkboxes as automatic legal compliance.
- Owners must keep their shop's address details in the owner profile. Customer search and order forms no longer require a separate PIN entry; the shop's PIN remains owner-maintained address metadata.
- Customer order requests are not a checkout: there is no payment capture, stock reservation, delivery scheduling, email invoice delivery, or customer data deletion workflow. Screenshots are stored with the private order record and shown only in the customer's and assigned store's authorized order views. Prescription photo/review routes, where explicitly enabled in development or allowlisted synthetic staging, are test-only: uploads use synthetic records, AI extraction is skipped, and mock review decisions do not verify a pharmacist or authorize real dispensing. Production keeps these routes disabled and blocks prescription-required order confirmation/completion. Keep regulated-medicine flows disabled until qualified pharmacy/legal review and all required controls are complete.
- Optional AI matching requires explicit customer opt-in and a verified customer account. Search/chat text plus up to 250 public catalog names are sent to the configured Vertex AI Gemini regional endpoint; no customer email, address, or order fields are included. The model can only return allowlisted local medicine IDs or a safe support-intent label; the server builds fixed responses from store data. Known medical-advice/symptom keywords are skipped, but keyword filtering is not complete moderation. Do not enter symptoms, diagnoses, or personal details. AI never recommends medicines or provides diagnosis, treatment, or dosing advice.
- Medicine label summaries are not generated by AI and are displayed publicly only after a store owner submits the required pharmacist-review attestation, HTTPS manufacturer-insert link, and all four text sections. The attestation is not proof of pharmacist licensure or a guarantee of accuracy. Do not personalize label directions into dosing or treatment advice; users should check their exact product leaflet and seek professional advice.
- Vertex AI use may incur charges. Configure quotas, budgets, and Cloud Armor rate limits before public use; budget alerts are not spending caps. Selecting `asia-south1` is not a guarantee of data residency or in-region processing. Review current Vertex AI terms, data controls, model availability, and legal requirements before processing customer data. A production GCP project and Vertex configuration have not been verified from this workspace.
- Nearby pharmacy search requires each participating owner to save the store's latitude and longitude in its public profile. Owners can capture the current device location or enter coordinates manually. These exact coordinates become public map pins when the storefront is enabled; owners should use the shop entrance, not a private residence. Nearby searches include only participating stores with coordinates in the selected 25 km radius; stores without coordinates remain discoverable by city/locality. Customer coordinates are sent only in the nearby-search POST request and are not written to the application database; as with any web request, hosting/network observability may process request metadata.
- Email notifications contain no customer/order details; the owner dashboard contains the request details. Storefront/chat retention uses the configured customer-retention period when the scheduled job is enabled. Keep the CronJob disabled until its behavior and legal retention settings have been reviewed.
- There is no self-service account deletion, tamper-proof external audit, or application-level API rate limit. An admin/database operator can access or alter data. Apply Cloud Armor and Identity Platform abuse protections, and complete qualified legal/security review before public launch.
- No production Cloud project, live Google identity flows, PostgreSQL migration/integration test, independent penetration test, or legal certification has been performed. Complete staging, restore, monitoring, Cloud Armor, incident-response, and professional review before entering real data.
- No production Cloud project, live Google identity flows, PostgreSQL migration/integration test, independent penetration test, or legal certification has been performed. Complete staging, restore, monitoring, Cloud Armor, incident-response, and professional review before entering real data.
