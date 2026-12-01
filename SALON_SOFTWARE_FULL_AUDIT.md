# Salon Management Software — Complete Existing System Audit

**Audit Date:** 2026-12-01  
**Workspace:** `E:\Salon SAAS Final Software`  
**Mode:** Audit-Only (No application, schema, or data modifications performed)

---

## 1. Executive Summary & Actual Technology Stack

### 1.1 Verified Technology Stack
| Layer | Technology / Library | Evidence |
|---|---|---|
| **Runtime** | Node.js `v24.19.0`, ESM (`"type": "module"`) | `package.json`, `backend/package.json` |
| **Backend Framework** | Express `^5.2.1` | `backend/package.json`, `backend/src/app.js` |
| **ORM & Database** | Prisma `^5.22.0` (`@prisma/client`) + PostgreSQL (`salon_saas_db` local; `pg_dump` from PostgreSQL 10.23 in `dump (1).sql`) | `backend/prisma/schema.prisma`, `backend/.env` |
| **Validation & Math** | `zod ^4.6.5`, `decimal.js ^10.6.0` | `backend/package.json`, `backend/src/lib/money.js` |
| **Auth & Security** | `jsonwebtoken ^9.0.3`, `bcrypt ^6.0.0`, `cookie-parser ^1.4.7`, `helmet ^8.3.0`, `cors ^2.8.6`, `morgan ^1.12.1` | `backend/src/app.js`, `backend/src/modules/auth/auth.service.js` |
| **Frontend Framework** | React `^19.0.1`, TypeScript `^7.0.2`, Vite `^8.3.0` | `frontend/package.json` |
| **Styling & UI** | Tailwind CSS `^4.3.3` (`@tailwindcss/vite`), Radix UI primitives, `lucide-react`, `motion`, `@fontsource/inter` | `frontend/package.json`, `frontend/src/index.css` |
| **Client Exports** | `jspdf ^4.2.1`, `html2canvas-pro ^2.5.2`, `xlsx ^0.18.5` | `frontend/package.json` |
| **Testing & Packaging** | `vitest ^5.0.3` / `supertest ^7.3.0` declared in `backend/package.json`, PowerShell build packager (`scripts/package-build.ps1`) | `backend/package.json`, `scripts/package-build.ps1` |

### 1.2 Architecture Overview
- **Monorepo Layout:** Root `package.json` coordinates `backend/` (Express REST API on port `5000`, base `/api/v1`) and `frontend/` (Vite React SPA on port `3002`, proxying `/api/*` to `http://localhost:5000`).
- **Routing & State (Frontend):** Custom `RouterContext` + `AuthContext` + `ToastContext`, custom SWR in-memory `GET` cache (`apiClient.ts`) with automatic 401 refresh-cookie retry.
- **Data Architecture (Backend):** Layered modular Express architecture (`routes -> controller -> schema -> service -> mapper -> Prisma`). Financial and inventory balances are **derived** from append-only ledger/movement tables (`DrawerMovement`, `AccountMovement`, `StockMovement`, `SupplierLedger`, `CommissionEvent`) rather than mutable balance columns (with `InventoryBatch.remainingQuantity` maintained as a row-locked cache inside the same transaction).
- **Documentation Gap:** No `AGENTS.md`, `README.md`, `PRD.md`, or `TRD.md` exists in the repository; business rules are documented directly in source comments (referencing an external spec `§2–§12`).

---

## 2. Complete Module Inventory & Workflow Verification

*(See `EXISTING_MODULES_AND_DEPENDENCIES.md` for the full file/table matrix per module.)*

### 2.1 Implemented & Functional Modules
1. **Authentication & Session Management (`auth`):**
   - Email/ID + password (`bcrypt` 12 rounds) with portal validation (`SUPER_ADMIN`, `ADMIN`, `ACCOUNTANT`, `STAFF`).
   - Short-lived JWT access token (`sessionStorage` on frontend) + `httpOnly` `refreshToken` cookie with SHA-256 hash stored in `RefreshToken` table and rotated on `/auth/refresh`.
   - Every authenticated request re-verifies user active status, branch active status, and staff portal eligibility (`sessionBlockReason`).
