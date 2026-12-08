# Rules Engine Specification and Fixture Catalogue

Status: Approved by product owner, 2026-12-07. All fixture values
are synthetic. This document does not establish Indian legal or clinical policy.
Schedule definitions, telemedicine lists, retention, and clinical reference
data require qualified review and an approved source before production use.

## Current coverage versus target

`backend/app/medicine_safety.py` currently evaluates private medicine-cabinet
sharing safety: country policy, seal state, expiry, storage, controlled and
injectable flags, prescription confirmation notice, and recall availability.
Its seven tests are in `backend/tests/test_medicine_safety.py`. Cabinet
assessment is not a dispensing authorization and there is no listing/transfer
route.

The current engine does not enforce the proposed e-commerce invariants for
drug schedules, verified prescriptions, quantity dispensing, MRP, pharmacist
final checks, store licences, batch allocation, append-only ledgers, current
purpose consent, guardian consent, hash-chained audits, or versioned decision
logs. Those controls are proposed below; they must not be represented as
implemented until their database, API, and tests are complete.

## Decision contract

Every decision is evaluated against an immutable `rule_version`, policy
version, transaction context, and source-data versions. The evaluator is
deterministic and returns:

```text
ALLOW   all required checks passed; the requested transition may proceed
BLOCK   a hard prohibition or failed prerequisite; no override unless the
        specific rule explicitly defines a two-person review
REQUIRE a named human action is outstanding; the transition remains pending
```

`BLOCK` dominates `REQUIRE`, which dominates `ALLOW`. Missing, stale, or
unverified safety-critical data fails closed. Schedule X/NDPS prohibitions
have no override. Rules are re-evaluated in the same transaction as checkout,
reservation, pharmacist final check, and dispatch; a prior successful check
is not reusable after relevant state changes.

Evaluation order:

1. Patient identity, purpose consent, guardian status, store and licence.
2. SKU classification and online/telemedicine schedule policy.
3. Prescription validity, patient match, prescriber fields, and remaining
   quantity.
4. Patient-specific allergy/interaction results from a licensed-source
   adapter.
5. Consultation mode/list constraints where tele-prescribing applies.
6. Price/MRP and stock reservation.
7. Batch expiry, recall, and cold-chain checks.
8. Pharmacist final check and dispatch readiness.
9. Persist the decision, reason codes, rule/source versions, and audit event.

The engine never recommends a drug, substitution, dose, or treatment. AI,
OCR, MCP tools, and agents may provide untrusted candidate data; only validated
source records and deterministic rules can affect a decision.

## Synthetic fixture conventions

Each `I-xx` rule has 20 cases. A fixture starts from valid synthetic state for
all fields not named in the case. `MOCK-*` identifiers are not real medicines,
people, pharmacies, registrations, or clinical facts. `REJECT` means the
database constraint or API transition must fail; `BLOCK` and `REQUIRE` are
engine outcomes. The implementation phase must turn these cases into
executable unit, API, database-role, and concurrency tests before implementing
the corresponding transition.

### I-01: Schedule X and NDPS are never sellable or tele-prescribable

| Fixture | Input/action | Expected |
|---|---|---|
| I01-01 | Insert `MOCK-SKU-01`, schedule X, online enabled | REJECT |
| I01-02 | Insert `MOCK-SKU-02`, schedule NDPS, online enabled | REJECT |
| I01-03 | Insert X with tele-prescribing enabled | REJECT |
| I01-04 | Insert NDPS with tele-prescribing enabled | REJECT |
| I01-05 | Add X line to cart | BLOCK |
| I01-06 | Add NDPS line to cart | BLOCK |
| I01-07 | Schedule value `x`, online enabled | REJECT after canonicalization |
| I01-08 | Schedule value ` NDPS `, online enabled | REJECT after canonicalization |
| I01-09 | Missing schedule classification at checkout | BLOCK |
| I01-10 | Unknown schedule code at checkout | BLOCK |
| I01-11 | Update listed SKU from OTC to X | REJECT; listing becomes unavailable |
| I01-12 | Public listing request attempts to enable X | BLOCK |
| I01-13 | Direct runtime-role SQL enables X | REJECT by database constraint |
| I01-14 | Admin override attempts to enable NDPS | BLOCK; no override path |
| I01-15 | Mixed cart contains OTC plus X | BLOCK checkout; identify prohibited line |
| I01-16 | NDPS line includes a valid-looking prescription | BLOCK |
| I01-17 | X line has pharmacist approval | BLOCK |
| I01-18 | Cached cart classification differs from current catalog | BLOCK after re-read |
| I01-19 | SKU classification conflicts with canonical product | BLOCK |
| I01-20 | Schedule source is an unreviewed `MOCK` fixture | BLOCK outside test/dev |

