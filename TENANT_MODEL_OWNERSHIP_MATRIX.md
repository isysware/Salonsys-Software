# Tenant Model Ownership Matrix (All 77 Domain Models)

**Date:** 2026-12-01  
**Schema File:** `backend/prisma/schema.prisma`  
**Total Models:** **77 explicit Prisma models** (`2` new tenant foundation models + `75` existing explicit models) + **2 implicit Prisma M2M tables** (`_TaxBranches`, `_PaymentBranches`) = **79 PostgreSQL domain tables**.

---

## 1. Classification Rules

Every model is classified into one of four categories:

1. **Category 1 — Tenant-Owned (Root / Tenant-Wide / Shared Cross-Branch):** Directly owned by `Tenant` (`tenantId`); `branchId` may be absent, nullable, `'ALL'`, or shared across branches of that tenant.
2. **Category 2 — Branch-Owned Within Tenant:** Belongs to a specific `Branch` inside a `Tenant`; stores `tenantId` (nullable during Step 1 Expand, backfilled and enforced `NOT NULL` in Step 2 Contract) alongside `branchId` with `@@index([tenantId, branchId])`.
3. **Category 3 — Global / Platform System Records:** Platform tenancy anchor tables (`Tenant`, `TenantEntitlement`) or optional global defaults (`SystemSetting` where `tenantId IS NULL` during transition).
4. **Category 4 — Supporting Child Records (Tenant-Safe Parent FK):** Child detail lines, auth tokens, history snapshots, and punches that have **no independent `branchId`**, are **strictly scoped by required FK to a single parent header** in Categories 1–2, and inherit tenancy without redundant `tenantId` columns.

> **Rollout Note (Step 1 Expand Phase):** All `tenantId` columns added to the **54** existing Category 1 & Category 2 tables are `String?` (nullable) with `ON DELETE RESTRICT` FK to `"Tenant"("id")`. `NOT NULL` enforcement and dropping legacy global `@unique` indexes occur **only after** Step 2 data backfill & verification.

---

## 2. New Tenant Platform Anchor Models (Category 3 / Platform Anchors — 2 Models)

| # | Model | Table | Purpose | Key Constraints |
|---|---|---|---|---|
| 1 | `Tenant` | `"Tenant"` | Independent salon business record under SalonSys | `slug @unique`, `customDomain? @unique`, `platformTenantId? @unique`, `@@index([status])`, `@@index([isActive])` |
| 2 | `TenantEntitlement` | `"TenantEntitlement"` | Cached subscription & quota snapshot from SalonSys | `tenantId @unique` (FK `Tenant.id` Cascade), `@@index([subscriptionStatus])`, `@@index([subscriptionEndsAt])` |

---

## 3. Existing Models Classification Matrix (75 Explicit Models + 2 Implicit M2M Tables)

### Category 1 — Tenant-Owned Root & Tenant-Wide Entities (10 Models)

| # | Model | `branchId` Column? | Step 1 `tenantId` | Unique Constraints (Expand Phase) | Composite Indexes Added | Notes / Special Handling |
|---|---|---|---|---|---|---|
| 1 | `Branch` | N/A (is Branch) | `String?` | `code @unique` (keep temp), `@@unique([tenantId, code])` | `@@index([tenantId])`, `@@index([tenantId, isActive])` | Direct root child of `Tenant` |
| 2 | `User` | `branchId String?` | `String?` | `email @unique` (keep temp), `staffId? @unique`, `@@unique([tenantId, email])`, `@@unique([tenantId, staffId])` | `@@index([tenantId])`, `@@index([tenantId, branchId])` | 14 existing users have `branchId: null` (`SUPER_ADMIN`); login strategy decided in Step 3 |
| 3 | `InventoryItem` | `branchAvailability String[]` | `String?` | `sku @unique` (keep temp), `@@unique([tenantId, sku])` | `@@index([tenantId])` | Converted from global master to tenant-owned (`['ALL']` scoped to tenant) |
| 4 | `Supplier` | `branchId String` (`'ALL'` or UUID) | `String?` | `supplierCode @unique` (keep temp), `@@unique([tenantId, supplierCode])` | `@@index([tenantId])`, `@@index([tenantId, branchId])` | Allows `branchId = 'ALL'` safely within one tenant |
| 5 | `TaxRule` | `branchId String` + M2M `branches` | `String?` | None | `@@index([tenantId])`, `@@index([tenantId, branchId])` | Can be shared across branches within same tenant only |
| 6 | `PaymentAccount` | `branchId String` + M2M `branches` | `String?` | None | `@@index([tenantId])`, `@@index([tenantId, branchId])` | Can be shared across branches within same tenant only |
| 7 | `Sequence` | `branchCode String` | `String?` | `[branchCode, prefix, year]` (keep temp), `[tenantId, branchCode, prefix, year]` | `@@index([tenantId])` | Scoped per tenant once Step 2/3 updates `nextSequence` `ON CONFLICT` |
| 8 | `SystemSetting` | None (`key @id`) | `String?` | `key @id` (keep temp), `@@unique([tenantId, key])` | `@@index([tenantId])` | Nullable `tenantId` supports platform defaults (`tenantId IS NULL`) or per-tenant override; PK transition reserved for Step 2/3 |
| 9 | `AuditEvent` | `branchId String?` | `String?` | None | `@@index([tenantId, branchId])`, `@@index([tenantId, createdAt])` | 48 existing rows have `branchId: null`; requires `tenantId` for tenant-wide audit isolation |
| 10 | `IdempotencyKey` | None (`key @id`) | `String?` | `key @id` | `@@index([tenantId, createdAt])` | Keys already prefix `userId:`; adding `tenantId` prevents global `deleteMany({})` leaks |

