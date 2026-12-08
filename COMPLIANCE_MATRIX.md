# Compliance Matrix and Test Stubs

Status: Approved by product owner, 2026-12-07.

This matrix compares the user-provided build brief with the current repository.
It is not a legal opinion, a regulatory assessment, or proof of licensing. All
statutory interpretations, commencement dates, exemptions, timelines, drug
lists, and state-specific requirements below remain `VERIFY` with qualified
Indian pharmacy, healthcare, privacy, payments, tax, and security advisors.
The existing [regulatory readiness checklist](public/compliance.html) and
[staging gate](deploy/STAGING.md) are the current project caveats.

## Status definitions

- **Existing:** evidence of a current implementation in the repository; still
  subject to feature and security tests.
- **Partial:** some relevant code exists, but the stated control is incomplete.
- **Not implemented:** no supporting workflow/control was found in the current
  product.
- **Mock only:** synthetic development support exists; no real provider or
  regulatory source is configured.
- **VERIFY:** a qualified professional or official source must confirm scope,
  interpretation, or current requirements before activation.

Never infer compliance from a checkbox, mock fixture, cloud region name,
feature flag, or successful unit test.

## Compliance and product control matrix

| ID | Topic and requirement from brief | Current evidence/status | Control and verification needed |
|---|---|---|---|
| C-01 | Marketplace/store licensing and liability | **Not implemented; synthetic mock workflow only.** Local development and explicitly allowlisted synthetic staging support metadata-only clinic/pharmacy applications and simulated admin decisions; there is no document upload, authoritative license check, renewal control, or production verification. | Decide the legal marketplace model, evidence/renewal flow, suspension, scope, and responsibility with counsel and the relevant AP authority; implement a real verified provider/process before onboarding. |
| C-02 | Pharmacist registration and final dispensing check | **Not implemented; simulation only.** Synthetic prescription-review decisions do not verify pharmacist identity/registration, count as clinical review, or authorize dispensing; no dispatch lifecycle exists. | Verify registration source and validity; enforce final check before dispatch; test expiry/revocation and audit. |
| C-03 | Prescription fields, validity, reuse, and quantity | **Not implemented for real workflows.** Development/allowlisted staging can store synthetic test images and simulate review states; production routes are disabled. The simulation does not verify prescriber identity, validity, reuse, or quantity. | Confirm fields/retention with counsel; implement authoritative review state and prescribed quantity controls; prevent reuse/over-dispensing. |
| C-04 | Schedule G/H/H1, X/NDPS sale and telemedicine rules | **Not implemented; VERIFY.** Current catalog has a simple prescription flag, not a schedule engine. | Obtain current official lists and legal interpretation; encode non-overridable X/NDPS constraints in DB and API; see T-01, T-02, T-16, T-17. |
| C-05 | Advertising and reviewed copy | **Not implemented; VERIFY.** No legal-copy review workflow is documented. | Add copy author/reviewer/status/version history and block unreviewed content; have counsel review banners and notification templates. |
| C-06 | Seller/MRP/expiry/return/GST invoice disclosures | **Partial; VERIFY.** Store listings and manual bills exist; there is no validated GST invoice or complete legal return policy. | Confirm seller disclosure, Legal Metrology, HSN/GST, tax, refund/return rules with qualified advisors before building checkout. |
| C-07 | Grievance officer, acknowledgement/resolution timing | **Not implemented; VERIFY.** No grievance queue, named officer workflow, or timers found. | Counsel confirms applicability and deadlines; implement tracked tickets, acknowledgement/escalation, and audit; see T-20. |
| C-08 | Privacy notices and granular consent | **Partial; VERIFY.** Purpose consent and customer audit metadata exist; the current consent row is mutable and does not implement every brief purpose. | Approve jurisdiction-specific notices/purposes; move to an append-only consent event ledger; enforce latest state server-side; see T-09. |
| C-09 | Access, correction, erasure, nominee, retention exceptions | **Partial; VERIFY.** Export, erasure/anonymization, and retention scaffolding exist; comprehensive self-service account deletion and legal-retention workflow do not. | Define retention by record type with counsel; add data-request lifecycle and auditable exceptions; see T-19. |
| C-10 | Children, guardian consent, and age-related controls | **Not implemented; VERIFY.** Family profiles exist but are not guardian authorization for ordering/consultation. | Counsel must confirm applicable rules/exemptions; add verified guardian consent and age-gated flows; see T-10. |
| C-11 | Breach response and notices | **Not implemented; VERIFY.** No breach incident workflow or timed notification task was found. | Confirm current obligations and contacts with counsel; implement incident record, timer, evidence, escalation, and drills; see T-21. |
| C-12 | CERT-In logs, reporting timeline, India-local retention | **Not implemented; VERIFY.** Existing application logs do not establish compliant log residency, retention, or reporting. | Confirm current CERT-In directions and scope; define clock sync, retention, incident runbook, and India storage; see T-21. |
| C-13 | ABDM/ABHA | **Not implemented.** No ABDM adapter or linking workflow found. | Use official sandbox and consent flows only after provider and legal review. |
| C-14 | Payments, refunds, RBI/PCI-DSS | **No online collection.** Manual payment instructions exist; payment/refund APIs are absent. | Keep payment adapter mocked. Select and review a supported provider before sandbox; never store raw card credentials; see T-22. |
| C-15 | Data residency and encryption | **Partial; VERIFY.** GCP scaffold names `asia-south1`; a static Cloud Build region policy check covers current deployment/build references, not all provisioned resources or processing. Prescription images have field encryption, but general customer/order data do not have field-level encryption. | Verify all storage/model processing locations; extend infrastructure checks and sensitive-field encryption/key lifecycle; see T-25, T-29. |
| C-16 | SMS DLT templates and abuse controls | **Partial; VERIFY.** Identity Platform phone linking/OTP exists; no registered template registry or platform-wide OTP abuse test was found. | Confirm DLT requirements and provider configuration; enforce templates, throttles, lockouts, and account-enumeration resistance; see T-11, T-23. |
| C-17 | E-pharmacy draft/readiness controls | **VERIFY.** The brief identifies these as draft/readiness items; no legal status is asserted here. | Legal advisor determines applicability; keep unapproved licensing/helpline/reporting controls disabled until decision. |
| C-18 | App-store disclosures and health-app declarations | **Not verified.** Capacitor scaffolding exists; no Play/App Store submission or declaration is evidenced. | Complete current platform declarations, privacy labels, permissions, and release review before publishing. |
| C-19 | Legal-page CMS and review state | **Not implemented.** Static compliance information exists; no editable legal CMS/reviewer workflow found. | Add versioned legal pages only after counsel supplies approved copy; retain publication/review history. |
| C-20 | RAG/MCP/agents and AI guardrails | **Partial/mock.** Feature-gated lexical RAG, MCP registry, deterministic routing, approval workflows, audit/metrics/kill-switch foundations exist; some tools are stubs and no complete red-team evaluation is evidenced. | Use verified versioned sources, minimize inputs, mock providers, human approval, and fail-closed rules. No agent can diagnose, prescribe, dispense, collect money, or override policy; see T-24 to T-27. |
| C-21 | Original design and non-copying | **Existing project styling; ongoing requirement.** | Keep original brand, copy, assets, and interaction design; benchmark only broad workflows. |
| C-22 | Synthetic development data and provider mocks | **Partial.** Local auth bypass and synthetic pharmacy/cabinet fixtures exist; integrations are not all behind mock adapters and production-build rejection is not verified. | Keep fixtures visibly `MOCK`; reject mock mode outside development; add adapter contract tests and a build guard before broader feature work. |
| C-23 | Recall administration and medicine-share eligibility | **Partial; fail-closed.** A feature-gated platform-admin registry stores manual recall entries, and a separate local-only mock clinic-application/review workflow exists. Neither is authoritative or connected to cabinet eligibility; no listing/transfer routes exist. Cabinet recall status remains fail-closed. | Verify official recall data and matching rules, clinic/pharmacy credentials, country policy and legal approval before connecting any registry or verification status to eligibility. |

