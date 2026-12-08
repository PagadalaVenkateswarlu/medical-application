# Threat Model

Status: Approved by product owner, 2026-12-07.

This is a design threat model for the current development application and
proposed pharmacy/health features. It is not a penetration test, VAPT result,
security certification, or authorization to use real customer data. Risks are
prioritized for design; evidence and test status must be refreshed before each
release.

## Scope and trust boundaries

```text
Customer / store owner / staff / future pharmacist, doctor, delivery, admin
                  |
          Browser or Capacitor client
    (untrusted inputs, local session, mock data)
                  |
       HTTPS API and authorization boundary
                  |
   FastAPI services, deterministic rules, adapters
       |              |                 |
 PostgreSQL/RLS   object storage     external providers
       |        (future boundary)   (mock by default)
       |
 backups, audit anchors, operational access
```

In scope: the existing React/Vite + Capacitor clients, FastAPI API,
Identity Platform token verification, PostgreSQL and RLS, prescription/report
files, current catalog/order/chat/privacy flows, RAG/MCP/agent foundations,
local demo data, and the proposed pharmacy, payment, delivery, consult, lab,
and AI modules.

Out of scope for this document: independent validation of Google Cloud or
Identity Platform, legal interpretation, cryptographic review, source-code
penetration testing, and provider assurance. Cloud resources are templates;
the production project is not provisioned or verified.

## Assets and security objectives

| Asset | Security objective |
|---|---|
| Identity tokens, linked phone, sessions, staff claims | Authenticate the right person; prevent account takeover and privilege escalation. |
| Patient identity, address, medicine interests, orders, chats | Minimize collection and disclosure; scope every read/write to subject and purpose. |
| Prescriptions, reports, family/guardian details, consultation records | Confidentiality, integrity, consent, retention, and authorized human review. |
| Store listings, stock, licence evidence, pharmacist reviews | Correct tenant ownership, accurate source/status, and no unauthorized dispensing. |
| Schedule rules, recalls, batches, prices, order states | Prevent prohibited, unsafe, expired, recalled, over-quantity, or over-MRP fulfillment. |
| Payments, refunds, invoices, delivery handover | Never expose payment credentials; prevent duplicate or unauthorized financial/state transitions. |
| Consent ledger, audit trail, rule decisions | Preserve accountability, integrity, provenance, and verifiability. |
| Model prompts, RAG sources, MCP tools, agent traces | Prevent PHI leakage, prompt injection, unauthorized tool use, and unsupported medical output. |
| Secrets, encryption keys, database backups, build artifacts | Restrict access, protect confidentiality, and support controlled recovery. |
| Synthetic fixtures and local bypass | Keep clearly separated from real people, production credentials, and production builds. |

## Threat register