### Category 2 — Branch-Owned Within Tenant (44 Models)

| # | Model | Module | Step 1 `tenantId` | Added Tenant-Scoped Unique Constraints | Added Composite Indexes |
|---|---|---|---|---|---|
| 11 | `ExpenseCategory` | Settings | `String?` | `@@unique([tenantId, branchId, name])` | `@@index([tenantId, branchId])` |
| 12 | `PayrollPolicy` | Settings / HR | `String?` | `@@unique([tenantId, branchId])` | `@@index([tenantId, branchId])` |
| 13 | `Staff` | Staff / HR | `String?` | `@@unique([tenantId, branchId, employeeCode])` | `@@index([tenantId, branchId])` |
| 14 | `ServiceCategory` | Catalogue | `String?` | `@@unique([tenantId, branchId, name])` | `@@index([tenantId, branchId])` |
| 15 | `Service` | Catalogue | `String?` | `@@unique([tenantId, branchId, code])` | `@@index([tenantId, branchId])` |
| 16 | `Package` | Catalogue | `String?` | `@@unique([tenantId, branchId, code])` | `@@index([tenantId, branchId])` |
| 17 | `Client` | CRM | `String?` | `@@unique([tenantId, branchId, phoneNormalized])` | `@@index([tenantId, branchId])` |
| 18 | `Appointment` | Appointments | `String?` | `@@unique([tenantId, appointmentNumber])` | `@@index([tenantId, branchId])`, `@@index([tenantId, branchId, date])` |
| 19 | `Booking` | Bookings | `String?` | `@@unique([tenantId, bookingNumber])` | `@@index([tenantId, branchId])`, `@@index([tenantId, branchId, eventDate])` |
| 20 | `BookingPayment` | Bookings Ledger | `String?` | `@@unique([tenantId, receiptNumber])` | `@@index([tenantId, branchId])`, `@@index([tenantId, branchId, date])` |
| 21 | `CashDrawer` | Cash Custody | `String?` | — | `@@index([tenantId, branchId])` |
| 22 | `DrawerMovement` | Cash Ledger | `String?` | — | `@@index([tenantId, branchId])`, `@@index([tenantId, branchId, createdAt])` |
| 23 | `AccountMovement` | Bank Ledger | `String?` | — | `@@index([tenantId, branchId])`, `@@index([tenantId, branchId, createdAt])` |
| 24 | `CashTransfer` | Cash Custody | `String?` | `@@unique([tenantId, transferNumber])` | `@@index([tenantId, branchId])` |
| 25 | `InventoryBatch` | Inventory | `String?` | — | `@@index([tenantId, branchId])` |
| 26 | `StockMovement` | Inventory Ledger | `String?` | `@@unique([tenantId, movementNumber])` | `@@index([tenantId, branchId])`, `@@index([tenantId, branchId, createdAt])` |
| 27 | `SupplierLedger` | Suppliers Ledger | `String?` | — | `@@index([tenantId, branchId])` |
| 28 | `Purchase` | Inventory / AP | `String?` | `@@unique([tenantId, purchaseNumber])` | `@@index([tenantId, branchId])`, `@@index([tenantId, branchId, purchaseDate])` |
| 29 | `SupplierPayment` | Suppliers / AP | `String?` | `@@unique([tenantId, paymentNumber])` | `@@index([tenantId, branchId])` |
| 30 | `SupplierReturn` | Inventory / AP | `String?` | `@@unique([tenantId, returnNumber])` | `@@index([tenantId, branchId])` |
| 31 | `StockSettlement` | Inventory Counts | `String?` | `@@unique([tenantId, settlementNumber])` | `@@index([tenantId, branchId])` |
| 32 | `Invoice` | POS / Sales | `String?` | `@@unique([tenantId, invoiceNumber])` | `@@index([tenantId, branchId])`, `@@index([tenantId, branchId, date])`, `@@index([tenantId, branchId, status])` |
| 33 | `InvoicePayment` | POS Collections | `String?` | `@@unique([tenantId, receiptNumber])` | `@@index([tenantId, branchId])`, `@@index([tenantId, branchId, date])` |
| 34 | `CommissionEvent` | Commissions Ledger | `String?` | — | `@@index([tenantId, branchId])`, `@@index([tenantId, branchId, eventDate])` |
| 35 | `InvoiceRefund` | POS Refunds | `String?` *(via `Invoice.branchId`)* | `@@unique([tenantId, refundNumber])` | `@@index([tenantId])`, `@@index([tenantId, refundDate])` |
| 36 | `Expense` | Expenses | `String?` | `@@unique([tenantId, voucherNumber])` | `@@index([tenantId, branchId])`, `@@index([tenantId, branchId, expenseDate])` |
| 37 | `Settlement` | Cash Settlements | `String?` | `@@unique([tenantId, settlementNumber])` | `@@index([tenantId, branchId])` |
| 38 | `CashVarianceAdjustment` | Cash Settlements | `String?` | `@@unique([tenantId, adjustmentNumber])` | `@@index([tenantId, branchId])` |
| 39 | `AttendanceRecord` | Attendance | `String?` | — (has `[staffId, workDate]`) | `@@index([tenantId, branchId])`, `@@index([tenantId, branchId, workDate])` |
| 40 | `LeaveRecord` | Attendance / Leave | `String?` | `@@unique([tenantId, leaveNumber])` | `@@index([tenantId, branchId])` |
| 41 | `BranchHoliday` | Attendance | `String?` | `@@unique([tenantId, branchId, date])` | `@@index([tenantId, branchId])` |
| 42 | `OvertimeRecord` | Overtime | `String?` | `@@unique([tenantId, overtimeNumber])` | `@@index([tenantId, branchId])` |
| 43 | `PayrollRun` | Payroll | `String?` | — | `@@index([tenantId, branchId])` |
| 44 | `PayrollPayment` | Payroll Ledger | `String?` | `@@unique([tenantId, paymentNumber])`, `@@unique([tenantId, requestKey])` | `@@index([tenantId, branchId])` |
| 45 | `StaffAllowance` | Payroll | `String?` | — | `@@index([tenantId, branchId])` |
| 46 | `PayrollAdjustment` | Payroll | `String?` | — | `@@index([tenantId, branchId])` |
| 47 | `SalaryAdvance` | Payroll Custody | `String?` | `@@unique([tenantId, advanceNumber])` | `@@index([tenantId, branchId])` |
| 48 | `CommissionRun` | Commissions | `String?` | — | `@@index([tenantId, branchId])` |
| 49 | `CommissionPayment` | Commissions Ledger | `String?` | `@@unique([tenantId, paymentNumber])`, `@@unique([tenantId, requestKey])` | `@@index([tenantId, branchId])` |
| 50 | `TipReceipt` | Tips | `String?` | `@@unique([tenantId, receiptNumber])`, `@@unique([tenantId, paymentId])` | `@@index([tenantId, branchId])`, `@@index([tenantId, branchId, collectionDate])` |
| 51 | `TipAllocation` | Tips | `String?` | `@@unique([tenantId, allocationNumber])` | `@@index([tenantId, branchId])` |
| 52 | `TipPayout` | Tips Ledger | `String?` | `@@unique([tenantId, payoutNumber])` | `@@index([tenantId, branchId])` |
| 53 | `Device` | Hardware | `String?` | — | `@@index([tenantId, branchId])` |
| 54 | `DeviceLog` | Hardware Logs | `String?` | — | `@@index([tenantId, branchId])` |