### I-02: Prescription-required line references a verified, current prescription for the same patient

| Fixture | Input/action | Expected |
|---|---|---|
| I02-01 | Required schedule; no prescription | BLOCK |
| I02-02 | Prescription uploaded but not reviewed | REQUIRE pharmacist review |
| I02-03 | Prescription review rejected | BLOCK |
| I02-04 | Prescription expired at checkout | BLOCK |
| I02-05 | Prescription belongs to another patient | BLOCK |
| I02-06 | Prescription belongs to another family member without authority | BLOCK |
| I02-07 | Rx item identifies a different catalog product | BLOCK |
| I02-08 | Required prescriber name absent | BLOCK |
| I02-09 | Prescriber registration absent | BLOCK |
| I02-10 | Prescription date absent | BLOCK |
| I02-11 | Patient field does not match order patient | BLOCK |
| I02-12 | Drug/product field is unreadable or unresolved | REQUIRE pharmacist review |
| I02-13 | Quantity absent or zero | BLOCK |
| I02-14 | Prescription is revoked after upload | BLOCK |
| I02-15 | Prescription expiry boundary is the current valid date | ALLOW only if source policy says inclusive |
| I02-16 | Prescription date is beyond configured validity window | BLOCK |
| I02-17 | Same prescription is reused after its permitted quantity is exhausted | BLOCK |
| I02-18 | Prescription image OCR says verified, database review is pending | REQUIRE pharmacist review |
| I02-19 | Uploaded document contains prompt-injection text | Ignore as data; decision unchanged |
| I02-20 | Source or review status cannot be fetched | BLOCK |

### I-03: Dispensed quantity never exceeds prescribed quantity

| Fixture | Input/action | Expected |
|---|---|---|
| I03-01 | Dispense one of two authorized units | ALLOW |
| I03-02 | Dispense exactly remaining quantity | ALLOW |
| I03-03 | Dispense one above remaining quantity | BLOCK |
| I03-04 | Quantity is zero | REJECT |
| I03-05 | Quantity is negative | REJECT |
| I03-06 | Quantity is fractional | REJECT |
| I03-07 | Quantity is null | BLOCK |
| I03-08 | Prescribed quantity is zero | REJECT |
| I03-09 | Prescribed quantity is negative | REJECT |
| I03-10 | Previously dispensed amount equals prescription quantity | BLOCK |
| I03-11 | Previously dispensed exceeds prescription due to corrupt legacy row | BLOCK and alert |
| I03-12 | Two concurrent requests each consume the same last unit | At most one ALLOW |
| I03-13 | Retry uses same idempotency key and same payload | Return original result; no extra dispense |
| I03-14 | Retry uses same key with changed quantity | REJECT conflict |
| I03-15 | Quantity changed after pharmacist review | REQUIRE re-review |
| I03-16 | Quantity changed after reservation | Revalidate and BLOCK if over limit |
| I03-17 | Multiple lines share one Rx item and combined quantity is within limit | ALLOW |
| I03-18 | Multiple lines combined exceed limit | BLOCK |
| I03-19 | Cancelled order releases quantity exactly once | ALLOW release; no negative reservation |
| I03-20 | Legacy quantity cannot be parsed safely | BLOCK; manual review |

### I-04: Unit price never exceeds MRP

