# Multi-Tenant Schema Design (Step 1 of 5)

**Date:** 2026-12-01  
**Workspace:** `E:\Salon SAAS Final Software`  
**Target Architecture:** Shared PostgreSQL Database + Strict `tenantId` Isolation  
**Target Hierarchy:** `SalonSys SaaS Platform -> Tenant -> Branches -> Operational & Financial Entities`  
**Phase Status:** **Step 1 Complete (Schema + Versioned Baseline & Expand Migrations Created — NOT Applied to Populated DB)**

---

## 1. Before vs. After Data Model

### Before (Single-Company, Multi-Branch)
- `Branch` was the top-level organizational model in `backend/prisma/schema.prisma`.
- **75 explicit domain models** + **2 implicit Prisma M2M tables** (`_TaxBranches`, `_PaymentBranches`) = **77 PostgreSQL domain tables** (`78` with `_prisma_migrations`).
- Cross-cutting entities (`InventoryItem`, `SystemSetting`, `Sequence`, `User` with `branchId: null`, `AuditEvent` with `branchId: null`, `Supplier` with `branchId: 'ALL'`, `IdempotencyKey`) assumed a single salon business.
- Human-readable document codes (`Branch.code`, `InventoryItem.sku`, `Supplier.supplierCode`, `Invoice.invoiceNumber`, `InvoicePayment.receiptNumber`, `InvoiceRefund.refundNumber`, `Booking.bookingNumber`, `BookingPayment.receiptNumber`, `Appointment.appointmentNumber`, `Expense.voucherNumber`, etc.) used **globally `@unique`** constraints.

### After Step 1 Expand Foundation (Multi-Tenant SaaS)
- Introduced root **`Tenant`** (`@map("Tenant")`) and **`TenantEntitlement`** (`@map("TenantEntitlement")`) models plus enums **`TenantStatus`** and **`SubscriptionStatus`**.
- **77 explicit Prisma models** (`79` PostgreSQL domain tables + `_prisma_migrations` = `80` tables once Step 2 applies the expand SQL).
- **54 existing operational/domain models** (all 10 Tenant-owned root/tenant-wide models + all 44 Branch-owned models within a Tenant) receive nullable `tenantId String?` with `@relation(fields: [tenantId], references: [id], onDelete: Restrict)` during the safe Expand phase.
- **21 supporting child/detail/token models** inherit tenant ownership through required parent foreign keys (zero redundant `tenantId` duplication).
- **2 implicit M2M join tables** (`_TaxBranches`, `_PaymentBranches`) connect entities (`TaxRule`/`PaymentAccount` <-> `Branch`) that are both tenant-owned.

---

## 2. New Core Tenant Models

### 2.1 `Tenant`
Represents an independent salon business provisioned by the external **SalonSys SaaS Platform Portal**:

| Field | Type / Constraint | Purpose |
|---|---|---|
| `id` | `String @id @default(uuid())` | Primary tenant identifier (`tenantId` across all tenant-owned tables) |
| `name` | `String` | Legal / commercial salon business name |
| `slug` | `String @unique` | Unique URL/subdomain identifier (`<slug>.salonsys.com`) |
| `status` | `TenantStatus @default(TRIAL)` | Lifecycle state: `TRIAL`, `ACTIVE`, `PAST_DUE`, `SUSPENDED`, `CANCELLED` |
| `customDomain` | `String? @unique` | Optional future custom domain mapping |
| `contactName`, `contactEmail`, `contactPhone` | `String?` | Primary salon business owner/contact metadata |
| `address`, `city`, `country` | `String?` / `String @default("Pakistan")` | Business headquarters details |
| `timezone`, `currency` | `String` defaults `"Asia/Karachi"`, `"PKR"` | Tenant-level regional defaults |
| `logoUrl`, `brandPrimaryColor` | `String?` | Tenant whitelabel branding reference (`Sidebar`, login, receipts) |
| `platformTenantId` | `String? @unique` | External **SalonSys SaaS Platform Portal** reference ID for S2S sync |
| `isActive`, `suspendedAt`, `suspensionReason` | `Boolean`, `DateTime?`, `String?` | Suspension state synced from SalonSys Platform |
| `createdAt`, `updatedAt` | `DateTime` | Standard audit timestamps |

### 2.2 `TenantEntitlement`
Local read-only **capability & quota snapshot** synced from SalonSys SaaS Platform Portal (strictly **not** a SaaS billing engine — SaaS invoicing/collections remain in SalonSys Platform):