### Category 4 — Supporting Child Records Inheriting Tenancy via Parent FK (21 Explicit Models + 2 Implicit M2M Tables)

*(No `tenantId` column added — all children require a parent record whose FK guarantees same-tenant ownership.)*

| # | Model | Required Parent Relation | Cascade / Delete Behavior | Rationale |
|---|---|---|---|---|
| 55 | `RefreshToken` | `user User` (`userId`) | `onDelete: Cascade` | Session token bound strictly to a tenant-owned `User` |
| 56 | `PasswordResetToken` | `user User` (`userId`) | `onDelete: Cascade` | Password reset token bound strictly to a tenant-owned `User` |
| 57 | `StaffCompensationHistory` | `staff Staff` (`staffId`) | Restrict (default) | Immutable snapshot child of tenant-owned `Staff` |
| 58 | `PackageComponent` | `package Package` + `service Service` | `onDelete: Cascade` (Package) | Both `Package` and `Service` are branch/tenant-owned |
| 59 | `AppointmentItem` | `appointment Appointment` (`appointmentId`) | `onDelete: Cascade` | Line item child of tenant-owned `Appointment` |
| 60 | `AppointmentPackageComponent` | `appointmentItem AppointmentItem` | `onDelete: Cascade` | Grandchild strictly owned by `AppointmentItem -> Appointment` |
| 61 | `AppointmentReschedule` | `appointment Appointment` (`appointmentId`) | `onDelete: Cascade` | History child strictly owned by `Appointment` |
| 62 | `PurchaseLine` | `purchase Purchase` (`purchaseId`) | `onDelete: Cascade` | Line child strictly owned by `Purchase` |
| 63 | `SupplierReturnLine` | `return SupplierReturn` (`returnId`) | `onDelete: Cascade` | Line child strictly owned by `SupplierReturn` |
| 64 | `StockSettlementLine` | `settlement StockSettlement` (`settlementId`) | `onDelete: Cascade` | Line child strictly owned by `StockSettlement` |
| 65 | `InvoiceLine` | `invoice Invoice` (`invoiceId`) | Restrict | Line child strictly owned by `Invoice` |
| 66 | `InvoiceLineComponent` | `line InvoiceLine` (`lineId`) | `onDelete: Cascade` | Sub-component child strictly owned by `InvoiceLine -> Invoice` |
| 67 | `InvoiceLineBatch` | `line InvoiceLine` (`lineId`) | `onDelete: Cascade` | Cost-layer allocation strictly owned by `InvoiceLine -> Invoice` |
| 68 | `RefundLine` | `refund InvoiceRefund` (`refundId`) | `onDelete: Cascade` | Line child strictly owned by `InvoiceRefund` |
| 69 | `AttendancePunch` | `record AttendanceRecord` (`recordId`) | `onDelete: Cascade` | Punch child strictly owned by `AttendanceRecord` |
| 70 | `AttendanceCorrection` | `record AttendanceRecord` (`recordId`) | `onDelete: Cascade` | Audit correction child strictly owned by `AttendanceRecord` |
| 71 | `Payslip` | `run PayrollRun` (`runId`) | `onDelete: Cascade` | Immutable payslip child of `PayrollRun` (`@@unique([runId, staffId])`) |
| 72 | `AdvanceRecovery` | `advance SalaryAdvance` (`advanceId`) | Restrict | Recovery child strictly owned by `SalaryAdvance` |
| 73 | `CommissionStatement` | `run CommissionRun` (`runId`) | `onDelete: Cascade` | Statement child of `CommissionRun` (`@@unique([runId, staffId])`) |
| 74 | `BookingItem` | `booking Booking` (`bookingId`) | Restrict | Line item child strictly owned by `Booking` |
| 75 | `BookingHistory` | `booking Booking` (`bookingId`) | Restrict | Immutable audit trail child strictly owned by `Booking` |
| *Implicit* | `_TaxBranches` | `TaxRule` <-> `Branch` | Prisma M2M | App/DB validation in Step 3 must guarantee matching `tenantId` on both sides |
| *Implicit* | `_PaymentBranches` | `PaymentAccount` <-> `Branch` | Prisma M2M | App/DB validation in Step 3 must guarantee matching `tenantId` on both sides |

---

## 4. Ownership Coverage Verification

- **Explicit Models in Updated `schema.prisma`:** `2` new foundation models + `10` Category 1 + `44` Category 2 + `21` Category 4 = **`77` explicit models** (`100%` accounted for).
- **Direct `tenantId` Coverage on Existing Operational/Master Tables:** **`54 / 54`** Category 1 & Category 2 tables (`100%` of root, cross-branch, branch-scoped, settings, sequences, and financial ledger models).
- **Zero Orphaned Child Models:** Every one of the **`21`** Category 4 child models has an enforced non-nullable Prisma `@relation` FK to a Category 1 or Category 2 parent table with `tenantId`.