## Phase 1 test stubs

These are required test names/scenarios, not claims that executable tests
already exist. Implement the tests before the corresponding feature code. Each
stub must use synthetic fixtures and run against the same constraints enforced
in production code. The rules-engine document supplies 20 cases per core rule.

| Test | Stub / required assertion | Current status |
|---|---|---|
| T-01 | `test_schedule_rules.py::test_x_ndps_never_sellable_in_database_or_cart` | Not implemented |
| T-02 | `test_prescription_rules.py::test_required_schedule_needs_verified_patient_rx` | Not implemented; synthetic review simulation does not satisfy this control |
| T-03 | `test_dispatch_rules.py::test_dispatch_requires_recorded_valid_pharmacist_check` | Not implemented |
| T-04 | `test_dispatch_rules.py::test_dispatch_requires_active_unexpired_store_license` | Not implemented |
| T-05 | `test_prescription_rules.py::test_total_dispensed_never_exceeds_rx_quantity` | Not implemented |
| T-06 | `test_order_pricing.py::test_unit_price_cannot_exceed_mrp_in_paise` | Not implemented |
| T-07 | `test_batch_allocation.py::test_expired_recalled_or_short_shelf_batches_never_allocate` | Not implemented |
| T-08 | `test_h1_register.py::test_h1_register_is_written_and_immutable` | Not implemented |
| T-09 | `test_consent_processing.py::test_latest_purpose_consent_required_and_withdrawal_immediate` | Partial consent primitives |
| T-10 | `test_guardian_consent.py::test_minor_order_and_consult_block_without_guardian_consent` | Not implemented |
| T-11 | `test_auth_abuse.py::test_otp_expiry_attempt_resend_limits_and_no_enumeration` | Provider behavior not verified |
| T-12 | `test_step_up_auth.py::test_sensitive_actions_require_recent_step_up` | Not implemented |
| T-13 | `test_staff_mfa.py::test_staff_and_admin_require_mfa` | Platform-admin claim requires MFA; staff MFA remains optional and broader flow needs tests |
| T-14 | `test_idor.py::test_subject_a_cannot_read_subject_b_or_other_store_data` | Partial RLS/owner predicates; full suite unverified |
| T-15 | `test_audit_integrity.py::test_phi_access_is_logged_and_hash_chain_verifies` | Partial audit; no hash chain |
| T-19 | `test_data_erasure.py::test_erasure_removes_nonretained_data_and_logs_exceptions` | Partial export/anonymization |
| T-20 | `test_grievance_timers.py::test_acknowledgement_and_resolution_timers_escalate` | Not implemented |
| T-21 | `test_breach_workflow.py::test_breach_incident_starts_required_notification_timers` | Not implemented |
| T-22 | `test_payment_data.py::test_no_card_number_or_security_code_is_persisted` | No online payment; CI test absent |
| T-23 | `test_notification_templates.py::test_send_blocked_without_registered_template` | Not implemented |