2. **Executive & Role Dashboards (`dashboard`):**
   - Separate views for `SUPER_ADMIN` (consolidated + per-branch comparison), `ADMIN` (single branch), `ACCOUNTANT` (personal cash custody), and `STAFF` (personal performance).
   - 10-second in-memory `DASHBOARD_CACHE` per role/branch/actor.
   - **Critical Runtime Bug:** `staffDashboard` (`backend/src/modules/dashboard/dashboard.service.js:521-548`) destructures 8 variables from a 7-element `Promise.all`, leaving `upcomingAppointments` as `undefined` and throwing a `TypeError` crash on `GET /api/v1/dashboard/staff`.
3. **Branch Management & Settings (`branches`, `settings`):**
   - Branch CRUD, sequence-generated branch codes (`BR-xxxx`), admin assignment/unassignment, dependency blocker checks prior to deactivation, and hard deletion (`deleteBranch`).
   - Tax rules (`TaxRule`), online payment accounts (`PaymentAccount`), expense categories (`ExpenseCategory`), payroll policy (`PayrollPolicy`), attendance policy (`SystemSetting`), and business-date override (`SystemSetting: businessDate`).
   - **Critical Authorization Bug:** `settings.routes.js:18, 29` places `router.use(authorize('SUPER_ADMIN'))` above `ADMIN`-enabled routes for `taxRuleRoutes` and `paymentAccountRoutes`, blocking branch `ADMIN` access despite route-level `authorize(...ADMINS)` declarations.
4. **Staff, Attendance, Leaves, Overtime & Payroll (`staff`, `attendance`, `payroll`):**
   - Staff directory with compensation contracts (`MONTHLY_SALARY`, `DAILY_SALARY`, `MONTHLY_PLUS_COMMISSION`, `DAILY_PLUS_COMMISSION`, `COMMISSION_ONLY`), compensation history snapshots (`StaffCompensationHistory`), and shift/penalty rules.
   - Attendance punches (`MANUAL`, `IMPORT`, `BIOMETRIC`), CSV bulk import, day finalization, audit-logged corrections (`AttendanceCorrection`), leaves (`LeaveRecord`), holidays (`BranchHoliday`), and manual overtime approvals (`OvertimeRecord`).
   - Payroll engine (`payrollCalculations.js`) supporting monthly calendar-day proration, strict worked-days for daily staff, recurring allowances (`StaffAllowance`), one-off adjustments (`PayrollAdjustment`), salary advances & monthly recovery (`SalaryAdvance`, `AdvanceRecovery`), finalized immutable payslips (`Payslip`), and cash/bank payouts with dated reversals (`PayrollPayment`).
5. **Service Catalogue & Packages (`catalogue`):**
   - Branch-scoped `ServiceCategory`, `Service`, and `Package` with weighted `PackageComponent` splits (`allocationPercentage` summing to 100%) and bulk import endpoints.
6. **Clients & CRM (`clients`):**
   - Branch-scoped `Client` directory with normalized phone deduplication (`[branchId, phoneNormalized]`), derived visit counts, total spend, and outstanding dues.
   - **Broken Runtime Dependency:** `httpSalonService.getClientDetails` (`frontend/src/services/http/httpSalonService.ts:206`) executes `api.get('/bookings', ...)` inside `Promise.all`, which hits a 404 because `/bookings` is not mounted on the backend router.
7. **Appointments & Scheduling (`appointments`):**
   - Multi-service/package appointments with staff overlap checks, confirmation messages, rescheduling history (`AppointmentReschedule`), appointment queue handoff to POS, and double-billing guard (`billingStatus === 'BILLED'`).
8. **POS, Billing, Refunds & Voids (`pos`):**
   - Atomic transaction checkout (`paymentPosting` with Postgres advisory lock + `Idempotency-Key`), canonical DB price/tax/commission snapshot lookup, split cash/online payments, customer dues collection (`DUES_COLLECTION`), payment reversals, and partial/full refunds or voids (`InvoiceRefund`, `RefundLine`) with dated stock/commission/cash reversals.
   - Thermal 80mm receipt HTML + jsPDF printing (`receiptPdf.ts`).
