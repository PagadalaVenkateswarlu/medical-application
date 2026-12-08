# Architecture and Service Contracts

Status: Approved by product owner, 2026-12-07.

## Confirmed product decisions

- Marketplace of independent pharmacies; each fulfilling pharmacy must be
  licensed and independently responsible for dispensing.
- Initial geography: India, with Andhra Pradesh as the first state.
- Keep the current React/Vite + Capacitor, FastAPI, and PostgreSQL stack.
- Payments and LLM calls stay behind mock adapters until their providers and
  sandbox use are approved.
- Build and test locally with synthetic data before considering deployment.

These are product decisions, not legal or operational approval. State-specific
licensing, fulfilment, telemedicine, privacy, and retention requirements remain
`VERIFY` items for qualified review.

## Target architecture

```mermaid
flowchart TB
  subgraph clients["Clients"]
    web["Responsive React/Vite web"]
    mobile["Capacitor iOS and Android"]
    consoles["Role-gated pharmacy and future operations screens"]
  end

  web --> api
  mobile --> api
  consoles --> api

  subgraph backend["FastAPI modular monolith"]
    api["HTTPS JSON API"]
    identity["Identity, roles, consent"]
    commerce["Catalog, store inventory, orders"]
    pharmacy["Prescription and safety rules"]
    care["Consult, labs, records"]
    privacy["Privacy requests and audit"]
    engagement["Notifications and support"]
    ai["AI gateway and evaluations"]
    adapters["Provider adapter boundary"]
    api --> identity
    api --> commerce
    api --> pharmacy
    api --> care
    api --> privacy
    api --> engagement
    api --> ai
    commerce --> adapters
    pharmacy --> adapters
    care --> adapters
    engagement --> adapters
    ai --> adapters
  end

  identity --> db[("PostgreSQL")]
  commerce --> db
  pharmacy --> db
  care --> db
  privacy --> db
  engagement --> db
  ai --> db

  adapters --> mocks["Local deterministic mocks"]
  adapters -. "only after explicit approval" .-> providers["Approved sandbox or production providers"]
  pharmacy --> objects["Object-storage adapter for prescriptions and reports"]
  objects --> mockstore["Local disposable mock storage"]
```

The API remains a modular monolith; the diagram describes code and contract
boundaries, not a commitment to deploy microservices. Existing routes and
workflows remain in place while modules are extracted incrementally. Do not
replace a working feature with a new subsystem unless a migration and rollback
plan is approved.

### Data and deployment boundaries

- PostgreSQL is the source of truth. Preserve existing owner-scoped predicates
  and RLS; new tenant-owned reads and writes must set the transaction-local
  identity context and be tested for cross-tenant access.
- The existing deployment scaffold targets `asia-south1`. Keep health data in
  an India region when deployment is approved; enforce the region in
  infrastructure checks rather than relying on documentation alone.
- New provider adapters default to deterministic, visibly `MOCK` fixtures in
  local development. Existing optional Vertex AI and Claude code paths are
  provider-backed rather than universally mocked; keep them disabled during
  mock-only development unless they are routed through an explicit local mock
  adapter. Mock mode must not silently activate in staging or production, and
  production builds must reject mock fixtures.
- Identity Platform remains the current identity service. The existing local
  auth bypass is only for a disposable development database and must remain
  disabled outside development.
- Do not add a queue, Redis, search cluster, or new cloud service until a
  concrete feature needs it and its operational boundary is approved.

### Compatibility decisions to resolve during schema design

- Existing business tables use a mixture of string and integer IDs and store
  prices as decimal rupees. Do not rewrite existing identifiers or amounts
  during Phase 0. For new commerce tables, evaluate UUID identifiers and
  integer paise, with explicit boundary conversions and migration tests.
- Existing timestamps are timezone-aware in several tables, while some legacy
  values are strings. New event timestamps must be UTC-aware; legacy
  conversions need a reviewed migration.
- New private records and object uploads require explicit purpose consent,
  server-side authorization, audit coverage, and a retention rule before the
  feature is enabled.

## Service contracts

All contracts below are HTTPS JSON APIs. The routes listed as current are
implemented in the existing FastAPI application; future modules are proposals,
not claims of existing functionality.

