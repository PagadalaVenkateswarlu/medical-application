# Pharmacy Platform Audit

Audit date: 2026-12-06

Status: read-only audit complete. No application code or database data was changed during this audit.

## Executive summary

The app has a working customer storefront, owner workspace, PostgreSQL-backed account/order/AI scaffolds, and many additive feature surfaces. The web build and 103 backend tests pass. The major launch blockers are that most features remain disabled, several advanced flows are provider or data integrations rather than complete workflows, customer/order data remains partially unencrypted, MFA/passkeys/mobile hardening are incomplete, and no production restore, penetration test or professional legal/pharmacy/security review is recorded.

## 1. Existing functionality inventory

| Area | Evidence | Regression coverage | Status |
|---|---|---|---|
| Customer and owner authentication | Identity Platform verification, verified-email enforcement, owner/customer/staff role dependencies in [backend/app/auth.py](/Users/pagadalavenkateswarareddy/Downloads/medicine-application/backend/app/auth.py) | 103 backend tests; auth tests cover verified customer sign-in and role checks | Working locally; production setup and MFA policy need review |
| Local development sign-in | `DEV_AUTH_BYPASS` in [src/lib/devAuth.js](/Users/pagadalavenkateswarareddy/Downloads/medicine-application/src/lib/devAuth.js) and [backend/app/auth.py](/Users/pagadalavenkateswarareddy/Downloads/medicine-application/backend/app/auth.py) | Existing API security tests | Working only as synthetic local demo |
| Medicine catalog and public search | Public catalog/search routes in [backend/app/main.py](/Users/pagadalavenkateswarareddy/Downloads/medicine-application/backend/app/main.py); owner inventory UI in [src/App.jsx](/Users/pagadalavenkateswarareddy/Downloads/medicine-application/src/App.jsx) | API security and Vertex/Claude tests | Implemented |
| Cart and store selection | Customer cart functions and pharmacy selection in [src/Storefront.jsx](/Users/pagadalavenkateswarareddy/Downloads/medicine-application/src/Storefront.jsx) | No focused browser/cart test is present | Partial |
| Checkout/order request | `POST /api/public/orders` and order status APIs in [backend/app/main.py](/Users/pagadalavenkateswarareddy/Downloads/medicine-application/backend/app/main.py); request UI in [src/Storefront.jsx](/Users/pagadalavenkateswarareddy/Downloads/medicine-application/src/Storefront.jsx) | Order security tests; no browser checkout test | Implemented as request/bill, not online checkout |
| Order tracking | Customer order list/details/status UI and owner order queue | Order payload and transition tests | Implemented for request lifecycle; no courier integration |
| Store chat | Customer/chat owner endpoints and chat UI | API security/chat tests | Implemented |
| Consent and audit | Consent/audit migrations and APIs in [backend/app/main.py](/Users/pagadalavenkateswarareddy/Downloads/medicine-application/backend/app/main.py) | Consent/audit unit tests | Implemented as baseline tables; not tamper-proof external audit |
| Feature flags | Central flag registry in [backend/app/feature_flags.py](/Users/pagadalavenkateswarareddy/Downloads/medicine-application/backend/app/feature_flags.py) | Feature flag tests | Implemented; all new flags default OFF |
| Staff/team permissions | Staff invitation and section permission APIs and RLS | API security tests | Implemented |
| Privacy export/erasure | Privacy endpoints and retention job | API security tests | Partial; identity/field-level deletion gaps remain |

Regression baseline:

- Backend: 103 tests passed.
- Frontend: `npm run build` passed.
- Frontend lint was previously used but no standalone lint baseline is recorded for this audit.
- No browser end-to-end login/search/cart/checkout/order suite is present.
- No mobile native automated test suite is present.

## 2. Roadmap and canvas status

