# GCP staging gate

The GKE and Cloud SQL templates are intentionally incomplete. They use required
value placeholders and keep the API at zero replicas. Follow the project,
Identity Platform, database-role, network, IAM, Secret Manager, and deployment
sequence in the root [README](../README.md); do not put real customer or
medicine-linked information into staging.

Before scaling the API:

- Confirm Identity Platform email/password sign-in is enabled, MFA is not required,
  email verification is enforced, and a test owner can sign in using a verified
  email and password.
- Apply the Alembic Job successfully using `medicine_migrator`, then grant the
  least-privilege table/sequence permissions to `app_runtime` and
  `app_retention`. Confirm the runtime role is not a table owner and has no
  `BYPASSRLS`.
- Confirm the database uses private connectivity through the Cloud SQL Auth
  Proxy and only the appropriate Workload Identity can access each Secret
  Manager credential.
- Test two-owner API isolation, consent gating, inventory concurrency,
  privacy export/erasure, audit logging, and the suspended retention job with
  disposable records.
- Apply the latest staff-permissions migration before starting the API. Verify
  that an owner can grant/revoke inventory and sales-entry sections, that staff
  cannot call a section's API after its grant is removed, and that customer,
  financial-history, privacy, and team endpoints remain owner-only.
- Test the `/shop` customer registration, verification, activation, and sign-in
  flow. Confirm anonymous users can see only explicitly listed inventory from
  enabled stores, while an order requires a verified customer, privacy
  acknowledgement, an available listing, and owner-only order access.
- Confirm local development authentication is unavailable in staging:
  `APP_ENV` must not be `development`, and `DEV_AUTH_BYPASS` must be unset or
  false. Do not configure `VITE_DEV_AUTH_BYPASS` in a deployed client.
- For the Capacitor builds, configure the Identity Platform authorized domain
  and API-key website restrictions for `localhost`, and include the native
  WebView's `https://localhost` origin in backend `ALLOWED_ORIGINS`. On physical
  Android and iOS devices, test email/password sign-in, session persistence,
  email verification and reset via the configured public website, both account
  roles, API failures, and location permission prompts. Confirm the app makes
  no API request to a placeholder or non-HTTPS origin.
- Test that customers first select current location, a Google Maps place/map
  point, or a city/locality, and only then enter the main customer page. Confirm
  they can search medicines and chat with a selected pharmacy from that page.
  Verify medicine suggestions contain only public listings from the selected
  area, typo corrections are explicit customer choices, ambiguous matches are
  not auto-corrected, and no suggestion implies a medicine substitute.
  Confirm customer search
  and orders require no PIN field, map place suggestions are restricted to
  India, and the city/locality fallback works without Maps or location
  permission. Verify current-location permission is requested only after the
  customer chooses that action, nearby results are distance-sorted and limited
  to 25 km, and customer coordinates are not written to database records.
  Verify public shop coordinates appear as map pins only for enabled
  storefronts, owners can save both coordinates or clear both, and
  half-filled/out-of-range coordinates are rejected.
- Confirm prescription-required requests cannot be confirmed, no order
  reserves inventory or takes payment, and the customer chat assistant uses
  only that store's public listings and profile. Verify it declines
  medical-advice requests and routes unsupported questions to the store inbox.
  With Vertex AI enabled, verify the AI opt-in is off by default, AI search
  requires a verified customer, model outputs can select only local catalog
  IDs, and chat uses fixed safe replies. Verify known medical/symptom
  keyword queries are not sent to Vertex AI, and model errors are surfaced
  without a silent fallback. Check SendGrid notifications contain no
  customer/order details and verify the owner dashboard holds the request
  information.
- Verify the retention job removes aged customer order requests/chat only after
  the owner-selected period is reviewed and the retention job is intentionally
  enabled.
- Restore a backup into a separate test instance and validate restore,
  monitoring, incident-response, and rollback procedures.

Prescription upload, pharmacist credential verification, payment capture,
delivery scheduling, free-form generative chat, medical chat responses, and
self-service account deletion are not enabled. Do not promise those
capabilities to customers or confirm prescription requests from this release.

The Cloud Build pipeline performs local/unit checks and pushes image tags, but
does not provision cloud infrastructure or prove live Identity Platform, database,
Workload Identity, network, restore, legal, or security behavior. Configure
Cloud Armor/rate limits and complete qualified Indian privacy, pharmacy, and
accounting review before any real-data launch.
