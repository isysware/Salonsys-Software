# Tenant Backfill Verification Report (Step 2)

**Date:** 2026-12-01  
**Database:** Local PostgreSQL `salon_saas_db` (`localhost:5432`)  
**Verification Scripts:**
- Backfill: [backfill-tenant-step2.js](file:///E:/Salon%20SAAS%20Final%20Software/backend/prisma/scripts/backfill-tenant-step2.js)
- Verifier: [verify-tenant-step2.js](file:///E:/Salon%20SAAS%20Final%20Software/backend/prisma/scripts/verify-tenant-step2.js)

---

## 1. Orphaned & Ambiguous Records Detected Prior to Backfill

Running relationship scans across all 54 tenant-owned/branch-owned tables detected the following pre-existing legacy records (all preserved untouched):

| Table / Condition | Count | Exact Reason & Resolution |
|---|---|---|
| `Booking` (`branchId = 'bcf918ab-cedf-4a4e-ac63-5334bb78ee08'`) | **10** | Historical bookings (`BKG-0003`, `0004`, `0006`, `0008`, `0010`, `0012`, `0014`, `0016`, `0018`, `0020`) from a previously deleted branch (legacy `deleteBranch` omitted `Booking*`). Resolved authoritatively via `Booking.createdById -> User.tenantId` (`bad1c56e...`, existing `ADMIN` in Tenant #1). |
| `BookingPayment` (`branchId = 'bcf918ab-cedf-4a4e-ac63-5334bb78ee08'`) | **9** | Advance receipts (`BPR-0003` etc.) attached to the 10 bookings above. Resolved authoritatively via `BookingPayment.bookingId -> Booking.tenantId` (verified `0` mismatches). |
| `User` (`branchId IS NULL`) | **14** | `SUPER_ADMIN` / branchless accounts in the single-business system. Assigned directly to Tenant #1. |
| `AuditEvent` (`branchId IS NULL` or deleted historical `branchId`) | **54** (`48` `NULL`, `6` deleted-branch UUIDs) | Resolved via `Branch.tenantId` where present, then `AuditEvent.userId -> User.tenantId`, then Tenant #1 fallback for system/deleted-branch history. |
| `Supplier` (`branchId = 'ALL'`) | **1** | Company-wide `'ALL'` supplier scoped directly into Tenant #1 (`branchId: 'ALL'` preserved). |
| `InventoryItem` / `Sequence` / `IdempotencyKey` | **8** / **27** / **89** | Global SKU master, `GLOBAL`/`ALL` sequence counters, and user-scoped idempotency keys mapped to Tenant #1 (`IdempotencyKey` mapped via `User.tenantId`). |

---

## 2. Pre- vs. Post-Migration Table Counts (All 54 Tenant-Owned Tables Checked)

| Table | Pre-Migration | Backfilled (Run 1) | Post-Migration Total | `tenantId IS NULL` | Rerun (Run 2) Updated |
|---|---:|---:|---:|---:|---:|
| `Branch` | 1 | 1 | 1 | 0 | 0 |
| `User` | 23 | 23 | 23 | 0 | 0 |
| `Staff` | 8 | 8 | 8 | 0 | 0 |
| `TaxRule` | 2 | 2 | 2 | 0 | 0 |
| `PaymentAccount` | 3 | 3 | 3 | 0 | 0 |
| `ExpenseCategory` | 5 | 5 | 5 | 0 | 0 |
| `ServiceCategory` | 12 | 12 | 12 | 0 | 0 |
| `Service` | 17 | 17 | 17 | 0 | 0 |
| `Package` | 7 | 7 | 7 | 0 | 0 |
| `Client` | 27 | 27 | 27 | 0 | 0 |
| `Appointment` | 12 | 12 | 12 | 0 | 0 |
| `Booking` | 22 | 22 | 22 | 0 | 0 |
| `BookingPayment` | 20 | 20 | 20 | 0 | 0 |
| `CashDrawer` | 3 | 3 | 3 | 0 | 0 |
| `DrawerMovement` | 47 | 47 | 47 | 0 | 0 |
| `AccountMovement` | 16 | 16 | 16 | 0 | 0 |
| `InventoryItem` | 8 | 8 | 8 | 0 | 0 |
| `InventoryBatch` | 9 | 9 | 9 | 0 | 0 |
| `StockMovement` | 9 | 9 | 9 | 0 | 0 |
| `Supplier` | 3 | 3 | 3 | 0 | 0 |
| `SupplierLedger` | 2 | 2 | 2 | 0 | 0 |
| `Invoice` | 19 | 19 | 19 | 0 | 0 |
| `InvoicePayment` | 19 | 19 | 19 | 0 | 0 |
| `CommissionEvent` | 18 | 18 | 18 | 0 | 0 |
| `AttendanceRecord` | 1 | 1 | 1 | 0 | 0 |
| `LeaveRecord` | 1 | 1 | 1 | 0 | 0 |
| `BranchHoliday` | 1 | 1 | 1 | 0 | 0 |
| `OvertimeRecord` | 1 | 1 | 1 | 0 | 0 |
| `PayrollRun` | 2 | 2 | 2 | 0 | 0 |
| `PayrollPayment` | 2 | 2 | 2 | 0 | 0 |
| `StaffAllowance` | 5 | 5 | 5 | 0 | 0 |
| `PayrollAdjustment` | 7 | 7 | 7 | 0 | 0 |
| `SalaryAdvance` | 4 | 4 | 4 | 0 | 0 |
| `CommissionRun` | 3 | 3 | 3 | 0 | 0 |
| `TipReceipt` | 18 | 18 | 18 | 0 | 0 |
| `TipAllocation` | 2 | 2 | 2 | 0 | 0 |
| `TipPayout` | 2 | 2 | 2 | 0 | 0 |
| `Sequence` | 27 | 27 | 27 | 0 | 0 |
| `AuditEvent` | 393 | 393 | 393 | 0 | 0 |
| `IdempotencyKey` | 89 | 89 | 89 | 0 | 0 |
| *Remaining 14 zero-row tables* (`PayrollPolicy`, `CashTransfer`, `Purchase`, `SupplierPayment`, `SupplierReturn`, `StockSettlement`, `InvoiceRefund`, `Expense`, `Settlement`, `CashVarianceAdjustment`, `CommissionPayment`, `Device`, `DeviceLog`, `SystemSetting`) | 0 | 0 | 0 | 0 | 0 |

- **Orphaned Tenant References (`tenantId` missing in `Tenant`):** `0` across all `54` tables.
- **Cross-Tenant Parent/Child Mismatches (`BookingPayment <-> Booking`, `InvoiceRefund <-> Invoice`, `InvoicePayment <-> Invoice`):** `0`, `0`, `0`.
- **Duplicate Tenant-Scoped Uniqueness Checks (`Branch_code`, `User_email`, `InventoryItem_sku`, `Supplier_code`, `Invoice_number`, `Booking_number`, `BookingPayment_receipt`, `Appointment_number`):** `0` duplicates.

---

## 3. Financial Reconciliation (Zero Paisa Tolerance)

| Metric | Pre-Migration (`salon_saas_db`) | Post-Migration (`salon_saas_db`) | Discrepancy |
|---|---:|---:|---:|
| `Invoice.total` Sum | `80340.00` | `80340.00` | **0.00** |
| `Invoice.netSales` Sum | `66500.00` | `66500.00` | **0.00** |
| `Invoice.tax` Sum | `10640.00` | `10640.00` | **0.00** |
| `Invoice.tip` Sum | `3200.00` | `3200.00` | **0.00** |
| `Invoice.amountPaid` Sum | `71380.00` | `71380.00` | **0.00** |
| `Invoice.amountDue` Sum | `8960.00` | `8960.00` | **0.00** |
| Active `InvoicePayment.amount` Sum | `70380.00` | `70380.00` | **0.00** |
| `InvoiceRefund.cashOut` Sum | `0` | `0` | **0.00** |
| `Booking.totalAmount` Sum | `74660.00` | `74660.00` | **0.00** |
| Net `BookingPayment.amount` Sum | `15500.00` | `15500.00` | **0.00** |
| Net `DrawerMovement` Balance | `231380.00` | `231380.00` | **0.00** |
| Net `AccountMovement` Balance | `0.00` | `0.00` | **0.00** |
| `PaymentAccount.openingBalance` Sum | `2418500.00` | `2418500.00` | **0.00** |
| `InventoryBatch.remainingQuantity` Sum | `79.0000` | `79.0000` | **0.0000** |
| Net `StockMovement.quantity` Sum | `79.0000` | `79.0000` | **0.0000** |
| Net `SupplierLedger` Payable (`credit - debit`) | `63500.00` | `63500.00` | **0.00** |
| Posted `Expense.amount` Sum | `0` | `0` | **0.00** |
| `Payslip.netPayable` Sum | `137250.0000` | `137250.0000` | **0.0000** |
| Completed `PayrollPayment.amount` Sum | `0` | `0` | **0.00** |
| Net `CommissionEvent.amount` Sum | `12600.00` | `12600.00` | **0.00** |
| Completed `CommissionPayment.amount` Sum | `0` | `0` | **0.00** |
| `TipReceipt.collectedAmount` Sum | `7200.00` | `7200.00` | **0.00** |
| Completed `TipPayout.amount` Sum | `0` | `0` | **0.00** |