| Item/screen | Status | Evidence | Gaps and risks | Effort |
|---|---|---|---|---|
| Security baseline | Partial | Consent/audit models, RLS migrations, AES-GCM prescription/report utilities, Secret Manager templates, security headers, Cloud Armor scaffold | No MFA/passkey enforcement, app-level distributed rate limiting, production encrypted backup/restore proof, SBOM, incident plan, break-glass, mobile hardening or penetration test | L |
| Prescription upload and review (B, AA) | Partial | Encrypted upload/review routes, additive review metadata, Claude extraction gateway, dedicated owner queue and approve/edit/reject API/UI in [src/Storefront.jsx](/Users/pagadalavenkateswarareddy/Downloads/medicine-application/src/Storefront.jsx) | Live Claude extraction must be configured/tested; pharmacist licence identity remains unverified; interaction/allergy data must be completed by licensed profile sources | L |
| AI search/assistant (A, C, D, Y) | Partial | `/api/ai/chat`, catalog-only Claude gateway, Y-home search/cards/mobile nav, and privacy-minimized `/api/customer/ai-history` | Voice remains disabled pending backend transcription; live Claude key/model/provider is unverified; feature flags stay OFF | M |
| Dose reminders/refills (E) | Partial | Reminder/dose/refill models, APIs and UI in [src/Storefront.jsx](/Users/pagadalavenkateswarareddy/Downloads/medicine-application/src/Storefront.jsx) | No push/SMS provider, push entitlement or offline scheduler; estimate assumptions need clinical review | M |
| Family profiles/allergy guard/safe checkout (M, Z) | Partial | Family profile tables/APIs and allergy guard before public order | UI profile switcher and cart guard are incomplete; no interaction engine or duplicate-ingredient check; no payment-after-approval workflow | L |
| Cheaper alternatives (O) | Partial | Generic-ingredient endpoint in [backend/app/main.py](/Users/pagadalavenkateswarareddy/Downloads/medicine-application/backend/app/main.py); advanced-care card | Strength/form matching is incomplete; no product-page UI or explicit ask/confirmation | M |
| Order tracking/recovery (X) | Partial | Order status timeline UI, delivery-like recovery endpoint | No live courier MCP, slot integration, cancellation/refund provider or durable handoff summary | L |
| Medical reports (G, I-L) | Partial | Capture/confirm/report models, report AI and UI | Low-confidence editable check UI is incomplete; trend line and PDF share are incomplete; AI provider is not live-tested; field-level deletion/retention policy needs completion | L |
| Interaction checker (F) | Partial | Consent and `/api/interaction-check` endpoint; UI chip checker | Licensed interaction database is not configured; always returns `No data found`; no pair explanation model | L |
| Medicine cabinet/box scan (N, R) | Partial | Cabinet table/APIs and deterministic expiry status | Box OCR/vision route/prompt absent; add-from-scan, disposal/reorder UI and expiry notifications absent | L |
| Agent platform | Partial | Agent run/workflow/tool-audit tables, MCP-style registry, routing, limits and approval API | MCP transports are app-local not stateless HTTP MCP/OAuth/OIDC servers; no external MCP servers; no durable worker/resume; no real OTel exporter or prompt-cache integration; Tier 3 is blocked, not approved-workflow integrated | L |
| Availability agent (U) | Partial | Availability endpoint and advanced-care card | No live status steps, partner stock MCP or back-in-stock persistence/notification | L |
| Concierge plan approval (V) | Partial | Durable workflow table, plan creation/approval API and UI | No allergy/interaction gate in plan creation, no plan edit/cancel by step, no execution and no pharmacy/doctor split approval | L |
| Answers with sources RAG (W) | Partial | `rag_sources`, `rag_chunks`, answer and feedback endpoints | No verified ingestion, hybrid retrieval, reranker, re-index job or source-card UI; weak retrieval fallback exists | L |
| Health tracker (P) | Partial | Health-reading table/APIs | No 7-day chart, safety-limit contacts, weekly Claude insight or PDF doctor share | L |
| Agent evaluation/rollout | Partial | Metrics and kill-switch tables/APIs and unit tests | No 200+ golden sets, automated eval suite, shadow/limited-rollout dashboard or kill-switch UI | L |
| Symptom check (H) | Partial | Editable JSON rule file and `/api/symptom-check` with emergency rules | UI is present, but add-to-catalog outcomes, 5-step full flow and provider tests need completion | M |
| Emergency card (Q) | Partial | Emergency-card table/APIs | No lock-screen export/link, expiry, audit share or UI; field consent toggles incomplete | L |
| Caregiver alerts (S) | Partial | Invite/revoke table/APIs | No acceptance flow, dose alerts, call/reminder actions or report/notes isolation tests | L |
| Store owner insights (T) | Partial | Deterministic low-stock/open-request endpoint and owner table | No expiry forecast, question counts, supplier-order review UI or Claude summary | L |
| Doctor consult | Missing | Live chat/consult infrastructure only general chat | No booking, video/chat, pre/post-visit approvals | L |
| Wearables | Missing | No health-platform integration | No Apple Health/Android Health Connect, per-data consent or sync | L |
| Insurance helper | Missing | No document extraction/form model | No bill OCR, form schema or user review | L |
| Vaccination tracker | Missing | No vaccine schedule/reminder model | No schedules, reminders or provider workflow | L |
| Cold-chain tracking | Missing | No courier temperature/time-out-of-fridge model | No provider integration or notices | L |
| Women's/child health modules | Missing | No dedicated module | Missing from scope | L |