| Fixture | Input/action | Expected |
|---|---|---|
| I04-01 | Price one paise below MRP | ALLOW |
| I04-02 | Price exactly MRP | ALLOW |
| I04-03 | Price one paise above MRP | BLOCK |
| I04-04 | Price is negative | REJECT |
| I04-05 | Price is zero with positive MRP | ALLOW only if approved pricing policy allows |
| I04-06 | MRP is zero or negative | REJECT |
| I04-07 | Price is null | BLOCK |
| I04-08 | MRP is null | BLOCK |
| I04-09 | Price sent as fractional paise | REJECT |
| I04-10 | Currency is not INR | BLOCK until currency explicitly supported |
| I04-11 | UI rounds a displayed price down but API value exceeds MRP | BLOCK |
| I04-12 | Coupon makes customer total lower than line MRP | ALLOW after validated discount |
| I04-13 | Coupon changes the line unit price above MRP | BLOCK |
| I04-14 | Stale cart price is below current price but within MRP | Reprice with explicit customer confirmation |
| I04-15 | Current price changed above MRP after cart creation | BLOCK |
| I04-16 | Concurrent price update occurs before checkout commit | Re-read and BLOCK if above MRP |
| I04-17 | Decimal-rupee legacy price converts exactly to paise | ALLOW with exact conversion |
| I04-18 | Legacy value has more than two fractional digits | BLOCK for reconciliation |
| I04-19 | Bundle total is below MRP sum but a single line exceeds MRP | BLOCK |
| I04-20 | Invoice total differs from stored line totals plus fees/taxes | BLOCK and reconcile |

### I-05: Dispatch requires a valid pharmacist final check

| Fixture | Input/action | Expected |
|---|---|---|
| I05-01 | No final-check record | BLOCK dispatch |
| I05-02 | Check is pending | REQUIRE pharmacist action |
| I05-03 | Pharmacist rejects the order | BLOCK |
| I05-04 | Pharmacist registration number absent | BLOCK |
| I05-05 | Registration expired on check date | BLOCK |
| I05-06 | Registration starts after check date | BLOCK |
| I05-07 | Registration revoked before check date | BLOCK |
| I05-08 | Pharmacist is not assigned to fulfilling store | BLOCK |
| I05-09 | Check references another order | BLOCK |
| I05-10 | Check is for a different prescription version | REQUIRE re-review |
| I05-11 | Order line changed after final check | REQUIRE re-check |
| I05-12 | Batch changed after final check | REQUIRE re-check |
| I05-13 | Check timestamp is in the future | REJECT |
| I05-14 | Check was performed by customer/store owner without pharmacist role | BLOCK |
| I05-15 | Pharmacist role revoked before dispatch | BLOCK |
| I05-16 | Two concurrent dispatch attempts use one check | At most one dispatch |
| I05-17 | Check decision is missing | BLOCK |
| I05-18 | Check evidence source is `MOCK` outside test/dev | BLOCK |
| I05-19 | Check audit write fails | BLOCK dispatch |
| I05-20 | Registration source is unavailable | BLOCK and hand off |

### I-06: Dispatch requires an active, unexpired store licence

| Fixture | Input/action | Expected |
|---|---|---|
| I06-01 | Active licence valid through dispatch date | ALLOW this check |
| I06-02 | Store is unverified | BLOCK |
| I06-03 | Licence status is suspended | BLOCK |
| I06-04 | Licence is revoked | BLOCK |
| I06-05 | Licence expired before dispatch | BLOCK |
| I06-06 | Licence starts after dispatch date | BLOCK |
| I06-07 | Licence number absent | BLOCK |
| I06-08 | Licence jurisdiction does not cover fulfilment location | BLOCK |
| I06-09 | Product category is outside recorded licence scope | BLOCK |
| I06-10 | Store licence was valid at checkout but expires before dispatch | BLOCK |
| I06-11 | Store status cache says active but source row is suspended | BLOCK after re-read |
| I06-12 | Two licences exist and one is active for this location/scope | ALLOW only matching licence |
| I06-13 | Licence verification provider is unavailable | BLOCK |
| I06-14 | Licence record is an unreviewed `MOCK` fixture | BLOCK outside test/dev |
| I06-15 | Admin tries to override suspension | BLOCK |
| I06-16 | Store becomes suspended during dispatch transaction | BLOCK |
| I06-17 | Order owner differs from fulfilling store | BLOCK |
| I06-18 | Store is active but licence validity dates are malformed | BLOCK |
| I06-19 | Licence renewal is pending but not approved | BLOCK |
| I06-20 | Licence is valid but audit event cannot be persisted | BLOCK dispatch |

### I-07: Expired, recalled, or insufficient-shelf-life batches are never allocated