9. **Inventory, Suppliers & Purchases (`inventory`):**
   - Global `InventoryItem` master (`RETAIL_PRODUCT`, `SALON_CONSUMABLE`, `BOTH`) with `branchAvailability`, branch-scoped cost layers (`InventoryBatch`), FIFO/FEFO batch picking, purchases (`Purchase`), supplier khata ledger (`SupplierLedger`), supplier payments & reversals (`SupplierPayment`), supplier returns (`SupplierReturn`), manual stock-outs/consumptions, and physical stock counts (`StockSettlement`).
   - **Incomplete Feature:** `BRANCH_TRANSFER_IN` / `BRANCH_TRANSFER_OUT` exist in Prisma `StockMovementType`, but **no inter-branch stock transfer endpoint or UI exists**.
10. **Cash Custody, Drawers, Transfers & Settlements (`cash`, `settlements`):**
    - User cash drawers (`DRAWER`) and branch safe (`VAULT`) in `CashDrawer`; derived balances via `DrawerMovement`; vault-to-drawer float transfers (`CashTransfer`); end-of-shift counted cash submission, self-approval block, variance recording (`CashVarianceAdjustment`), and handover to vault/admin (`Settlement`).
11. **Expenses (`expenses`), Commissions (`commission`), Tips (`tips`), Reports (`reports`), Ledger (`ledger`), Audit (`audit`):**
    - Draft/posted/reversed expenses (`Expense`) tied to drawers or bank accounts.
    - Collection-based dated `CommissionEvent` (`EARN`/`REVERSAL`), commission runs & payouts (`CommissionRun`, `CommissionStatement`, `CommissionPayment`).
    - Tip receipts (`TipReceipt`), direct/pooled allocations (`TipAllocation`), and payouts/reversals (`TipPayout`).
    - 15+ operational and financial reports, unified cash+bank `GeneralLedger`, and immutable `AuditEvent` viewer.
12. **Hardware & Device Integration (`devices`):**
    - Branch-scoped `Device` and `DeviceLog` CRUD with real TCP socket ping (`net.Socket`) for LAN/WiFi devices; however, **USB/Serial connection tests and `syncDevice` punch/printer syncs are simulated placeholders** (`device.service.js:378-390, 431-504` — e.g. `punchesProcessed: 0` hardcoded).
13. **Orphaned / Incomplete Modules:**
    - **Bridal & Groom Bookings (`bookings`):** Complete Prisma models (`Booking`, `BookingItem`, `BookingPayment`, `BookingHistory`), backend service (`backend/src/modules/bookings/`), and frontend UI (`BookingsPage.tsx`) exist, **but `bookings.routes.js` is NOT mounted in `backend/src/routes.js`**, `AppRouter.tsx` redirects `/bookings` to `<AppointmentsPage />`, and `httpSalonService.ts` stubs all booking methods to empty defaults (except the broken `/bookings` call in `getClientDetails`).
    - **Notifications:** Implemented as `GET /api/v1/dashboard/notifications` polling `pendingActions` (upcoming appointments, pending settlements, unpaid invoices); no push, SMS, WhatsApp API, or email delivery exists (`forgotPassword` explicitly returns unavailable).

---

## 3. Database & Schema Analysis

- **Total Tables:** 77 domain models + `_prisma_migrations` = 78 tables verified in `salon_saas_db`.
- **Migrations State:** `backend/prisma/migrations/` contains only `migration_lock.toml` (no migration history folders; schema synced via `prisma db push`).
- **Root Business Entity Assumption:** `Branch` is the top-level operational entity. There is **no `Company`, `Organization`, or `Tenant` table**.
- **Global / Unscoped Tables:**
  - `SystemSetting` (`key` PK — `businessDate` and `attendance_policy_<branchId>`)
  - `InventoryItem` (`sku` globally `@unique`, `branchAvailability: String[]` defaulting to `['ALL']`)
  - `Sequence` (`@@unique([branchCode, prefix, year])`, with global empty `branchCode: ''` used for `BR`, `SKU`, `BAT`, `SVR`, `RCP`, `SUP`, `SRET`, `INV`, etc.)
  - `IdempotencyKey` (`key` PK = `${userId}:${rawKey}`)
  - `User` (`email` globally `@unique`, `SUPER_ADMIN` has `branchId = null`)
- **Cascading & Deletion Risks:**
  - `branches.service.js` `deleteBranch` performs manual ordered deletion with `.catch(() => {})` on almost every statement, silently ignoring FK failures, and **omits `Booking`, `BookingItem`, `BookingPayment`, `BookingHistory`, `Device`, `DeviceLog`, `BranchHoliday`, and `PayrollPolicy`**.
  - `settings.service.js` `resetTestData` deletes transactional tables across a branch—or **across the entire database** if `SUPER_ADMIN` omits `branchId`—and also omits `Booking*` tables.