Canvas screens:

| Canvas | Status | Notes |
|---|---|---|
| A, C, D, Y Customer home | Partial | Customer home, search, quick cards, AI assistant and mobile nav exist. Prescription, dose and refill cards are conditionally implemented but not complete end-to-end. |
| B Prescription upload | Partial | Feature-disabled encrypted photo upload and pharmacist review exists. |
| AA Pharmacist review queue | Partial | Owner order queue has photo/audit/additions, but no dedicated queue and extracted-medicine side-by-side check. |
| E Reminders/refills | Partial | API/UI exists, no notifications or complete refill estimate provider. |
| F Interaction check | Partial | UI/API scaffold; database missing. |
| G, I-L Reports | Partial | Capture/check/save/results foundations; missing full low-confidence UI/trends/PDF. |
| H Symptom check | Partial | Config and endpoint; full 5-step UI/outcomes partial. |
| M Family profiles | Partial | Backend only; no complete switcher/allergy/cart guard UI. |
| N Medicine box scan | Missing | No vision route or UI. |
| O Alternatives | Partial | Backend deterministic match only; product/search UI incomplete. |
| P Health tracker | Partial | API/table only; chart/insights/PDF absent. |
| Q Emergency card | Partial | Table/API only; no share UI or audit. |
| R Medicine cabinet | Partial | API/status logic; no notifications/box integration UI. |
| S Caregiver alerts | Partial | Invite/revoke only. |
| T Store owner insights | Partial | One deterministic insight endpoint; no dashboard supplier workflow. |
| V Concierge | Partial | Workflow/approval foundation; no allergy gate/edit/cancel/execution. |
| W Source-grounded answers | Partial | Lexical scaffold, no verified hybrid RAG or reranker. |
| X Order recovery | Partial | Non-integrated proposal endpoint; no courier timeline. |
| Z Safe checkout | Missing | No dedicated checkout safety screen or payment gate. |

## 3. Security gap list

1. MFA/passkeys are not enforced for owners, staff or pharmacists.
2. Customer/account password-only sign-in does not establish pharmacist licensure.
3. No application-level distributed rate limit or MCP OAuth/OIDC authorization server is implemented.
4. Prescription/report encryption is implemented, but contact/address/order/chat health-linked fields remain plaintext.
5. No independent encryption-key rotation, re-encryption or restore test is verified.
6. Audit events are PostgreSQL rows, not append-only/tamper-proof external audit storage.
7. AI gateway implementations have in-process limits and are not distributed per replica.
8. Claude/RAG/health feature providers are not live-tested.
9. RAG does not have verified ingestion, source approval or a reranker.
10. MCP tools are local FastAPI routes with no stateless HTTP MCP protocol or OAuth/OIDC metadata.
11. Agent workflow is durable in PostgreSQL but has no background worker/resume and no real OpenTelemetry exporter.
12. Prompt caching is not implemented.
13. Mobile Keychain/Keystore, biometric unlock, certificate pinning and attestation are not implemented.
14. No break-glass access workflow or alerting.
15. Cloud Armor placeholders, TLS Ingress placeholders and Secret Manager mounts exist but are not provisioned/verified.
16. Backup restore is documented but not tested in this repository.
17. CI includes tests/builds and `npm audit`, but no SBOM, image vulnerability gate or DAST/SAST gate is present.
18. No independent penetration test, pharmacy/doctor content review or Indian legal/privacy review.
19. Existing demo and debug data must remain disabled in production.
20. `/api/agent/kill-switch` is owner-scoped but no per-agent UI and no kill-switch middleware enforcement is complete.