| ID / risk | Threat and impact | Existing mitigations | Gaps and required controls |
|---|---|---|---|
| TM-01 High | Account takeover, OTP abuse, SMS pumping, or account enumeration could expose customer/store data or enable high-impact changes. | Identity Platform verifies ID tokens, revocation, and email; phone OTP is linked to an existing verified-email account. Provider abuse controls exist outside this repository. | Phone OTP is not the primary login flow; app-specific expiry/attempt/resend tests and step-up actions are absent; staff MFA is optional. Add rate/abuse controls, no-enumeration tests, step-up verification, mandatory staff/admin MFA, and recovery review. |
| TM-02 High | Development authentication or fixtures accidentally enabled outside local development could bypass real identity or contaminate production data. | Backend bypass requires both `APP_ENV=development` and `DEV_AUTH_BYPASS=true`; frontend has a separate development flag; seed scripts restrict to loopback `medicine_demo` with `app_runtime`. | Verify production build/config guards and CI checks; reject mock fixtures and bypass flags in staging/production. Keep development databases disposable and separate. |
| TM-03 High | Broken object-level authorization/IDOR could expose another store's or patient's orders, prescriptions, or records. | API owner predicates, transaction-local context, PostgreSQL RLS, customer/store route separation, and non-owner runtime role requirements. | Complete cross-tenant and cross-patient test suites for every new route; verify runtime grants, no `BYPASSRLS`, and all error paths. |
| TM-04 High | Forged, reused, misattributed, or prompt-injected prescription data could lead to unsafe order handling. | Current prescription photos are encrypted and feature-gated according to backend docs; extraction and review statuses exist; data is not sent to Claude. | Repository docs disagree about current upload availability. Pharmacist credential verification, prescriber validation, quantity/reuse constraints, file scanning, complete deletion, and red-team tests are not verified. OCR remains untrusted and cannot approve an order. |
| TM-05 Critical | Incorrect schedule classification, missing store licence checks, unsafe batch, or absent pharmacist final check could result in unlawful or unsafe dispensing. | Current store inventory flags and a private cabinet safety engine exist; cabinet sharing remains disabled. | No full schedule engine, store licence verification, batch/recall allocation, FEFO, pharmacist dispatch gate, or H1 register. Implement DB and transactional controls before any checkout/dispatch capability. |
| TM-06 High | Store owner/staff/admin privilege misuse or stale permissions could expose customer or financial records. | Staff grants are server-checked and narrower than owner permissions; some sensitive endpoints are owner-only. | Mandatory MFA, privileged admin console, IP allowlist, device controls, short session policy, and complete permission-revocation tests are absent or unverified. |
| TM-07 High | PHI or sensitive medicine interests could leak through logs, URLs, analytics, screenshots, support, or provider payloads. | Search uses POST bodies; some AI paths minimize data; email notifications omit order/customer details; consent/audit primitives exist. | Customer contact/address/order/chat are not application-encrypted; network/hosting metadata may still be logged; general PHI redaction and observability scrubbing are not proven. Define allowlists and run log/payload scans. |
| TM-08 High | Prompt injection in uploaded files, retrieved content, or MCP output could trigger unauthorized actions or override safety policy. | RAG is source-gated; MCP tools are registered with tiers; deterministic routing, approval workflows, and a kill-switch foundation exist. | The engine/tool integration is incomplete and red-team tests are absent. One current tier-2 MCP path reads `customer_approved` from request arguments; replace this client assertion with a server-recorded approval before activating mutating tools. Keep rules engine authoritative. |
| TM-09 High | External model/provider could receive personal or health data, retain it, or return unsupported medical claims. | Existing optional Vertex AI and Claude paths are feature-gated; selected paths are opt-in and restrict data to public catalog IDs/fixed server responses. Newly planned providers are intended to use local mocks. | Existing integrations are provider-backed, not universally mocked. Keep them disabled in mock-only development unless routed through a mock adapter or an approved non-production sandbox. Provider contracts, in-region processing, retention, complete PHI redaction, evaluation thresholds, and vendor review are unverified. |
| TM-10 High | Insider or database operator could alter consent, order, H1, wallet, audit, or AI history. | Existing customer/store audit records and PostgreSQL role separation are present in parts of the system. | Full append-only grants/triggers, hash-chain verification, external signed anchors, and privileged-action monitoring are absent. A hash chain alone is not tamper-proof. |
| TM-11 High | Double reservation, stale inventory, expired/recalled stock, or concurrent state changes could fulfill an invalid order. | Current store transaction updates use database transactions; the private cabinet fails closed when recall status is unavailable. | No batch-level reservation/recall workflow for customer orders. Add row locking or equivalent atomic allocation and concurrency tests before stock reservation. |
| TM-12 High | Payment/refund replay, forged success, duplicate charge, or card data storage could cause financial loss or PCI exposure. | No online payment collection is currently implemented; checkout provider is chosen as mock-only for now. | No provider adapter, idempotency, authenticated webhook verification, refunds/reconciliation, or card-data scan exists. Never trust client redirects or screenshots as payment proof. |
| TM-13 High | Delivery handover fraud, address disclosure, or unauthorized delivery status changes could expose customers or misdeliver medicine. | No delivery partner workflow or home-delivery dispatch is currently claimed. | Implement masked contact, purpose-limited address access, state machine, OTP verification, and delivery audit before enabling. |
| TM-14 High | Consent could be bypassed client-side, stale, mis-scoped, or fail to stop processing after withdrawal. | Customer consent endpoints, notice versions, RLS, and cabinet consent gating exist; cabinet revocation deletes cabinet rows. | Current consent is mutable state rather than a complete append-only ledger; every new PHI route needs latest-purpose consent and withdrawal race tests. Consent flags are not legal proof. |
| TM-15 High | Audit gaps, deletion, or tampering could prevent investigation or conceal PHI access. | Customer/store audit metadata are recorded for some flows. | No complete hash chain, daily verification, external anchor, universal PHI event coverage, or independently tested incident procedure. Fail closed if required audit persistence fails. |
| TM-16 High | Over-retention, incomplete deletion, or untested restore could expose data or destroy required records. | Retention job is suspended by default; privacy export/erasure and anonymization scaffolding exists. | No comprehensive account deletion/retention exceptions or tested backup restore. Define record-level retention with counsel; run restore and erasure tests before real data. |
| TM-17 High | Secret leakage or supply-chain compromise could expose cloud/database/provider access. | Deployment templates use Workload Identity, Secret Manager mounts, non-root images, read-only filesystems, and placeholder values. | No real deployment validation, independent dependency/SAST/SBOM evidence, rotation drill, or IAM review is recorded. Keep secrets server-side and never commit keys. |
| TM-18 High | DDoS, scraping, brute force, SMS abuse, or agent loops could exhaust service or incur provider cost. | Cloud Armor is referenced by deployment scaffold; optional API mutation limiter and agent action limits exist. | Mutation limiting is optional and per-process, not a shared quota. Configure WAF/shared limits, quotas, budgets, alerts, and provider kill switches before public access. |
| TM-19 High | Data could be processed or stored outside intended geography despite the Mumbai scaffold. | GKE/Cloud SQL placeholders target `asia-south1`. | Region naming is not proof of residency or model processing location. Add an infrastructure policy check; verify backups, logs, analytics, object storage, and vendor processing region. |
| TM-20 Medium | Unregistered or unreviewed notifications could disclose PHI or violate provider rules. | Email notifications are designed to contain no order/customer details. | No general registered-template registry, DLT verification, or delivery preference center; keep SMS/WhatsApp mocks until approved. |
| TM-21 High | Mock medicine/source records could be mistaken for real clinical guidance or production inventory. | Demo records are visibly marked `DEMO`; local demo mode is explicitly gated and read-only; medicine cabinet fixtures are synthetic. | No full production-build rejection of mock content is verified. Mark all mock RAG/source responses and block production inclusion. Never use invented interaction, dosage, schedule, or clinical facts. |
| TM-22 Medium | Mobile device compromise, screenshots, insecure local persistence, or untested native permissions could expose data. | Capacitor packaging and responsive UI exist. | Certificate pinning, root/jailbreak detection, app-integrity checks, screenshot controls, biometric lock, and physical-device security tests are absent/unverified. Do not claim native app readiness. |
| TM-23 High | Outage or database corruption could cause duplicate, partial, or lost order/privacy transitions. | Health probes, migration job scaffold, and a suspended retention job exist. | Backups/restore, idempotent workflows, queue durability, failover, alerting, and disaster-recovery targets are not verified. Keep external actions mock-only and test rollback/reconciliation. |