---

## 4. Roles & Permissions Verification

| Role | Intended Access | Discrepancies Found |
|---|---|---|
| `SUPER_ADMIN` | Full access across all branches, branch CRUD, user/admin management, payment accounts, tax rules | Treated as global system owner (`branchId: null`), incompatible with tenant isolation unless separated from Platform Admin |
| `ADMIN` | Single assigned branch operations, staff, HR, payroll, refunds, settings | Blocked from `GET/POST/PUT/DELETE` on `/tax-rules` and `/payment-accounts` due to `settings.routes.js:18,29` middleware, even though UI/route definitions expect `ADMIN` |
| `ACCOUNTANT` | Single branch POS, dues, cash drawer, settlements, expenses, suppliers, non-HR reports | Frontend sidebar hides `General Ledger` (`/accounts/ledger`) for `ACCOUNTANT`, while backend `ledger.routes.js:14` permits `ACCOUNTANT` |
| `STAFF` | Personal performance, attendance, tips, payslips, commission statements, appointments | `GET /api/v1/dashboard/staff` crashes with 500 due to `Promise.all` destructuring bug (`dashboard.service.js:521-548`) |

---

## 5. Financial & Calculation Verification

| Boundary / Rule | Status | Findings & Code References |
|---|---|---|
| **Tax is a liability, not sales revenue or operating profit** | **Mostly Verified (1 Bug)** | `pos.service.js` stores `netSales` (excl. tax & tip) separately from `tax`; `tax.report.js`, `salesCollections.report.js`, `incomeExpenseReport`, and `operatingProfitReport` exclude tax from revenue. **Discrepancy:** `dashboard.service.js:231` (`computeRevenueTrend`) computes `collectedRevenue = actualCollections.minus(tipsCollected).minus(netRevRefund)` **without subtracting collected tax**, inflating chart revenue by tax collected. |
| **Tips are staff liabilities, not company revenue** | **Verified** | `Invoice.tip` is excluded from `netSales` and `amountDue` bill settlement; tracked via `TipReceipt` -> `TipAllocation` -> `TipPayout`. |
| **Staff commissions exclude tax, tips, and valid reversals** | **Verified** | `collectionAllocation.js` allocates bill payments (excl. tips) across lines into `collectedNet` (excl. tax) and `collectedTax`, earning `CommissionEvent` (`EARN`) only on `SERVICE`/`CUSTOM_SERVICE`/`PACKAGE` net amounts. `pos.refund.js` writes dated `REVERSAL` events on refunds/voids. |
| **Inventory quantities come from controlled stock movements** | **Verified** | `stock.js` enforces all changes through `StockMovement` with `FOR UPDATE` row locks on `InventoryBatch`, FEFO/FIFO layer picking, and `cogsAmount` / `unitCostSnapshot` persisted on `InvoiceLine`. |
| **Cash settlements represent custody transfers, not revenue** | **Verified** | `settlements.service.js` moves balances between user `DRAWER` and branch `VAULT` via `DrawerMovement` (`SETTLEMENT_OUT`/`SETTLEMENT_IN`); reports explicitly treat settlements as non-operating custody transfers. |
| **Financial history remains traceable after corrections** | **Verified (2 Calculation Discrepancies)** | Invoices, refunds, payment reversals, expense reversals, payroll reversals, and commission reversals use immutable dated event records. **Discrepancy 1:** `dashboard.service.js:200` (`computeRevenueTrend`) aggregates `invoicePayment` without filtering `reversedAt: null`, and subtracts both `refundsPaid` and `netRevRefund` (double-counting refunds). **Discrepancy 2:** `reports.service.js:1613` (`computePeriodMetrics`, Collection-Based P&L) subtracts `totalRefundsCashOut` (which includes `taxReversed` + `tipReversed`) from `collectedGrossSales` (excl. tax & tip), over-deducting refunds when tax or tips were refunded. |

---

## 6. Security & Authorization Findings

