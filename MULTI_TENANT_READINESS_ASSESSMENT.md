# Multi-Tenant SaaS Readiness Assessment

**Audit Date:** 2026-12-01  
**Target Hierarchy:** `SalonSys SaaS Platform -> Tenant (Independent Salon Business) -> Branches -> Users, Operations & Branch-Scoped Records`  
**Mode:** Assessment Only (No implementation or schema changes performed)

---

## 1. Current Single-Business Assumptions

The existing application is architected as a **single-company, multi-branch** system. Key verified single-business assumptions include:

1. **No Organization / Tenant Entity:** `Branch` is the root organizational record in `backend/prisma/schema.prisma`. There is no `Tenant` or `Organization` table.
2. **`SUPER_ADMIN` = Single Company Executive:** Across `backend/src/lib/scope.js`, `branches.service.js`, `users.service.js`, `dashboard.service.js`, and `reports.service.js`, `SUPER_ADMIN` has `branchId: null` and unrestricted read access to **all** rows in **all** tables (`resolveReadBranch` returns `null`, `assertBranchAccess` returns immediately).
3. **Globally Shared Inventory Master:** `InventoryItem` (`schema.prisma:960`) has no `branchId` or company ownership, uses a globally `@unique` `sku`, and defaults `branchAvailability` to `['ALL']` (`inventory.service.js:90`).
4. **Globally Shared `SystemSetting` Table:** `SystemSetting` (`schema.prisma:387`) uses `key` as primary key (`businessDate`, `attendance_policy_<branchId>`). Overriding `businessDate` changes "today" for the entire deployment.
5. **Global Document Sequences:** `Sequence` (`schema.prisma:344`) scopes `@@unique([branchCode, prefix, year])`, and several callers pass an empty `branchCode: ''` (`BR`, `SKU`, `BAT`, `SVR`, `RCP`, `SUP`, `SRET`, `INV` in some paths), creating global sequences across the entire DB.
6. **Global Unique Constraints on Operational Identifiers:** `User.email`, `Branch.code`, `Appointment.appointmentNumber`, `Booking.bookingNumber`, `Invoice.invoiceNumber`, `InvoicePayment.receiptNumber`, `InvoiceRefund.refundNumber`, `Purchase.purchaseNumber`, `Supplier.supplierCode`, `SupplierPayment.paymentNumber`, `SupplierReturn.returnNumber`, `StockMovement.movementNumber`, `StockSettlement.settlementNumber`, `Expense.voucherNumber`, `Settlement.settlementNumber`, `CashVarianceAdjustment.adjustmentNumber`, `CashTransfer.transferNumber`, `LeaveRecord.leaveNumber`, `OvertimeRecord.overtimeNumber`, `PayrollPayment.paymentNumber`, `SalaryAdvance.advanceNumber`, `CommissionPayment.paymentNumber`, `TipReceipt.receiptNumber`, `TipAllocation.allocationNumber`, `TipPayout.payoutNumber`, and `BookingPayment.receiptNumber` are all **globally `@unique`** rather than scoped per tenant.
7. **Single-Company Login & Branding:** `User.email` is globally unique (a user cannot belong to two salons with one email, or must be scoped per tenant); `Sidebar.tsx` falls back to `branchList[0]` for brand logo/name when `branchId === 'ALL'`.

---

## 2. How Current Multi-Branch Isolation Works

- **Database:** Most operational models store a `branchId String` (note: many models like `Invoice`, `Appointment`, `Client`, `CashDrawer`, `Expense`, `Settlement`, `PayrollRun`, `CommissionRun`, `TipReceipt`, `Booking`, `AuditEvent` do **not** declare a Prisma `@relation` foreign key to `Branch`, relying on application-level filtering).
- **Shared Cross-Branch Entities:** `TaxRule` and `PaymentAccount` have a primary `branchId` plus M2M relations (`branches Branch[]`) allowing sharing across branches of the same salon. `InventoryItem` uses `branchAvailability: String[]`. `Supplier` allows `branchId: 'ALL'`.
- **Middleware & Helpers (`backend/src/lib/scope.js`, `branchScope.js`):**
  - `branchScope.js` exists in `src/middleware/`, **but is not actually mounted in routes**; instead services directly call `resolveReadBranch`, `resolveWriteBranch`, `branchWhere`, and `assertBranchAccess` from `src/lib/scope.js`.
  - Non-`SUPER_ADMIN` users are locked to `req.user.branchId`.