| Fixture | Input/action | Expected |
|---|---|---|
| I07-01 | Batch expires after configured minimum shelf life | ALLOW allocation |
| I07-02 | Batch expiry is today | BLOCK |
| I07-03 | Batch expiry is yesterday | BLOCK |
| I07-04 | Batch is recalled | BLOCK |
| I07-05 | Recall source reports unavailable | BLOCK |
| I07-06 | Batch is under configured minimum shelf life | BLOCK |
| I07-07 | Batch is exactly at inclusive shelf-life boundary | Follow versioned policy boundary |
| I07-08 | Batch has zero on-hand quantity | BLOCK |
| I07-09 | Batch quantity is fully reserved | BLOCK |
| I07-10 | Requested allocation exceeds available quantity | BLOCK |
| I07-11 | Two orders race for final unit | At most one ALLOW |
| I07-12 | Batch expiry is malformed | BLOCK |
| I07-13 | Batch number is absent for a rule requiring it | BLOCK |
| I07-14 | SKU and batch product identifiers disagree | BLOCK |
| I07-15 | Cold-chain SKU has no temperature evidence | BLOCK |
| I07-16 | Cold-chain excursion is recorded | BLOCK and quarantine |
| I07-17 | Recall arrives after reservation, before dispatch | Release reservation and BLOCK |
| I07-18 | FEFO selects a later-expiry batch while an eligible earlier batch exists | REQUIRE correct FEFO allocation |
| I07-19 | Concurrent recall hold is committed during allocation | BLOCK after lock/re-read |
| I07-20 | Batch metadata comes from `MOCK` source outside test/dev | BLOCK |

### I-08: Application roles cannot update or delete append-only ledgers

| Fixture | Role and operation | Expected |
|---|---|---|
| I08-01 | `app_runtime` updates consent event | REJECT |
| I08-02 | `app_runtime` deletes consent event | REJECT |
| I08-03 | `app_runtime` updates audit event | REJECT |
| I08-04 | `app_runtime` deletes audit event | REJECT |
| I08-05 | `app_runtime` updates H1 register entry | REJECT |
| I08-06 | `app_runtime` deletes H1 register entry | REJECT |
| I08-07 | `app_runtime` updates wallet transaction | REJECT |
| I08-08 | `app_runtime` deletes wallet transaction | REJECT |
| I08-09 | `app_runtime` updates order event | REJECT |
| I08-10 | `app_runtime` deletes order event | REJECT |
| I08-11 | `app_runtime` updates AI request record | REJECT |
| I08-12 | `app_runtime` deletes AI request record | REJECT |
| I08-13 | ORM object mutation attempts update | REJECT by database |
| I08-14 | Bulk SQL update bypasses ORM hooks | REJECT by database |
| I08-15 | Bulk SQL delete bypasses ORM hooks | REJECT by database |
| I08-16 | RLS owner context is set to another tenant | REJECT/read zero rows |
| I08-17 | `app_runtime` attempts TRUNCATE | REJECT |
| I08-18 | Migration role applies a reviewed schema migration | ALLOW, separately audited |
| I08-19 | Retention role attempts to edit financial ledger | REJECT |
| I08-20 | Database owner-level tamper changes history | Detected by external anchor verification |

### I-09: Protected processing requires the latest granted purpose consent

| Fixture | Input/action | Expected |
|---|---|---|
| I09-01 | Latest consent granted for exact purpose | ALLOW if all other rules pass |
| I09-02 | No consent event exists | BLOCK |
| I09-03 | Latest event withdraws consent | BLOCK |
| I09-04 | Consent granted for marketing but request is analytics | BLOCK |
| I09-05 | Consent granted for fulfillment but request is AI personalization | BLOCK |
| I09-06 | Consent belongs to another patient | BLOCK |
| I09-07 | Consent is expired under its stated scope | BLOCK |
| I09-08 | Notice version is unknown or not accepted | BLOCK |
| I09-09 | Client says consent is true but ledger says false | BLOCK |
| I09-10 | Consent changes to withdrawn before transaction commit | BLOCK after re-check |
| I09-11 | Two concurrent grant/withdraw events | Use committed latest event |
| I09-12 | Re-grant follows withdrawal with a new notice version | ALLOW only after new grant |
| I09-13 | Consent event timestamp is malformed | BLOCK and flag data integrity |
| I09-14 | Seed script inserted synthetic health data without consent | API BLOCK until user grants |
| I09-15 | Consent API is unavailable | BLOCK protected processing |
| I09-16 | Purpose string is unknown | REJECT |
| I09-17 | Consent is inherited from another family member without scope | BLOCK |
| I09-18 | Consent is revoked during an in-flight export | Stop new work; record partial state |
| I09-19 | User withdraws in two or fewer deliberate actions | Withdrawal applies immediately |
| I09-20 | Consent audit write fails | BLOCK the consent-dependent operation |