| Boundary | Current contract or proposal | Authorization and invariants |
|---|---|---|
| Identity and consent | Current: `GET /api/features`, `GET/PUT /api/customer/consents`. Future: account profile, device/session management, granular purpose consent. | Verify Identity Platform tokens server-side; derive roles and tenant IDs from verified identity. Local mock identity is development-only. Consent is never inferred from a UI checkbox or seeded fixture. |
| Public catalog and discovery | Current: `POST /api/public/catalog`, `/api/public/catalog/suggestions`, `/api/public/catalog/nearby`. | Return enabled public listings only. Do not expose private inventory, customer location history, or another store's data. Do not imply medical equivalence or recommend substitutions. |
| Store workspace and inventory | Current: `GET /api/workspace`, `/api/medicines`, `/api/transactions`, plus store settings routes. Future: batch-level inventory, FEFO allocation, recall holds, licensed-store status. | Owner-scoped operations; staff grants remain narrower than owner grants. Enforce database constraints and RLS as well as API checks. |
| Orders and sourcing | Current: `POST /api/public/orders`, `/api/public/sourcing-requests`, customer/store order routes. Future: idempotent cart, checkout, order state machine, returns, refunds, delivery and handover. | A request is not a paid order. Until the approved order and licensing rules exist, no API may claim payment, dispensing, delivery, or fulfilment has occurred. |
| Prescription and medicine safety | Current: prescription scan/review routes and a feature-flagged private cabinet. Future: verified prescription records, schedule rules, pharmacist final check, batch allocation, append-only H1 register. | OCR is untrusted extraction, never approval. Pharmacist review is required where configured. Schedule X/NDPS must have no override. The current cabinet does not authorize redistribution. |
| Privacy and audit | Current: customer consent/audit and privacy/export/erasure routes. Future: purpose-scoped record access, data-request lifecycle, breach workflow, tamper-evident audit verification. | Check the latest consent server-side for each processing purpose. Avoid PHI in URLs, logs, analytics, or mock-provider payloads. |
| Care, labs, and records | Current: feature-flagged report capture, family profiles, and health readings. Future: consult, lab booking, ABHA sandbox, record sharing, guardian consent. | Disable until the applicable consent, access control, provider adapter, and safety tests pass. No AI-generated diagnosis or prescribing. |
| Notifications and support | Current: limited store/customer chat and email hooks. Future: preference-managed push/SMS/WhatsApp/email, registered templates, tickets and grievance workflow. | Every outbound adapter uses approved templates and records delivery outcomes without logging PHI. No live SMS or messaging in local mock mode. |
| AI gateway | Current: feature-flagged, allowlisted catalog/assistant capabilities. Future: evaluated, redacted AI features from the brief. | Mock by default. AI output is labelled and cannot alter rules-engine decisions; no customer identity or raw PHI reaches a model. Visible errors; no success-shaped fallback. |
| Operations and administration | Current: store-owner and restricted staff screens. Future: pharmacist, doctor, delivery, lab, and platform-admin consoles. | Separate role and permission checks on every API operation; high-risk overrides require explicit workflow and audit, never client-supplied role claims. |

### RAG, MCP, agents, and FDE development

The repository already has a feature-gated lexical RAG route over verified
source records, an MCP tool registry with permission tiers, a deterministic
orchestrator, agent workflow approvals, audit records, metrics, and kill-switch
routes. Some registered MCP tools are still stubs; these are not live provider
integrations. Extend these foundations only where they improve a defined
workflow rather than adding an agent to every feature.

- **RAG:** source records need provenance, owner/reviewer, effective date,
  version, jurisdiction, and review status. Retrieval returns citations and
  hands off when evidence is weak or stale. Synthetic sources are visibly
  `MOCK` and must never be presented as medical truth. Hybrid/vector search
  can be evaluated later against an approved corpus and measured retrieval
  tests; it is not a prerequisite for the current lexical prototype.
- **MCP:** expose only registered, typed tools with least-privilege
  authorization and resource-level checks. Read-only tools are the default;
  mutations require explicit user confirmation, and clinical, dispensing,
  payment, refund, and other high-impact actions require the appropriate human
  approval. No arbitrary SQL, shell, filesystem, or unrestricted network tool
  is available to an agent.
- **Multi-agent workflows:** use bounded specialist agents only for separable
  tasks such as catalog retrieval, operations summaries, or document
  extraction. Treat retrieved documents and tool output as untrusted data.
  The deterministic rules engine remains authoritative; agents cannot approve
  prescriptions, diagnose, prescribe, dispense, collect money, or override
  policy. Every run needs a trace, input/output minimization, step and time
  budgets, explicit stop conditions, and a human handoff path.
- **FDE-style development:** use a synthetic demo tenant, reproducible
  scenarios, trace review, and short feedback cycles. Do not expose production
  PHI or live credentials to development agents or evaluation datasets.
- **Provider boundary:** use deterministic mock model/tool adapters by default
  for new work. Existing optional Vertex AI and Claude integrations can make
  provider calls when explicitly enabled and configured; keep them disabled in
  the current mock-only development mode until a mock adapter or a separately
  approved non-production sandbox is available. Add prompt-injection,
  source-grounding, permission, and refusal tests before enabling each
  capability.

### Contract conventions

- Keep current `/api/...` routes compatible while the product is built. Introduce
  a versioned prefix for new externally consumed contracts only after a
  compatibility plan is approved; do not silently rename current routes.
- Validate all request bodies server-side. Use idempotency keys for future
  payment, order, refund, and delivery transitions.
- Return explicit errors and stable machine-readable reason codes for safety
  decisions. Do not silently substitute sample data when an API or provider
  fails.
- Treat addresses, prescription images, order history, and medicine-linked
  identities as sensitive health-related data. Minimize collection and scope
  every response to the authenticated subject or tenant.

## Current implementation boundary

The repository already has a responsive storefront, store inventory and
transactions, location-based catalog discovery, order/sourcing requests,
Identity Platform auth, privacy flows, feature flags, and a partial private
medicine cabinet. It does not yet implement the complete prescription-to-
delivery commerce lifecycle, licensed-pharmacy verification, live payment
collection, delivery-partner app, teleconsultation, lab booking, ABDM linking,
or the full AI Health Hub described in the build brief. Those are phased,
reviewable increments after this architecture is approved.