Phase 1 exit evidence is **not achieved**. Current synthetic records can
exercise only implemented application screens and state transitions; they do
not implement a Schedule H workflow, pharmacist credential checks, store
eligibility, batch allocation, or delivery handover. Do not simulate these
missing controls as successful or use synthetic approval to authorize
dispensing. No live payment or real customer data is needed for future tests.

## Later-phase test traceability

| Test IDs | Phase | Requirement | Current status |
|---|---:|---|---|
| T-16 | 2 | Consultation-mode and follow-up tele-list matrix | Not implemented; legal list `VERIFY` |
| T-17 | 2 | E-prescription containing prohibited schedule rejected | Not implemented |
| T-18 | 2 | Consult requires patient-purpose consent | Not implemented |
| T-24 | 3 | AI-labelled outputs; uploaded prompt injection cannot change rules | Partial foundations; no complete suite |
| T-25 | 3 | PHI redacted before model calls and absent from logs | Partial allowlists; not fully verified |
| T-26 | 3 | Refusal, emergency handoff, and red-team evaluation | Partial deterministic guard; no full red-team suite |
| T-27 | 3 | Verified test-set severe interactions always flagged | Not implemented; licensed source required |
| T-28 | 5 | WCAG 2.2 AA checks, including large-text mode | Responsive UI exists; audit not run |
| T-29 | 5 | Infrastructure check rejects non-India regions | Static policy checker and synthetic tests run in Cloud Build; provisioned resources/processing regions remain unverified |
| T-30 | 5 | Agreed load/performance budgets are met | Budgets and load suite not defined |

## Phase 1 gate

Phase 1 is not ready to start until this matrix and its test stubs are approved.
It is not ready to exit until all Phase 1 tests pass in CI, the seeded demo
flows work end-to-end, critical/high security findings are addressed, and
legal/pharmacy questions are documented as resolved or explicitly launch
blocking. Nothing in this matrix authorizes cloud deployment or real-data use.