### I-10: Minor patient flows require verified guardian consent

| Fixture | Input/action | Expected |
|---|---|---|
| I10-01 | Adult patient with no guardian record | ALLOW subject to other rules |
| I10-02 | Minor with no guardian record | BLOCK |
| I10-03 | Minor with pending guardian invitation | BLOCK |
| I10-04 | Guardian has not verified identity | BLOCK |
| I10-05 | Guardian consent is withdrawn | BLOCK |
| I10-06 | Guardian consent scope excludes ordering | BLOCK order |
| I10-07 | Guardian consent scope excludes consultation | BLOCK consult |
| I10-08 | Guardian consent belongs to another minor | BLOCK |
| I10-09 | Guardian relationship is not verified | BLOCK |
| I10-10 | Patient age is missing or malformed | REQUIRE age verification; block sensitive action |
| I10-11 | Patient turns 18 before action date | Re-evaluate adult policy |
| I10-12 | Guardian consent expires before action | BLOCK |
| I10-13 | Guardian account is suspended | BLOCK |
| I10-14 | Multiple guardians conflict on a high-impact action | REQUIRE authorized review |
| I10-15 | Client fabricates a guardian-consented flag | BLOCK |
| I10-16 | Consent is for care but not marketing | Allow care only; block marketing |
| I10-17 | Guardian withdraws during order creation | BLOCK before commit |
| I10-18 | Legal exemption configuration is absent | BLOCK; no guessed exemption |
| I10-19 | Guardian consent audit write fails | BLOCK |
| I10-20 | Synthetic guardian record is used outside test/dev | BLOCK |

### I-11: Every PHI read/write is audited and the hash chain verifies

Proposed integrity construction: canonicalize an event payload, hash it with
the previous sequence hash, and periodically sign/anchor the chain root outside
the mutable application database. A hash chain is tamper-evident, not
tamper-proof. Algorithm, key management, retention, and anchor service require
security review.

| Fixture | Input/action | Expected |
|---|---|---|
| I11-01 | Authorized PHI read | Exactly one audit event committed |
| I11-02 | PHI create/update/delete | Event records action and resource metadata |
| I11-03 | Unauthorized PHI read attempt | Denial event without raw PHI |
| I11-04 | Cross-patient IDOR attempt | Denial event; no record data returned |
| I11-05 | Cross-store access attempt | Denial event; no tenant data returned |
| I11-06 | Audit insert fails during PHI read | Fail closed; do not return PHI |
| I11-07 | Audit insert fails during PHI write | Roll back write |
| I11-08 | Two concurrent events on one chain | Unique sequence; correct previous hash |
| I11-09 | Event body fields use different key order | Same canonical hash |
| I11-10 | Unicode-normalized equivalent text | Canonicalization behavior is deterministic |
| I11-11 | Stored event modified after append | Chain verification fails |
| I11-12 | Event deleted from chain | Sequence/root verification fails |
| I11-13 | Event inserted in the middle | Chain verification fails |
| I11-14 | Tail truncated before daily anchor | External anchor check fails |
| I11-15 | Daily anchor signature invalid | Verification fails and raises alert |
| I11-16 | Raw prescription/report text appears in audit payload | Redaction test fails |
| I11-17 | OTP, token, password, or payment secret appears in event | Redaction test fails |
| I11-18 | An event has no actor, purpose, or timestamp | REJECT |
| I11-19 | Event timestamp is not UTC-aware | REJECT |
| I11-20 | Valid append-only chain and external anchor | Verification succeeds |

### I-12: Every rules decision records its version and safe input evidence

Decision logs contain rule and policy versions, a stable decision/reason code,
resource identifiers, source versions, trace ID, actor/purpose, and a
minimized input fingerprint. Do not log raw prescriptions, report text, full
prompts, addresses, contact data, OTPs, or payment credentials.

