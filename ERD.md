# ERD and Additive Migration Plan

Status: Approved by product owner, 2026-12-07. This describes the
target model and does not apply or generate database migrations.

## Existing model and compatibility boundary

The current PostgreSQL schema already contains:

- `stores` and store-owned `medicines`, `customers`, `sales`, and `purchases`.
- `online_orders`, which currently stores order lines and bills as JSONB and
  includes customer and delivery details.
- `prescription_scans` linked to an online order for the current review flow.
- `customer_consents`, customer audit metadata, privacy request logs, and RLS.
- Feature-gated family profiles, health readings, medicine cabinet items,
  reminders, medical reports, and AI/agent/RAG records.

`customers` is a store-owned transaction contact, not the signed-in patient
account. Identity Platform UIDs are used for application subjects; there is no
single normalized patient table today. `online_orders` is a sourcing/request
workflow, not a fully normalized, paid, dispatchable order. Existing IDs and
prices also do not yet meet the UUID/integer-paise target. Preserve these rows
and APIs until a migration, compatibility layer, reconciliation test, and
rollback plan are approved.

## Target conceptual ERD

```mermaid
erDiagram
  IDENTITY_SUBJECT ||--o| PATIENT_PROFILE : owns
  IDENTITY_SUBJECT ||--o{ CONSENT_EVENT : grants_or_withdraws
  IDENTITY_SUBJECT ||--o{ DATA_REQUEST : submits
  IDENTITY_SUBJECT ||--o{ AUDIT_EVENT : acts
  PATIENT_PROFILE ||--o{ FAMILY_MEMBER : manages
  PATIENT_PROFILE ||--o{ HEALTH_RECORD : owns
  PATIENT_PROFILE ||--o{ PRESCRIPTION : owns
  PATIENT_PROFILE ||--o{ ORDER : places
  PATIENT_PROFILE ||--o{ CONSULT : books

  STORE ||--o{ STORE_LICENSE : verifies
  STORE ||--o{ PHARMACIST : employs
  STORE ||--o{ STORE_SKU : lists
  STORE ||--o{ ORDER : fulfills
  STORE ||--o{ STORE_NEED : publishes
  CATALOG_PRODUCT }o--|| DRUG_SCHEDULE : classified_by
  CATALOG_PRODUCT ||--o{ PRODUCT_SALT : contains
  CATALOG_PRODUCT ||--o{ STORE_SKU : offered_as
  STORE_SKU ||--o{ SKU_BATCH : stocked_in
  SKU_BATCH }o--o{ RECALL_HOLD : blocked_by

  PRESCRIPTION ||--|{ RX_ITEM : contains
  RX_ITEM }o--o| CATALOG_PRODUCT : identifies
  PRESCRIPTION ||--o{ RX_REVIEW : reviewed_by
  PHARMACIST ||--o{ RX_REVIEW : performs
  ORDER ||--|{ ORDER_LINE : contains
  ORDER_LINE }o--|| STORE_SKU : selects
  ORDER_LINE }o--o| SKU_BATCH : allocated_from
  ORDER_LINE }o--o| RX_ITEM : authorized_by
  ORDER ||--o{ ORDER_EVENT : transitions
  ORDER ||--o{ PAYMENT : paid_by
  PAYMENT ||--o{ REFUND : refunded_by
  ORDER ||--o| DELIVERY : delivered_by
  ORDER ||--o{ H1_REGISTER_ENTRY : records
  PHARMACIST ||--o{ H1_REGISTER_ENTRY : verifies

  DOCTOR ||--o{ CONSULT : conducts
  CONSULT ||--o| EPRESCRIPTION : may_issue
  LAB_PARTNER ||--o{ LAB_BOOKING : fulfills
  LAB_TEST ||--o{ LAB_BOOKING : selected_for
  LAB_BOOKING ||--o| LAB_REPORT : produces
  DELIVERY_PARTNER ||--o{ DELIVERY : fulfills

  PATIENT_PROFILE ||--o{ WALLET_TRANSACTION : owns
  PATIENT_PROFILE ||--o| MEMBERSHIP : enrolls_in
  PATIENT_PROFILE ||--o{ NOTIFICATION_PREFERENCE : configures
  PATIENT_PROFILE ||--o{ SUPPORT_TICKET : opens
  IDENTITY_SUBJECT ||--o{ AI_REQUEST : initiates
  AI_REQUEST ||--o{ AI_EVALUATION : evaluated_by
```

Identity Platform remains the credential authority. `IDENTITY_SUBJECT` is an
application-owned profile keyed to its verified subject; it does not duplicate
passwords, OTPs, or provider credentials. `PATIENT_PROFILE` must be separated
from store-owned transaction contacts and linked only through authorized,
purpose-scoped references.

## Entity groups and important relationships

