---
name: medicine-platform
description: Analyze and incrementally implement this multi-tenant pharmacy marketplace, its web/mobile clients, secure identity and data handling, AI boundaries, and GCP deployment.
---

# Medicine platform engineering

Use this skill for requests to analyze, plan, change, test, or deploy this
repository as a customer-facing pharmacy marketplace for India. Treat the
repository as the source of truth: verify the current implementation before
relying on the status notes below, since the code may have changed.

## Product and architecture

The intended product serves independent medical shops, hospitals, and their
customers. Customers should be able to find participating stores by region,
compare listed availability and prices, and send a request to a selected store.
Store owners manage their own profile and inventory. Keep each store's data
isolated and make the customer experience usable on small screens and slower
networks, including for rural and remote customers.

Current architecture:

- Responsive React/Vite web client in `src/`.
- FastAPI backend in `backend/app/`, PostgreSQL models and forward-only
  Alembic migrations.
- Google Cloud Identity Platform email/password authentication. The frontend
  handles account creation, sign-in, email verification, and password reset;
  the API verifies ID tokens, revocation, verified email, and account role.
- Store owner, staff, and customer roles. Store-owned data is scoped by
  verified identity, explicit owner predicates, and PostgreSQL RLS. Runtime
  database roles must remain non-owner and must not have `BYPASSRLS`.
- Docker images, Cloud Build checks/image builds, and GKE/Cloud SQL/Secret
  Manager/Workload Identity deployment templates are present.
- Optional Vertex AI matching is restricted to public catalog matching and
  supported store-information intents. Inventory insights also include
  deterministic observations.

## Verified status and important gaps

Recheck code, tests, manifests, and documentation before changing any item.
The repository currently has:

- An owner-managed public pharmacy profile, public listed inventory, and
  location-first customer search by current location, Google Maps place/map
  point, or city/locality. Customers choose location before entering the main
  search page, where they can search medicines and chat with pharmacies.
  Medicine-name autocomplete is scoped to enabled public listings in that
  selected area; possible spelling corrections are explicitly selectable and
  must not be presented as substitutions or medical advice. Customer
  search/order flows do not require a PIN.
  Enabled storefront coordinates are public map pins; customer coordinates
  are used for the search request but are not stored in the application DB.
- Customer accounts, consented order/sourcing requests, order status, private
  customer/store views, staff notifications, and store/customer chat.
- Store staff invitations, role restrictions, inventory and transaction
  workflows, audit events, privacy export/erasure operations, and a suspended
  retention job.
- A restricted, opt-in AI catalog/chat-assist path; it is not medical advice.
- A deployment scaffold, not a provisioned or production-verified GCP service.

Do not represent these as implemented or production-ready without new evidence:

- A production-ready mobile app. Capacitor Android/iOS scaffolding packages
  the responsive React website, but device-tested auth/permissions and a
  verified Play Store/App Store release are still outstanding.
- Google Maps search requires a restricted Maps JavaScript/Places API key and
  map ID. Without those provider settings, the app must retain explicit
  current-location and city/locality fallbacks and surface the map error.
- Online checkout, UPI payment collection, payment reconciliation, refunds, or
  payouts. Bills contain manually entered payment instructions only.
- Order stock reservation, delivery scheduling/tracking, or a delivery
  provider integration.
- Verified pharmacy/hospital onboarding, platform subscriptions, shop
  verification, or commercial tenant billing.
- A live manufacturer/distributor integration. Supplier suggestions and links
  open public searches; they do not prove authorization, stock, price, or place
  an order.
- Prescription upload or automated pharmacist review.
- Field-level encryption for customer/order/chat data, self-service account
  deletion, tamper-proof external audit, application-level rate limits, or
  tested production backup/restore.
- Production GCP setup, independent security testing, legal review, licensing,
  or regulatory certification.

The root `README.md`, `deploy/STAGING.md`, and `public/compliance.html` contain
additional deployment and launch caveats. Read their relevant sections before
making security, privacy, regulatory, or operational claims.

## Safety and security invariants

1. **Medicine safety:** Do not diagnose, recommend a medicine, suggest a
   substitute, or give treatment/dose advice. Catalog matching may identify
   only items actually present in the selected store's public catalog. Do not
   infer equivalence from similar names or strengths. Typo correction must
   stay within public listings for the selected area, be conservative and
   customer-selected, and tell the customer to confirm the exact product and
   strength with the pharmacy. Prescription-required requests need a
   responsible pharmacist's review; do not make automated approval a
   substitute.