## 4. Recommended Tier 1 build order

### Prescription review phase progress

- Added additive prescription review metadata and order-family-profile link.
- Added strict Claude Sonnet extraction behind the existing prescription feature flag and API key configuration.
- Added owner-only `/api/prescription-reviews` and approve/edit/reject endpoints with audit records.
- Added a dedicated AA-style review section beside the existing order queue.
- The owner Overview now links directly to the AA review queue, and the Online
  orders page checks the server-side prescription flag and explains when the
  queue is disabled instead of showing an empty queue. The runtime
  `/api/features` check on 2026-12-06 reported all roadmap flags false.
- Customer Advanced Care and the owner Feature status page now list the
  implemented and scaffolded modules with their live server-flag state and
  readiness caveats. This makes disabled modules visible without enabling
  safety-sensitive features or implying incomplete integrations are ready.
- Existing order routes and public cart flows remain backward compatible.
- No live Claude key call was performed; configure `ANTHROPIC_API_KEY` or `ANTHROPIC_API_KEY_FILE` before enabling extraction.

### AI search and Y-home phase progress

- Added privacy-minimized AI chat history with audit and RLS.
- History stores only the assistant reply, explanation and matched catalog IDs, never raw prompts.
- Existing Y-home search, quick cards, next-dose/refill cards and mobile bottom nav remain intact.
- Voice remains explicitly disabled; enabling it requires backend transcription and separate privacy review.

### Security baseline phase progress

- Optional `FEATURE_ADVANCED_SECURITY` mutation rate limiting added in [backend/app/security.py](/Users/pagadalavenkateswarareddy/Downloads/medicine-application/backend/app/security.py).
- Optional MFA claim enforcement added for configured privileged roles in [backend/app/auth.py](/Users/pagadalavenkateswarareddy/Downloads/medicine-application/backend/app/auth.py).
- Existing functionality remains unchanged when these controls are OFF.
- Tests cover default feature-off behavior, MFA enforcement when enabled, and per-subject mutation limits.

1. Close launch security baseline and missing regression tests.
2. Add browser/E2E tests for login, search, cart, order request and existing order transitions.
3. Complete the dedicated prescription review queue (AA) and final approve/edit/reject API.
4. Complete family-profile/allergy guard and Z safe checkout.
5. Complete medicine search/assistant Y and prescription/AI configuration.
6. Complete dose reminders/refills E and notification provider.
7. Complete alternatives O and product/search UI.
8. Complete order tracking/recovery X.

Tier 1 item 1 should precede live AI or health-data use. Tier 2 and Tier 3 remain deferred until Tier 1 acceptance.

## 5. Added-test gaps

Required missing tests for existing features:

- Login: browser sign-up, sign-in, sign-out, email verification, role separation and invalid/revoked token.
- Search: region, public listing, exact-name and no-match behavior.
- Cart: one-store-only cart, quantity limits, stale stock and switch-store confirmation.
- Checkout: privacy notice, contact/address validation and no real payment capture.
- Orders: create, list, review, confirm, complete, decline, cross-store/cross-user isolation.
- Allergy guard: profile scope, duplicate ingredient, active-medicine and acknowledged warning.
- Substitute match: ingredient/strength/form exact match only.
- Prescription: upload consent, RLS, encrypted round-trip, review transitions and 30-day deletion.
- Emergency: exact words and fixed banner behavior.

## 6. Validation status

- Baseline backend suite: 103 tests passed.
- Security baseline backend suite: 107 tests passed.
- Latest backend regression run: 111 tests and 12 subtests passed.
- Frontend build: passed.
- Targeted lint: completed; pre-existing React hook, date-purity, and unused-symbol warnings remain.
- Customer browser check: 19 roadmap module cards rendered with the live flag state; all were correctly shown as off.
- Owner feature-status route and navigation were added; authenticated visual verification was not performed.
- `backend/requirements-dev.txt` now declares pytest for repeatable backend test setup.
- Alembic head at audit start: `20261213_0020`.
- API readiness: `/health/ready` returns ready.
- Live `/api/features` check: all roadmap flags returned false; feature defaults remain OFF.
- Browser reload: the customer location-first page renders without the previous runtime errors.