## Required design controls

1. **Identity and authorization:** all roles and tenant/subject IDs come from
   verified server-side identity and persisted permissions. Deny by default.
   Local bypass is only for local disposable development.
2. **Data minimization:** no PHI in URL paths/query strings, routine logs,
   analytics, model training, or broad MCP context. Encrypt sensitive fields
   and files with managed keys before real-data use.
3. **Purpose and audit:** server-check current consent on every applicable
   access; audit actor, purpose, resource, action, and outcome without raw
   content. Required audit failures block protected operations.
4. **Rules and human approval:** database constraints plus transactional rules
   checks; no UI-only policy. OCR, RAG, MCP, and agent output are untrusted.
   Human approvals are server-recorded, scoped, and not supplied as client
   booleans.
5. **Provider isolation:** mock adapters by default; credentials in a secret
   manager only after approval. Use explicit timeouts, quotas, idempotency,
   visible errors, and kill switches.
6. **Operations:** non-owner/no-`BYPASSRLS` runtime DB role, separate migration
   and retention identities, reviewed grants, secret rotation, monitoring,
   incident response, and tested backup/restore.
7. **Development isolation:** no production credentials/data in local mode.
   Fixtures carry `MOCK`/`DEMO` markers; production artifacts reject them.

## Security test and launch gates

- Map threats to the test catalogue in
  [COMPLIANCE_MATRIX.md](COMPLIANCE_MATRIX.md), especially T-09 to T-15,
  T-19 to T-23, T-24 to T-27, and T-29.
- Complete API authorization/IDOR tests, PostgreSQL RLS tests using the actual
  non-owner role, secret/dependency scanning, static checks, adapter contract
  tests, and mobile permission/session tests.
- Run a qualified independent VAPT and fix critical/high findings. Test
  incident response, breach escalation, key rotation, database restore,
  deletion/retention, and rollback.
- Confirm production build rejects dev auth bypass, mock data, unapproved
  providers, missing required secrets, and non-India infrastructure settings.
- Obtain pharmacy, privacy, payments, tax, and security review. No item in this
  threat model is a compliance sign-off or approval to deploy real data.