| Field | Type / Constraint | Purpose |
|---|---|---|
| `id` | `String @id @default(uuid())` | Primary key |
| `tenantId` | `String @unique` (FK `Tenant.id`, `onDelete: Cascade`) | Strictly 1:1 with `Tenant` |
| `planCode`, `planName` | `String` / `String?` | Snapshot of commercial plan from SalonSys |
| `subscriptionStatus` | `SubscriptionStatus @default(TRIALING)` | `TRIALING`, `ACTIVE`, `GRACE_PERIOD`, `PAST_DUE`, `SUSPENDED`, `CANCELLED`, `EXPIRED` |
| `maxBranches`, `maxUsers`, `maxStaff` | `Int` (defaults `1`, `5`, `10`) | Quota ceilings enforced by Step 3–4 services |
| `enabledFeatures` | `Json @default("{}")` | Feature toggles snapshot (e.g. Bookings, Inventory, Payroll, Devices) |
| `trialEndsAt`, `subscriptionStartsAt`, `subscriptionEndsAt`, `graceEndsAt` | `DateTime?` | Validity windows for login/access middleware |
| `lastSyncedAt`, `syncVersion`, `platformSubscriptionId` | `DateTime?`, `Int`, `String?` | Idempotent out-of-order webhook protection with SalonSys |

---

## 3. Special Design Decisions (High-Risk Areas)

| Area | Step 1 (Expand) Implementation | Future Step 2–3 Transition |
|---|---|---|
| **Globally Unique Document Numbers** (`invoiceNumber`, `bookingNumber`, `appointmentNumber`, `voucherNumber`, `receiptNumber`, `purchaseNumber`, `paymentNumber`, `settlementNumber`, `Code`, etc.) | **Additive `@@unique([tenantId, ...])` indexes** added alongside legacy `@unique` constraints so existing runtime code remains 100% compatible before Step 2 backfill. | Step 2 Contract drops legacy global `@unique` indexes after `tenantId` is backfilled and `NOT NULL`, leaving `@@unique([tenantId, ...])` so different salons can use `INV-0001`, `BR-0001`, `SKU-0001` independently. |
| **`User.email` & Future Tenant Login** | Added `tenantId String?` + `@@unique([tenantId, email])` + `@@unique([tenantId, staffId])`, while keeping `email @unique` temporarily intact. | **Decision required before Step 3:** **(A - Recommended)** Keep `User.email` globally unique (simplest UX: one email uniquely resolves to its tenant without requiring subdomain/slug input, matching `platformTenantId` single-salon users), OR **(B)** drop global `User.email @unique` in Step 2 Contract if the same email address must log into multiple independent salons via `<slug>` or tenant switcher. |
| **Shared `InventoryItem` Master** | Added `tenantId String?`, `@@unique([tenantId, sku])`, `@@index([tenantId])` on `InventoryItem`. `branchAvailability` remains `String[]`. | Step 2 backfills all `InventoryItem` rows to default Tenant #1; Step 3 ensures `['ALL']` resolves strictly to branches of `actor.tenantId` and fixes `getItem(id)` scope. |
| **`Supplier` with `branchId = 'ALL'`** | Added `tenantId String?`, `@@unique([tenantId, supplierCode])`, `@@index([tenantId])`, `@@index([tenantId, branchId])`. | In Step 2 backfill, `Supplier` cannot join solely on `Branch.id` (`branchId = 'ALL'`); backfilled directly to Tenant #1. Step 3 restricts `'ALL'` suppliers to branches within the same `tenantId`. |
| **Shared `PaymentAccount` & `TaxRule` (M2M `branches`)** | Added `tenantId String?`, `@@index([tenantId])`, `@@index([tenantId, branchId])` on both `TaxRule` and `PaymentAccount`. | Step 3 service validation must verify that every `branchId` attached to `TaxRule.branches` or `PaymentAccount.branches` shares the same `tenantId`, and fix the `dashboard.service.js` `{ branches: { some: { id: scope.branchId } } }` filter bug. |
| **`Sequence` Table** | Added `tenantId String?`, `@@unique([tenantId, branchCode, prefix, year])`, `@@index([tenantId])`; kept existing `@@unique([branchCode, prefix, year])` temporarily so `src/lib/sequence.js` `ON CONFLICT` does not fail in Step 1. | Step 2 Contract drops `Sequence_branchCode_prefix_year_key` AFTER `src/lib/sequence.js` is updated in Step 3 (or coordinated with backfill) to include `"tenantId"` in `INSERT ... ON CONFLICT ("tenantId", "branchCode", prefix, year)`. |
| **`SystemSetting` KV Table** | Added `tenantId String?`, `@@unique([tenantId, key])`, `@@index([tenantId])`; kept `key @id` temporarily so existing code (`clearBusinessDate`, attendance policy lookup) continues working without breaking PKs. | **Step 2 Contract / Step 3:** Transition `SystemSetting` from `key @id` to a surrogate UUID `id @id @default(uuid())` + `@@unique([tenantId, key])` (and normalize `attendance_policy_<branchId>` / per-tenant `businessDate`) once `dates.js` and `settings.service.js` are refactored to filter by `tenantId`. |
| **`IdempotencyKey` Table** | Added `tenantId String?` + `@@index([tenantId, createdAt])` while preserving `key String @id` (`${userId}:${rawKey}`). | Step 3 populates `tenantId` on key creation and restricts `resetTestData` / cleanup by `tenantId`. |
| **Financial Ledgers & Historical Audit** | Added `tenantId String?` + composite `[tenantId, branchId, date/createdAt]` indexes + **`onDelete: Restrict`** FK to `Tenant` on all ledger models (`Invoice`, `InvoicePayment`, `InvoiceRefund`, `CommissionEvent`, `DrawerMovement`, `AccountMovement`, `StockMovement`, `SupplierLedger`, `BookingPayment`, `PayrollPayment`, `CommissionPayment`, `TipReceipt`, `TipAllocation`, `TipPayout`, `AuditEvent`). | Historical rows remain untouched in place; `onDelete: Restrict` prevents accidental cascading deletion of financial ledgers. |