| Domain | Proposed entities | Core relationships and rules |
|---|---|---|
| Identity and privacy | `identity_subjects`, `patient_profiles`, `user_devices`, `consent_events`, `data_requests`, `guardian_consents`, `breach_incidents` | Subject owns profiles and requests. Consent events are append-only and purpose-specific; current consent state is derived from the latest event. A minor cannot order or consult without valid guardian consent. |
| Pharmacy governance | `store_licenses`, `pharmacists`, `pharmacist_registrations`, `store_serviceability` | A store may fulfill only while an applicable license is active and unexpired. Every final check references the pharmacist and registration valid at decision time. |
| Catalog and stock | `drug_schedules`, `catalog_products`, `manufacturers`, `salts`, `product_salts`, `store_skus`, `sku_batches`, `stock_movements`, `recall_holds`, `tele_drug_list` | Global products/schedule data are distinct from store listings and batches. Batch reservations are transactional and cannot exceed on-hand quantity. Recall and expiry checks happen during allocation, not only at listing time. |
| Prescription and orders | `prescriptions`, `rx_items`, `rx_reviews`, `carts`, `orders`, `order_lines`, `order_events`, `substitution_requests`, `h1_register_entries`, `invoices`, `returns` | An Rx item binds a patient, product, quantity, prescriber and validity. Dispensed quantity cannot exceed prescribed quantity. A prescription-required order line references a verified, current Rx item for the same patient. Dispatch requires an eligible store, pharmacist final check, and eligible batch. |
| Payment and delivery | `payments`, `refunds`, `wallets`, `wallet_transactions`, `membership_plans`, `memberships`, `coupons`, `delivery_partners`, `deliveries` | Payment records keep provider tokens/references only, never raw card data or secrets. Money is integer paise. Refunds and order transitions are idempotent and append events. Delivery handover OTPs are verified server-side and never stored in clear text. |
| Care and records | `doctors`, `doctor_registrations`, `consult_slots`, `consults`, `consult_messages`, `eprescriptions`, `lab_partners`, `lab_tests`, `lab_bookings`, `lab_reports`, `health_records`, `record_shares`, `abha_links`, `family_profiles` | Care records are subject-scoped and separately consented. Share links are narrow, revocable, time-limited, and audited. ABDM connections use the official sandbox adapter until approved. |
| Engagement and operations | `notification_preferences`, `notification_templates`, `notification_log`, `reminders`, `support_tickets`, `grievances`, `admin_actions`, `feature_flags`, `rule_versions` | Sending requires an approved template/provider adapter. Admin actions use least privilege and append-only audit. Rules and feature flags are versioned and changes are attributable. |
| AI and evidence | `rag_sources`, `rag_chunks`, `model_registry`, `ai_requests`, `agent_runs`, `agent_tool_audits`, `ai_evaluation_runs` | Store source provenance and model/rule versions. Avoid raw PHI in prompts and logs. AI outputs cite sources, are labelled, and cannot authorize a regulated action. |

## Database invariants to encode

The exact wording and schedules need qualified legal/pharmacy review before
being enabled. The proposed schema and transaction services must enforce:

1. A `drug_schedules` row for Schedule X or NDPS cannot be marked online
   sellable or tele-prescribable; no admin override exists.
2. Prescribed and dispensed quantities are positive, and dispensed quantity is
   never greater than the verified `rx_item` quantity.
3. An order-line unit price is not greater than its recorded MRP, both stored
   as integer paise.
4. Batch `on_hand` and `reserved` quantities are nonnegative, with
   `reserved <= on_hand`; expired or recalled batches cannot be reserved.
5. Dispatch requires an active store license, an eligible batch, and a
   pharmacist final-check record whose registration was valid at check time.
6. Consent is checked server-side for the current purpose and subject on every
   protected processing path; withdrawal immediately blocks new processing.
7. H1 register, order events, consent events, payment/refund ledger, and audit
   records are append-only for application roles.
8. Tenant and patient ownership is enforced by API predicates and PostgreSQL
   RLS. Every cross-domain link verifies the same store or patient scope.
9. All money uses integer paise in new commerce tables; all new event times
   are UTC-aware timestamps.
10. IDs for new domain entities use UUIDs. Existing integer IDs are not silently
    converted; new references to legacy records use an explicit compatibility
    mapping until a migration is approved.

Cross-row and time-dependent rules (license validity, current consent,
prescription expiry, batch allocation, pharmacist registration validity) need
transactional service checks and concurrency tests in addition to database
constraints. A CHECK constraint alone cannot safely enforce them.

## Additive migration sequence

Migrations are forward-only, reviewed, and applied by the separate migration
identity. Each step includes RLS policies, exact grants, indexes, constraints,
data backfill rules, and downgrade/rollback notes where safe. Do not write
production-like fixtures into a shared database.

1. **Privacy foundation:** purpose catalog and append-only consent events;
   transition existing `customer_consents` state without losing notice or
   timestamp history; define audit retention and ownership context before new
   PHI tables are added.
2. **Pharmacy governance and rules:** store-license status/validity,
   pharmacist registrations, schedule catalog, rule versions, and
   non-overridable X/NDPS constraints. Seed only visibly `MOCK` records.
3. **Catalog and batch stock:** canonical products, salt/manufacturer mapping,
   store SKU bridge, batch inventory, stock movements, and recall holds.
   Preserve existing `medicines` and storefront search while dual-reading
   during a tested migration.
4. **Prescription and normalized orders:** prescription/Rx items/reviews,
   cart/order/line/event tables, idempotency keys, pharmacist final checks, and
   H1 register. Backfill existing `online_orders` conservatively; keep legacy
   requests distinct from paid or fulfilled orders.
5. **Payment and delivery:** paise-denominated payment/refund entries and
   delivery state/OTP handover records. Use a deterministic sandbox adapter;
   do not store payment credentials.
6. **Care and partner domains:** consults, labs, records, ABHA links, family
   guardian consent, and time-limited record shares, each behind separate
   feature flags and consent gates.
7. **Engagement, support, and AI evaluation:** notification preferences and
   template delivery log, grievance/data-request lifecycle, model/source
   registry, agent evaluations, and append-only operational audit.

Before any migration is implemented, validate the actual Alembic head and
branch graph, compare ORM metadata with database schema, and run migrations
against a disposable local PostgreSQL database using the documented role
grants. Alembic graph execution and live PostgreSQL validation have not yet
been verified in this environment.