2. **AI:** Preserve explicit customer opt-in, data minimization, allowlisted
   catalog IDs/intents, server-built fixed responses, and visible model errors.
   Never send customer identity, contact, address, order, or health details to a
   model. Do not add free-form medical chat or silently fall back to a model
   result when validation fails.
3. **Identity and authorization:** Never trust client-supplied role, owner,
   customer, or tenant identifiers. Use verified Identity Platform claims and
   existing role dependencies. Keep staff permissions narrower than owner
   permissions and customer endpoints separate from store endpoints. A local
   development sign-in bypass is allowed only with both the Vite development
   client flag and backend `APP_ENV=development` plus `DEV_AUTH_BYPASS=true`;
   it must never be enabled in staging/production or used with real data.
4. **Tenant isolation:** Every new tenant-owned query and mutation must be
   owner-scoped and compatible with transaction-local RLS context. Add or
   update migrations, RLS policies, indexes, and exact role grants together.
   Never grant broad privileges to future tables.
5. **Sensitive data:** Medicine-linked customer identity, contact, address,
   and order data can reveal health information. Minimize collection and
   retention, keep private data out of URLs/logs/email/analytics, and do not
   store diagnoses or clinical notes. Consent flags are not legal proof.
   Managed encryption at rest is not field-level encryption.
6. **Payments:** Never collect or store a UPI PIN, OTP, card security code, or
   payment credentials. Before implementing payment collection, confirm the
   requested provider, supported geography, merchant/account model, and
   required payment/refund flows. Use the provider's approved hosted/SDK
   checkout; verify payment status server-side using authenticated provider
   callbacks/webhooks, signature checks, idempotency, and an auditable
   transaction state. Do not trust browser redirects or screenshots as proof
   of payment. Keep fulfillment, refunds, reconciliation, and failure handling
   explicit.
7. **Deployment and compliance:** Never commit secrets, service-account keys,
   real customer data, or production credentials. Keep GCP roles least
   privilege and use Workload Identity/Secret Manager as documented. Templates
   with `__REQUIRED_...__` placeholders are incomplete until configured and
   tested. Do not claim legal compliance or production security; require
   qualified Indian privacy, pharmacy, payments, tax/accounting, and security
   review before real-data launch.

## Implementation workflow

For each request:

1. Inspect the worktree and the relevant UI, API, model, migration, tests,
   deployment templates, and docs. Search for existing patterns before adding
   another implementation.
2. Separate what already works from the requested behavior and its acceptance
   criteria. Do not implement the entire product roadmap in one change. If a
   choice affects architecture or safety (such as React Native vs. PWA, payment
   provider, delivery partner, verification model, or retention policy), ask
   the user before committing to it.
3. Make the smallest end-to-end change. Follow existing API, auth, validation,
   migration, and UI conventions. Treat client validation as UX only; enforce
   authorization and business rules in the API/database.
4. Add focused tests for the new behavior, including unauthorized access,
   cross-store isolation, invalid state transitions, and failure paths where
   relevant. Surface errors; do not return success-shaped defaults.
5. Run the smallest relevant backend tests, frontend lint/build, migration
   checks, or deployment validation. Report exactly what ran and what could not
   be verified.
6. Update directly related documentation, especially `README.md` and
   `deploy/STAGING.md` when deployment/security gates change. State whether a
   feature is implemented, a scaffold, or still requires a provider, external
   configuration, or professional review.

## Roadmap sequencing

Prefer separately reviewable slices:

1. Close privacy/security and production-readiness gaps: application-level
   protection for sensitive fields, rate limiting/abuse controls, deletion and
   retention lifecycle, monitoring, and tested backup/restore.
2. Define pharmacy/store onboarding, verification, tenant plans, and support
   operations before selling multi-tenant access.
3. Define order lifecycle and inventory consistency, then select and integrate
   approved payment and delivery providers.
4. Choose the mobile strategy with the product owner; reuse the API and
   authorization rules, and verify accessibility, low-bandwidth behavior,
   privacy disclosures, and store-release requirements.
5. Add advanced AI only for a documented non-clinical use case with explicit
   data boundaries, evaluation, opt-in, human oversight where needed, and a
   safe non-AI path.

Do not treat this sequence as approval to launch or process real customer data.