---

## 4. Prisma Foreign Key & Index Summary

- **FK Delete Policy:**
  - `TenantEntitlement.tenant` -> `onDelete: Cascade` (1:1 metadata lifecycle bound to `Tenant`).
  - All 54 operational & financial models -> `onDelete: Restrict` on `tenant Tenant? @relation(fields: [tenantId], references: [id], onDelete: Restrict)` so PostgreSQL forbids deleting any `Tenant` while operational/financial history exists.
- **Composite Indexes Added:**
  - Every branch-owned model has `@@index([tenantId, branchId])`.
  - High-volume dated ledgers (`Invoice`, `InvoicePayment`, `Appointment`, `Booking`, `BookingPayment`, `DrawerMovement`, `AccountMovement`, `StockMovement`, `CommissionEvent`, `Expense`, `AttendanceRecord`, `Purchase`, `TipReceipt`) additionally receive `@@index([tenantId, branchId, <date/createdAt/status>])` and `InvoiceRefund` receives `@@index([tenantId, refundDate])`.

---

## 5. Unresolved Architecture Decisions Reserved for Steps 2–3

1. **`User.email` Global Uniqueness vs. Multi-Salon Email Login:** Decide whether a single email can belong to multiple salons (`@@unique([tenantId, email])` with tenant slug/subdomain selected pre-login) or whether `User.email` stays globally unique for frictionless email-first login.
2. **Client & Supplier Cross-Branch Sharing within One Tenant:** Schema supports both branch-scoped `Client` (`@@unique([tenantId, branchId, phoneNormalized])`) and tenant-wide `Supplier` (`branchId: 'ALL'`). Step 3 must confirm whether CRM `Client` profiles remain per-branch or become shareable across branches of the same `Tenant`.
3. **`SystemSetting` PK Transition Timing:** Moving `SystemSetting` PK from `key` to UUID `id` + `@@unique([tenantId, key])` requires updating `src/lib/dates.js` and `settings.service.js` (`where: { key }` -> `where: { tenantId_key }`); schedule that switch in Step 2 Contract / Step 3 together.
4. **Reset Test Data Endpoint (`POST /api/v1/system/reset-test-data`):** Decide whether to disable it in multi-tenant production or strictly scope it to non-production + explicit `tenantId`.
5. **PostgreSQL Row-Level Security (RLS) in Addition to Prisma Extension:** Decide in Step 3 whether to pair the Prisma `$extends` tenant filter with PostgreSQL `RLS` policies (`app.current_tenant_id`) inside interactive transactions.