1. **Unbounded Destructive Endpoint (`POST /api/v1/system/reset-test-data`):** Accessible to `SUPER_ADMIN` and `ADMIN` in production mode; if `SUPER_ADMIN` omits `branchId`, it deletes operational records across the entire database (`settings.service.js:383-641`).
2. **Hardcoded Fallback JWT Secrets (`backend/src/config/env.js:29-30`):** Falls back to static strings (`salonos_access_default_secret_2026`, `salonos_refresh_default_secret_2026`) if env vars are missing; `required('DATABASE_URL')` only logs a warning in production.
3. **No Rate Limiting:** Zero rate limiting on `/auth/login`, `/auth/refresh`, `/auth/forgot-password`, or `/auth/reset-password`.
4. **Portal Mismatch & Account Status User Enumeration (`auth.service.js:94-104`):** Distinct error codes (`ACCOUNT_DISABLED`, `PORTAL_MISMATCH`) reveal account existence and role after password match, and login accepts UUID `id` as identifier.
5. **Temporary Password Exposure & Legacy Schema Column:** `users.service.js:340-341` returns `temporaryPassword` / `password` in JSON; `User.plainPassword` remains in `schema.prisma:404`.
6. **Missing Branch Access Check on `GET /api/v1/inventory/items/:id`:** `inventory.service.js:56` omits actor branch availability validation.
7. **Unscoped `computeBranchMetrics` PaymentAccount Query (`dashboard.service.js:63, 286`):** `scope` is `{ branchId: { in: ids } }`, making `scope.branchId` `undefined` in `{ branches: { some: { id: scope.branchId } } }`, matching every account linked to any branch.
8. **Base64 Image Storage in DB:** Branch logos (`Branch.logoUrl`) and avatars are stored as raw base64 strings up to `10mb` JSON payload (`app.js:38`, `BranchSettingsPage.tsx:265`) with no MIME/image validation or object storage.

---

## 7. UI/UX Audit Findings

- **Monolithic Components:** `POSBillingPage.tsx` (4,199 lines / 200 KB), `InventoryPage.tsx` (173 KB), `PayrollPage.tsx` (164 KB), `BookingsPage.tsx` (125 KB), `StockInPurchasesPage.tsx` (108 KB) concentrate complex state, modals, and rendering in single files.
- **Dead / Duplicate Pages:** `InventoryPage.tsx` is imported in `AppRouter.tsx:40` but never rendered; `BookingsPage.tsx` is unreachable via normal navigation; `ScheduledModuleView.tsx` exists as a placeholder fallback.
- **Multi-Branch UX Gaps:** `Sidebar.tsx:50-54` displays the first branch's name/logo when `SUPER_ADMIN` views `All Branches`; `Header.tsx:91-94` only fetches notifications for `allBranches[0]` in consolidated view.
- **TypeScript Drift:** 22 strict `tsc --noEmit` errors exist across 9 frontend files (mostly leftover booking types, `InventoryPage.tsx`, `clientLedger.ts`, `POSBillingPage.tsx`, `StaffDirectoryPage.tsx`, and `httpSalonService.ts`).

---

## 8. Build, Runtime & Test Verification Results

| Check | Command | Result | Exact Observed Outcome |
|---|---|---|---|
| **Backend Health & DB** | `GET http://localhost:5000/api/v1/health` | **PASS** | `200 OK`: `{"data":{"status":"ok","db":"ok"}}` |
| **DB Read-Only Counts** | Prisma read query on `salon_saas_db` | **PASS** | 1 branch, 23 users, 8 staff, 27 clients, 17 services, 7 packages, 8 items, 18 invoices, 12 appointments, 21 bookings |
| **Prisma Schema Validate** | `npx prisma validate` (in `backend/`) | **PASS** | `The schema at prisma\schema.prisma is valid` |
| **Frontend Dev Server** | `GET http://localhost:3002` | **PASS** | `200 OK` (Vite v8.3.1 running) |
| **Frontend Production Build** | `npm run --prefix frontend build` | **PASS** | `✓ 2087 modules transformed`, `✓ built in 5.86s` (Vite/Rolldown bundles despite TS errors) |
| **Frontend Typecheck** | `npm run --prefix frontend lint` (`tsc --noEmit`) | **FAIL** | Exit code `1` — **22 TypeScript errors** across 9 files |
| **Backend Tests** | `npm run --prefix backend test:run` | **FAIL** | Exit code `1` — `No test files found` (`test:isolated`, `test:payroll`, `build`, `db:new-migration` scripts also reference missing `backend/scripts/*` files) |
| **Backend Lint** | `npm run --prefix backend lint` | **N/A** | Outputs `'No linter configured'` |