- **Frontend:** `useAuth()` sets `activeBranchId = 'ALL'` for `SUPER_ADMIN` and `user.branchId` for everyone else; `canSwitchBranch` returns `true` only for `SUPER_ADMIN`. `useBranchAction` forces `SUPER_ADMIN` to pick an explicit branch for mutations.

---

## 3. Critical Tenant-Isolation Gaps

Converting directly without addressing these gaps would cause **cross-tenant data leaks**:

| Gap | Location | Risk if Unchanged in Multi-Tenant Mode |
|---|---|---|
| **Global `SUPER_ADMIN` bypass** | `src/lib/scope.js:6-38` | A tenant owner with `SUPER_ADMIN` role would read/write/delete every other tenant's branches, invoices, staff, and cash. |
| **Unscoped `branch.findMany()` / `user.findMany()` / `paymentAccount.findMany()` lookups** | `reports.service.js:150,281,283,2531,2734,3023,3824`, `ledger.service.js:139-141`, `audit.service.js:58`, `commission.service.js:140`, `payroll.service.js:260`, `paidExpenses.report.js:45,96`, `salesCollections.report.js:43`, `tax.report.js:25`, `tips.service.js:25` | Loads all branches/users/accounts across the entire DB into memory for lookup maps or dropdowns. |
| **`computeBranchMetrics` `scope.branchId` bug** | `dashboard.service.js:63, 286` | `{ branches: { some: { id: undefined } } }` returns every `PaymentAccount` linked to any branch in the DB. |
| **`custodyStatement` fallback branch** | `settlements.service.js:60` | When `SUPER_ADMIN` omits `branchId`, picks `prisma.branch.findFirst({ orderBy: { createdAt: 'asc' } })` (could pick another tenant's branch!). |
| **Global `InventoryItem` & `getItem(id)`** | `inventory.service.js:42, 56, 90` | `branchAvailability: ['ALL']` and `getItem(id)` without actor check leak products across tenants. |
| **Global `resetTestData` & `idempotencyKey.deleteMany({})`** | `settings.service.js:414-608` | Can wipe all tenants' data and clears all tenants' idempotency keys. |
| **Global `SystemSetting`** | `dates.js:83`, `settings.service.js:661` | `businessDate` is shared globally; attendance policy falls back to `default`. |
| **In-memory `DASHBOARD_CACHE`** | `dashboard.service.js:29` | Cache keys (`super_${branchId}_${actor.id}`, `admin_${branch.id}_${actor.id}`) must include `tenantId` (and be invalidated on tenant suspension). |

---

## 4. Database Isolation Alternatives Comparison

### Option A: Shared Database + `tenantId` Column (+ Prisma Client Extension & Optional PostgreSQL RLS)
- **How it works:** Add `Tenant` table and non-nullable `tenantId` column + composite indexes (`@@index([tenantId, branchId])`) to all tenant-owned tables. Enforce `tenantId` via Express `tenantScope` middleware + Prisma Client `$extends` query interceptor (and optionally PostgreSQL Row-Level Security using `SET LOCAL app.current_tenant_id`).
- **Pros:**
  - Fits the current single `PrismaClient` singleton (`src/config/prisma.js`), existing connection pooling, and Vercel/Node serverless deployment model.
  - Zero connection-pool explosion as tenant count grows (100s–1,000s of salons on one PostgreSQL cluster).
  - Single schema migration lifecycle (`prisma migrate deploy`).
  - Simple integration with `SalonSys` platform reporting/usage queries.
- **Cons:**
  - Requires disciplined `tenantId` scoping on every query and composite unique constraints (`@@unique([tenantId, ...])`).
  - Backfill migration needed for existing single-salon data.
  - Noisy-neighbor DB load at very high scale (mitigated later with read replicas/partitioning).

### Option B: Separate Database per Tenant
- **How it works:** Each onboarded salon gets its own PostgreSQL database (e.g. `salon_tenant_<id>`), resolved dynamically per request using a pooled `PrismaClient` registry.
- **Pros:**
  - Strongest physical isolation (zero risk of missing `WHERE tenantId` clause); trivial per-tenant backup/restore; natural preservation of current global `@unique` constraints.
- **Cons:**
  - Severe operational overhead with Prisma: `PrismaClient` caches schema/engines per instance; maintaining N connection pools in Node/Express exhausts PostgreSQL `max_connections` quickly without external PgBouncer per DB.
  - Schema migrations must fan out across N databases with partial-failure recovery.
  - Expensive hosting cost for low/mid-tier SaaS plans.

### Option C: Hybrid Architecture (Shared DB Default + Dedicated DB for Enterprise)
- **How it works:** Standard tenants share one DB with `tenantId`; Enterprise tenants can optionally route to an isolated DB via a tenant connection resolver.
- **Pros:** Cost-effective for SMBs while offering physical isolation as a premium enterprise tier.
- **Cons:** Highest engineering complexity upfront—requires both `tenantId` enforcement AND dynamic `PrismaClient` routing/migration tooling.

### Recommended Suitability for This Codebase
- **Evidence-Based Recommendation:** **Option A (Shared Database with `tenantId` + Prisma Client Extension + Composite Unique Indexes)**, optionally paired with PostgreSQL RLS as defense-in-depth.
- **Why:** This codebase already uses a single `PrismaClient` instance, ~77 tightly coupled relational tables, interactive `$transaction` blocks with PostgreSQL `pg_advisory_xact_lock` and `FOR UPDATE` locks, and Vercel/Node hosting hints (`app.js:45-51`). Option A preserves all transaction/lock semantics while scaling cleanly to hundreds of salons.

---

## 5. Authentication, Authorization & Identity Changes Required

1. **Role Separation:**
   - Replace/split current `SUPER_ADMIN` into:
     - **Tenant-Level Owner (`SALON_OWNER` / `TENANT_ADMIN` or scoped `SUPER_ADMIN`):** Manages all branches *only within their own `tenantId`*.
     - **Platform-Level Admin (in SalonSys Portal):** Does not log into operational tenant workspaces directly (or uses an audited, time-bound support impersonation flow).
2. **Tenant Identification:**
   - Support **Subdomain/Custom Domain resolution** (`<slug>.salonsys.com` -> lookup `Tenant` by `slug`/`customDomain`, needed pre-login for whitelabel branding & tenant-scoped login) AND/OR **Tenant Slug/Email lookup** on login.
   - Embed `tenantId` inside JWT access token & `RefreshToken` validation.
3. **Account Email Uniqueness:**
   - Either keep `User.email` globally unique (simplest UX: one email uniquely resolves to one tenant, or user-tenant membership table if one owner operates multiple distinct businesses) OR scope `@@unique([tenantId, email])` (requires subdomain/tenant slug at login).
4. **Defense-in-Depth Scoping:**
   - Keep explicit `tenantId` in `where` clauses (via `scope.js` refactored to `tenantId` + `branchId`) AND add a Prisma `$extends` middleware that fails closed if `tenantId` is missing outside explicitly allowlisted auth/system operations.

---

## 6. SalonSys SaaS Platform Integration Requirements

| Boundary | Owned by SalonSys Platform Portal | Owned by Salon Management App (This Codebase) | Integration Mechanism Needed |
|---|---|---|---|
| **Tenant Onboarding** | Signup, KYC, initial salon details, plan selection | Create `Tenant`, default `Branch`, owner `User`, default `TaxRule`/`ExpenseCategory`/`CashDrawer (VAULT)` | Signed S2S `POST /internal/tenants/provision` (HMAC/API key or mTLS) with idempotency |
| **Subscriptions & Billing** | Plans, pricing, SaaS invoices, collections, renewals | **Zero SaaS billing tables** — strictly enforces current entitlement snapshot | Webhook / event sync (`TENANT_SUBSCRIPTION_UPDATED`, `TENANT_SUSPENDED`, `TENANT_REACTIVATED`) + local cached `TenantEntitlement` |
| **Quota Enforcement** | Defines `maxBranches`, `maxUsers`, `maxStaff`, feature flags (e.g. `biometricDevices`, `advancedReports`, `inventory`) | Enforces limits on `createBranch`, `createUser`, `createStaff`, and feature routes | Local checks in `branches.service.js`, `users.service.js`, `staff.service.js`, and frontend UI guards |
| **Expiry & Suspension** | Grace period rules, overdue suspension, reactivation | Read-only grace mode or `403 TENANT_SUSPENDED` / `402 SUBSCRIPTION_EXPIRED` middleware + clear UI banner | Checked via cached `Tenant.status` & `subscriptionEndsAt` in `authenticate` / `tenantGuard` middleware |
| **Audit & Usage Telemetry** | Platform billing/usage metrics | Branch count, active user count, monthly invoice count | Periodic sync or read-only internal usage endpoint |

---

## 7. Migration & Existing Customer-Data Considerations

1. **Existing Single-Salon Data (`debonair_salon` / `salon_saas_db`):**
   - Needs a backfill script: create `Tenant #1` (e.g. default slug), populate `tenantId` on all existing rows across ~50+ tables, convert `SystemSetting` keys (`businessDate` -> per-tenant or `Tenant.businessDate`), convert `InventoryItem` to tenant-owned, and backfill `@@unique([tenantId, ...])` constraints.
2. **Migration Workflow Hygiene:**
   - Currently `backend/prisma/migrations/` has **no** migration SQL files (`prisma db push` was used). Before multi-tenant rollout, establish a proper baseline migration (`prisma migrate diff` + `prisma migrate resolve --applied`) so production multi-tenant schema changes are deterministic and rollback-safe.
3. **Schema Foreign Keys & Indexing:**
   - Add explicit `tenantId` + composite indexes (`@@index([tenantId, branchId])`, `@@index([tenantId, date])`) on high-volume tables (`Invoice`, `InvoicePayment`, `DrawerMovement`, `StockMovement`, `AuditEvent`, `CommissionEvent`, `AttendanceRecord`) so multi-tenant queries remain fast.

---

## 8. Potential Implementation Phases (High-Level Assessment Only)

1. **Phase 0 — Stabilization & Hygiene (Pre-SaaS):** Fix `staffDashboard` crash, remove/secure `resetTestData`, fix `settings.routes.js` middleware order, resolve `bookings` dead/404 references, fix financial trend bugs, establish Prisma migrations & automated Vitest integration tests.
2. **Phase 1 — Tenant Data Model & Migration:** Introduce `Tenant` & `TenantEntitlement` models, add `tenantId` to all tenant-owned tables, scope unique constraints & `Sequence` keys per `tenantId`, and backfill existing data.
3. **Phase 2 — Tenant Isolation & Auth Refactor:** Implement `tenantScope` middleware, Prisma Client tenant isolation extension, `SALON_OWNER` vs `SUPER_ADMIN` separation, subdomain/tenant-aware login, rate limiting, and `DASHBOARD_CACHE` tenant keying.
4. **Phase 3 — SalonSys Platform Integration & Quotas:** Build signed S2S provisioning/lifecycle webhooks, branch/user/feature entitlement enforcement, suspension/expiry UX, and whitelabel frontend branding (`Tenant` logo, name, receipt headers).
5. **Phase 4 — Verification & Load Testing:** Cross-tenant penetration tests (IDOR, report aggregation, search, cache poisoning), financial reconciliation tests, and staging migration dry-runs.