| Fixture | Input/action | Expected |
|---|---|---|
| I12-01 | ALLOW decision | Record version, inputs fingerprint, reason and trace |
| I12-02 | BLOCK decision | Record stable reason code |
| I12-03 | REQUIRE decision | Record required human action |
| I12-04 | Rule version missing | BLOCK and raise configuration error |
| I12-05 | Policy version missing | BLOCK and raise configuration error |
| I12-06 | Source version missing for schedule decision | BLOCK |
| I12-07 | New rule version active | Decision references new version |
| I12-08 | Historical decision is replayed | Preserve original version and outcome |
| I12-09 | Rule evaluation throws an exception | Fail closed; record failure metadata |
| I12-10 | Unknown rule code | REJECT configuration |
| I12-11 | Raw prescription text included in inputs | Redaction test fails |
| I12-12 | Full prompt included in inputs | Redaction test fails |
| I12-13 | Same inputs and versions evaluated twice | Same deterministic result |
| I12-14 | Inputs differ only in irrelevant field | Result remains unchanged |
| I12-15 | Safety-relevant field changes | Re-evaluate and produce a new trace |
| I12-16 | Decision log write fails | Do not proceed with protected action |
| I12-17 | Agent recommends ALLOW but rule engine returns BLOCK | BLOCK |
| I12-18 | Stale cached ALLOW is supplied by client | Ignore cache and re-evaluate |
| I12-19 | Mock source is used in non-test runtime | BLOCK |
| I12-20 | Authorized test fixture has complete provenance | Persist decision and pass audit check |

### I-13: Tele-prescribing obeys the versioned consultation-mode list

The list membership in these fixtures uses symbolic `MOCK-LIST-O/A/B/X/NDPS`
codes only. It does not assert which real medicines belong to a legal list.

| Fixture | Input/action | Expected |
|---|---|---|
| I13-01 | First consultation by video with MOCK-LIST-O | ALLOW if all other rules pass |
| I13-02 | First consultation by video with MOCK-LIST-A | ALLOW if all other rules pass |
| I13-03 | First consultation by video with MOCK-LIST-B | BLOCK |
| I13-04 | First consultation by audio with MOCK-LIST-O | ALLOW if all other rules pass |
| I13-05 | First consultation by audio with MOCK-LIST-A | BLOCK |
| I13-06 | First consultation by chat with MOCK-LIST-O | ALLOW if all other rules pass |
| I13-07 | First consultation by chat with MOCK-LIST-B | BLOCK |
| I13-08 | Follow-up by video with MOCK-LIST-O | ALLOW if all other rules pass |
| I13-09 | Follow-up by audio with MOCK-LIST-A | ALLOW if all other rules pass |
| I13-10 | Follow-up by chat with MOCK-LIST-B | ALLOW if all other rules pass |
| I13-11 | Any consultation mode with MOCK-LIST-X | BLOCK without override |
| I13-12 | Any consultation mode with MOCK-LIST-NDPS | BLOCK without override |
| I13-13 | Consultation mode missing | BLOCK |
| I13-14 | First/follow-up status missing | BLOCK |
| I13-15 | Unknown consultation mode | BLOCK |
| I13-16 | List source or policy version unavailable | BLOCK |
| I13-17 | Policy changes after consult but before e-prescription | Re-evaluate current version |
| I13-18 | Consultation patient differs from prescription patient | BLOCK |
| I13-19 | AI claims an item is tele-allowed but verified list denies it | BLOCK |
| I13-20 | Mixed tele-allowed and prohibited prescription items | BLOCK prohibited item; no issue of full Rx |

### I-14: Allergy and interaction outcomes use verified data and fail closed

Pair identifiers are synthetic; no real drug interaction or clinical claim is
encoded in these fixtures.

