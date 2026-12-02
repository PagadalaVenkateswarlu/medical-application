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
- Test the `/shop` customer registration, verification, activation, and sign-in
  flow. Confirm anonymous users can see only explicitly listed inventory from
  enabled stores, while an order requires a verified customer, privacy
  acknowledgement, an available listing, and owner-only order access.
- Test that location permission is requested only after the customer selects
  “Use my location,” nearby results are distance-sorted and limited to 25 km,
  customer coordinates are not written to database records, and manual
  city/PIN search still works without location permission or shop coordinates.
  Verify owners can save both shop coordinates or clear both, and that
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