---

## 9. Categorized Bug & Risk Register

### Critical
1. **Staff Dashboard 500 Crash:** `backend/src/modules/dashboard/dashboard.service.js:521-548` (`upcomingAppointments` is `undefined` due to 7 promises / 8 destructured variables).
2. **Broken Client Details Page on Live API:** `frontend/src/services/http/httpSalonService.ts:206` calls `GET /bookings` which is unmounted in `backend/src/routes.js`, breaking `getClientDetails`.
3. **Unbounded Production Data Wipe Endpoint:** `backend/src/modules/settings/settings.service.js:383-641` (`resetTestData`) can wipe the entire DB if called by `SUPER_ADMIN` without `branchId`.
4. **`dashboard.service.js` Scoped `PaymentAccount` Bug:** `backend/src/modules/dashboard/dashboard.service.js:63, 286` passes `scope.branchId` (`undefined`) into `{ branches: { some: { id: undefined } } }`.

### High
5. **Branch `ADMIN` Blocked from Tax Rules & Payment Accounts:** `backend/src/modules/settings/settings.routes.js:18, 29` (`router.use(authorize('SUPER_ADMIN'))` overrides route-level `ADMIN` access).
6. **Revenue Trend Calculation Bug:** `backend/src/modules/dashboard/dashboard.service.js:198-236` includes reversed payments, fails to subtract tax from `collectedRevenue`, and double-deducts `netRevRefund` alongside `cashOut`.
7. **Collection-Based P&L Refund Over-Deduction:** `backend/src/modules/reports/reports.service.js:1613` subtracts tax/tip-inclusive `totalRefundsCashOut` from tax-exclusive `collectedGrossSales`.
8. **Missing Auth Rate Limiting & Hardcoded Fallback JWT Secrets:** `backend/src/modules/auth/auth.routes.js`, `backend/src/config/env.js:29-30`.
9. **Missing Automated Test Suite:** `backend/package.json` references test/build scripts that do not exist (`0` test files in repo).
10. **Silent Error Swallowing & Missing Models in `deleteBranch`:** `backend/src/modules/branches/branches.service.js:318-406` omits `Booking*`, `Device*`, `BranchHoliday`, `PayrollPolicy`.

### Medium
11. **22 TypeScript Errors in `tsc --noEmit`:** `frontend/src/features/bookings/bookingToInvoice.ts`, `clientLedger.ts`, `InventoryPage.tsx`, `SuppliersVendorsPage.tsx`, `POSBillingPage.tsx`, `ClientPickerModal.tsx`, `incomeExpenseDisplay.ts`, `StaffDirectoryPage.tsx`, `httpSalonService.ts`.
12. **Unimplemented Inter-Branch Stock Transfers:** Enum values `BRANCH_TRANSFER_IN`/`OUT` exist in `schema.prisma`, but no API/UI exists.
13. **Simulated Hardware Device Sync:** `backend/src/modules/devices/device.service.js:378-390, 431-504` mocks USB/Serial ping and returns hardcoded `punchesProcessed: 0` on biometric sync.
14. **`GET /inventory/items/:id` Missing Actor/Branch Check:** `backend/src/modules/inventory/inventory.service.js:56`.
15. **Sidebar/Backend Role Mismatch on General Ledger:** `navigation.ts:337` excludes `ACCOUNTANT`, `ledger.routes.js:14` permits `ACCOUNTANT`.
16. **Legacy Dead Code & Orphaned Modules:** `bookings` backend module unmounted, `BookingsPage.tsx` and `InventoryPage.tsx` unused in live navigation.

### Low
17. **Sidebar & Header `All Branches` UX:** `Sidebar.tsx:50-54` shows branch 0's logo/name; `Header.tsx:91-94` only fetches branch 0's notifications.
18. **`User.plainPassword` Column Still Present in Schema:** `schema.prisma:404` (even though nulled on new writes).
19. **Base64 Image Payloads in DB:** `Branch.logoUrl` stored as inline base64 strings.
20. **Unused `package-build.ps1` Legacy Verification:** `scripts/package-build.ps1:33` still checks for `api.debonear.isywarecloud.com` in compiled bundles.