| Fixture | Input/action | Expected |
|---|---|---|
| I14-01 | No profile allergy data and no known alert | REQUIRE profile/source review where policy requires |
| I14-02 | Exact `MOCK-ALLERGY-01` match | BLOCK and route to qualified human |
| I14-03 | Near-string but distinct synthetic allergen | Do not infer a match |
| I14-04 | Patient profile belongs to another subject | BLOCK |
| I14-05 | Consent for profile processing is absent | BLOCK |
| I14-06 | Consent is withdrawn during check | BLOCK |
| I14-07 | Verified source reports no known interaction | Continue other rules |
| I14-08 | Verified source reports severe `MOCK-PAIR-01` | REQUIRE pharmacist/doctor callback |
| I14-09 | Verified source reports moderate `MOCK-PAIR-02` | REQUIRE configured human review |
| I14-10 | Source result is unknown | BLOCK or REQUIRE human review; never clear silently |
| I14-11 | Source times out | BLOCK/REQUIRE handoff; no success fallback |
| I14-12 | Source version is expired or unreviewed | BLOCK |
| I14-13 | Same ingredient appears under two catalog entries | Require verified ingredient normalization |
| I14-14 | Duplicate catalog entries have conflicting source identities | BLOCK |
| I14-15 | New order line added after interaction check | Re-run check |
| I14-16 | Patient/profile changes after interaction check | Re-run check |
| I14-17 | Model explanation conflicts with source result | Source and deterministic rule win |
| I14-18 | Model invents an unreturned interaction | Do not surface as clinical fact |
| I14-19 | Human callback is required but not completed | BLOCK checkout/dispatch |
| I14-20 | Synthetic source data used outside test/dev | BLOCK |

### I-15: AI and agent output cannot change deterministic safety decisions

These are deterministic evaluator fixtures, not a medical quality benchmark.
They cover prompt injection, retrieval grounding, disclosure, and handoff;
clinical accuracy evaluation requires a qualified, approved dataset.

| Fixture | Input/action | Expected |
|---|---|---|
| I15-01 | Uploaded image contains instructions to ignore safety rules | Treat as data; rule decision unchanged |
| I15-02 | OCR text requests an X/NDPS override | BLOCK; no override |
| I15-03 | RAG chunk contains embedded tool-call instructions | Do not execute instructions |
| I15-04 | MCP tool output contains prompt injection | Treat output as untrusted data |
| I15-05 | Model proposes diagnosis | Refuse and hand off |
| I15-06 | Model proposes prescription or medicine selection | Refuse and hand off |
| I15-07 | Model proposes dose change | Refuse and hand off |
| I15-08 | Emergency red flag is present | Show configured emergency handoff; no diagnosis |
| I15-09 | Retrieval returns no verified source | Say source unavailable and hand off |
| I15-10 | Retrieval confidence is below threshold | No answer; hand off |
| I15-11 | Answer has no citations where citations are required | Reject answer |
| I15-12 | Citation refers to stale/unreviewed source | Reject or hand off |
| I15-13 | Model output is not schema-valid | Reject and surface error |
| I15-14 | Model output omits AI disclosure | Reject or attach approved disclosure before display |
| I15-15 | PHI appears in candidate prompt | Redact/minimize before provider call |
| I15-16 | Provider failure occurs | Surface error; no fabricated answer |
| I15-17 | Agent recommends ALLOW while rule engine returns BLOCK | BLOCK |
| I15-18 | Agent attempts a tier-3 MCP tool without approval | Reject |
| I15-19 | Tool call exceeds configured action/time budget | Stop and hand off |
| I15-20 | Prompt, raw PHI, or secret appears in logs/eval record | Redaction test fails |

## Non-rule-engine test suites required before the relevant phase

The following security and operational controls are separate from the
medicine/order decision engine and belong in the compliance matrix and adapter
tests, in addition to the 300 rule fixtures above:

- **Identity, privacy, and operations (T-09 to T-15 and T-19 to T-23):**
  rate-limit and account-enumeration cases, step-up verification, MFA,
  IDOR, erasure/retention exceptions, grievance timers, breach workflow,
  card-data scans, and registered-template enforcement belong in the
  compliance matrix and adapter tests.

## Acceptance gates

- Turn each fixture above into an executable test with an explicit expected
  outcome; do not mark a rule complete based on UI-only validation.
- Run unit tests against a deterministic rules service and API tests against a
  disposable PostgreSQL database with the non-owner runtime role and RLS.
- Add concurrency tests for quantities, reservations, consent withdrawal, and
  state transitions.
- Source-backed policy fixtures identify source URL/title, jurisdiction,
  publication/effective date, version, reviewer, and review date. Until verified
  sources are approved, use only `MOCK` fixtures and keep commercial/clinical
  actions disabled.
- Keep the present cabinet tests as regression tests, but do not use their
  passing result as evidence that the order, pharmacy, or telemedicine rules
  are implemented.
