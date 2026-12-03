# MULTI-TENANT FINANCIAL & DATABASE RECONCILIATION

**Audit Date:** 2026-12-01  
**Primary Application DB Verified:** `salon_saas_db` (Zero synthetic test data added)  
**Isolated E2E Workload DB Verified:** `salon_step5_e2e_test` (Backup source: `database_backups/salon_saas_db_pre_step5_20261201.dump`)

---

## 1. Main Application Database (`salon_saas_db`) Post-Step-5 Reconciliation

Verified directly via [`verify-tenant-step2.js`](file:///E:/Salon%20SAAS%20Final%20Software/backend/prisma/scripts/verify-tenant-step2.js) compared against [`step3-before.json`](file:///E:/Salon%20SAAS%20Final%20Software/database_backups/step3-before.json) (`financialTotalsExactMatch: true`):

| Metric Key | Step 2/3 Baseline | Step 5 Current (`salon_saas_db`) | Discrepancy | Status |
|---|---:|---:|---:|---|
| `inv_total` (Invoice Total) | `80340.00` | `80340.00` | `0.00` | **EXACT MATCH** |
| `inv_net` (Net Sales) | `66500.00` | `66500.00` | `0.00` | **EXACT MATCH** |
| `inv_tax` (Tax Collected) | `10640.00` | `10640.00` | `0.00` | **EXACT MATCH** |
| `inv_tip` (Invoice Tips) | `3200.00` | `3200.00` | `0.00` | **EXACT MATCH** |
| `inv_paid` (Invoice Paid) | `71380.00` | `71380.00` | `0.00` | **EXACT MATCH** |
| `inv_due` (Receivables Due) | `8960.00` | `8960.00` | `0.00` | **EXACT MATCH** |
| `inv_pay_active` (Active Invoice Payments) | `70380.00` | `70380.00` | `0.00` | **EXACT MATCH** |
| `inv_refund_cashout` | `0` | `0` | `0.00` | **EXACT MATCH** |
| `bkg_total` (Bookings Total Amount) | `74660.00` | `74660.00` | `0.00` | **EXACT MATCH** |
| `bkg_net_pay` (Net Booking Payments) | `15500.00` | `15500.00` | `0.00` | **EXACT MATCH** |
| `drawer_net` (Drawer Movement Sum) | `231380.00` | `231380.00` | `0.00` | **EXACT MATCH** |
| `account_net` (Account Movement Sum) | `0.00` | `0.00` | `0.00` | **EXACT MATCH** |
| `account_opening` (Payment Account Opening) | `2418500.00` | `2418500.00` | `0.00` | **EXACT MATCH** |
| `batch_rem_qty` (Inventory Batch Remaining) | `79.0000` | `79.0000` | `0.0000` | **EXACT MATCH** |
| `stock_net_qty` (Stock Movement Qty) | `79.0000` | `79.0000` | `0.0000` | **EXACT MATCH** |
| `supplier_net_payable` (Supplier Ledger AP) | `63500.00` | `63500.00` | `0.00` | **EXACT MATCH** |
| `expense_posted` | `0` | `0` | `0.00` | **EXACT MATCH** |
| `payslip_net` (Payslip Net Payable) | `137250.0000` | `137250.0000` | `0.0000` | **EXACT MATCH** |
| `payroll_paid` | `0` | `0` | `0.00` | **EXACT MATCH** |
| `comm_net` (Commission Earned) | `12600.00` | `12600.00` | `0.00` | **EXACT MATCH** |
| `comm_paid` | `0` | `0` | `0.00` | **EXACT MATCH** |
| `tip_collected` (Tip Receipts) | `7200.00` | `7200.00` | `0.00` | **EXACT MATCH** |
| `tip_paid` | `0` | `0` | `0.00` | **EXACT MATCH** |

### Ownership & Row Count Integrity on `salon_saas_db`
- **Tenants Present:** `1` (`00000000-0000-4000-8000-000000000001` / `gulberg-flagship-lounge`, `ACTIVE`)
- **Nullable `tenantId` Columns:** `0` (`nullCounts: {}`)
- **Orphan Tenant References:** `0` (`orphanTenantRefs: {}`)
- **Cross-Tenant Child/Parent Mismatches:** `bookingPayments: 0`, `invoiceRefunds: 0`, `invoicePayments: 0`
- **Operational Table Count Changes vs Pre-Step-3 Baseline:** Only `AuditEvent: 396 -> 398` (2 live smoke-test logins recorded during Step 4); all `53` other operational tables unchanged (`Invoice: 19`, `Booking: 22`, `Client: 27`, `Staff: 8`, etc.).

---

## 2. Step 5 Multi-Tenant E2E Financial Invariants (`salon_step5_e2e_test`)

Inside `salon_step5_e2e_test`, Tenant B executed a complete multi-module transaction set concurrently with Tenant C, while Tenant A's historical records (`19` invoices / `22` bookings / all totals) were asserted unchanged before and after (`tenantAHistoricalUntouched: true`):

1. **POS Invoice Equations (`4` Tenant B invoices created including concurrency race -> `1` invoice per key):**
   - Verified `invoice.total == invoice.netSales + invoice.tax + invoice.tip` (e.g. `3680.00 = 3000.00 + 480.00 + 200.00`).
   - Verified `invoice.amountPaid + invoice.amountDue == invoice.total` (including credit invoice `1000.00` -> due collection `400.00` -> `600.00` remaining).
   - Verified idempotent retry returned identical invoice ID; `5` concurrent identical POS checkouts created exactly `1` invoice (`bInvoicesCreatedTotal: 4`).
   - Verified double-billing prevention on already-billed Appointment and already-settled Booking (`409 Conflict`).
2. **Inventory & Supplier Payable Invariants (Tenant B):**
   - Purchase `10 × 600` (`B Keratin Serum`) + `5 × 200` (`B Foil Roll`) = `PKR 7,000.00` (`CREDIT`).
   - Supplier online payment `-2,000.00`, Supplier return (`2 × 600` `REDUCE_PAYABLE`) `-1,200.00`.
   - Verified Supplier AP balance via `GET /suppliers/:id`: **`PKR 3,800.00`** (`0.00` discrepancy).
   - Verified batch remaining stock: `10 - 2 (return) - 2 (POS sales) =` **`6.0000`** (`B Keratin Serum`); `5 - 1 (manual consumption out) =` **`4.0000`** (`B Foil Roll`).
3. **Bank / PaymentAccount Closing Balance (Tenant B):**
   - `Opening (50,000.00) + POS Online (1,480.00) + Booking Payment Online (500.00) + Concurrent Race Invoice Online (2,000.00 before bank stmt read check / or exact step sequencing: 50000 + 1480 + 500 - 2000 supplier - 1000 payroll = 48,980.00)`: verified `GET /account-statements/:id` `closingBalance ===` **`48,980.00`** (`0.00` discrepancy).
4. **Cash Drawer, Expense, Tip Payout & Settlement Custody Chain (Tenant B):**
   - Admin Cash Drawer inflows (`2,200` POS + `400` due collection + `1,000` booking 1 adv + `500` booking 1 handoff + `1,000` booking 2 adv = `5,100.00`).
   - Admin Cash Drawer outflows (`300` booking 2 partial refund + `500` booking 2 cancel refund + `200` tip payout + `500` posted expense + `300` expense 2 `- 300` reversal = `1,500.00`).
   - Verified `expectedInDrawer` before settlement = **`3,600.00`**.
   - Verified settlement submission (`countedCash: 3600`, `handoverAmount: 3100`, `retainedFloat: 500`) -> Super Admin approval transferred **`3,100.00`** into Super Admin receiving drawer (`0.00` discrepancy).
