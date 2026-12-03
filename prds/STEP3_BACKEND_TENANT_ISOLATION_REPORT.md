# Step 3 backend tenant isolation report

Date: 2026-12-01. Target: local development `salon_saas_db` only.

## Result

Implemented tenant-aware backend authentication, centralized scoped database access, referenced-record ownership validation, independent PostgreSQL ownership constraints, scoped settings/sequences/cache, and regression coverage. Existing work was retained and extended. No frontend source, Inter font, theme, platform integration, subscriptions, or provisioning screens were changed. Step 4/5 were not started.

## Verified starting state and recovery

- Reviewed the eight requested audit/design/migration documents and Prisma schema. The baseline and expand migrations were applied.
- Financial totals matched the Step 2 report exactly. Three subsequent audit events had null tenant ownership; these were resolved only through their existing `User.tenantId` during contract migration.
- Fresh backup: `database_backups/salon_saas_db_pre_step3_20261201.dump`. Restored into `salon_step3_isolation_20261201`; all 54 table counts and 23 financial totals matched before changes. The Step 2 backup remains available.
- Before/after evidence: `database_backups/step3-before.json` and `step3-after.json`.
- Execution deviation: the first migration runner set DATABASE_URL but inherited DIRECT_URL. Consequently the contract migration applied to local development before the isolated copy. No fixtures were written to the application database. The runner now binds both URLs, the isolated migration passed, and application reconciliation passed. This was not a production operation.

## Authentication and authorization

- Globally unique emails remain. Login resolves authoritative user membership with optional tenant slug, configured default tenant slug, configured subdomain base, or mapped custom domain.
- Access and refresh JWTs carry tenantId. User membership, tenant status, branch ownership/status and staff portal eligibility are rechecked. Legacy tokens without tenant context require login again.
- Refresh rotation consumes the stored token atomically; concurrent retries yield one success. Host/slug conflicts and forged tenant IDs cannot select a different workspace.
- SUPER_ADMIN remains the owner of their own salon. Existing ADMIN, ACCOUNTANT and STAFF route/service permissions remain. Tenant and entitlement mutations are unavailable through the operational scoped client.

## Isolation implementation

- `tenantPrisma.js` wraps the application client and callback transactions, fails closed without context, scopes reads/counts/aggregates/bulk mutations and unique operations, injects tenantId, checks scalar references and nested creates/connect/set operations. Unsupported nested mutation forms fail closed.
- `scope.js` retains tenant/branch helpers and supports both migrated helper calling conventions already present in services.
- Child models inherit ownership through their required parents. SQL constraints independently prohibit tenant reassignment, cross-tenant references, inherited ownership transfers, and cross-tenant TaxRule/PaymentAccount branch links.
- Financial row locks include tenant ownership; advisory locks retain their original serialization behavior. Sequence allocation is tenant-scoped. Idempotency posting remains transactional and tenant-scoped.
- Settings use `(tenantId, key)` identity. Inventory masters and suppliers are tenant-scoped; ALL remains inside one tenant. Inventory detail access additionally checks branch availability.
- Dashboard caches include tenant identity and a write invalidation revision. Unexpected errors return a generic response.
- Historical bookings/payments for the deleted branch remain intact and visible to the authorized tenant owner. New branch references must resolve to tenant-owned branches. No historical financial rows were rewritten.
- Reset Test Data was neither invoked nor redesigned; its queries run through the tenant-scoped client.

## Applied migrations

1. `20261201000002_tenant_contract`: NOT NULL on 54 tenant columns; authoritative repair of 3 audit tenant IDs; tenant-specific settings primary key; removal of redundant global document/sequence uniqueness while retaining global user email and UUID-based business relationships.
2. `20261201000003_tenant_reference_constraints`: independent ownership triggers for operational and inherited models, plus both shared-branch join tables.
3. `20261201000004_tenant_inherited_ownership`: preserves inherited tenant identity and the existing POS `house` stylist sentinel.

Five total migrations are applied and migration status is current. No tables or business records were dropped. Recovery archive restore was verified in isolation; restoring over the application database was not performed.

## Verification and financial integrity

See `STEP3_TEST_RESULTS.md` and `TENANT_API_SECURITY_MATRIX.md`. 17 real PostgreSQL isolation tests plus 8 existing regression tests pass. Prisma validation, backend syntax build, frontend production build, and nine live read-only API checks pass.

All 54 application table counts and all 23 financial totals match the pre-Step-3 snapshot exactly. Application tenant count remains one. No test tenants or test financial records were added there. Calculation modules were not edited.

## Limits and Step 4 readiness

The local backend foundation is ready for Step 4 planning. This is not production deployment certification: the suite exercises representative module APIs and shared enforcement, not every refund/payroll/inventory/device write combination. Existing frontend typecheck findings and unrelated audit findings were not redesigned in this step. Production rollout still needs its own backup, migration rehearsal and environment review. The isolated test database is retained for repeatable checks.

Suggested next prompt: “Review STEP3_BACKEND_TENANT_ISOLATION_REPORT.md, TENANT_API_SECURITY_MATRIX.md and STEP3_TEST_RESULTS.md. Verify the current changes without reverting existing work. Then follow my Step 4 requirements only; preserve existing salon functionality and frontend styling.” Supply the intended Step 4 specification with that prompt.

## Working-tree file inventory

Includes inherited in-progress changes; this is not a claim that every change originated in this session.

- `backend/prisma/schema.prisma`
- `backend/src/config/prisma.js`
- `backend/src/lib/audit.js`
- `backend/src/lib/balances.js`
- `backend/src/lib/dates.js`
- `backend/src/lib/hrTransactions.js`
- `backend/src/lib/paymentPosting.js`
- `backend/src/lib/reportRange.js`
- `backend/src/lib/scope.js`
- `backend/src/lib/sequence.js`
- `backend/src/lib/stock.js`
- `backend/src/middleware/authenticate.js`
- `backend/src/middleware/branchScope.js`
- `backend/src/middleware/errorHandler.js`
- `backend/src/middleware/idempotency.js`
- `backend/src/modules/audit/audit.service.js`
- `backend/src/modules/auth/auth.controller.js`
- `backend/src/modules/auth/auth.mapper.js`
- `backend/src/modules/auth/auth.schema.js`
- `backend/src/modules/auth/auth.service.js`
- `backend/src/modules/bookings/__tests__/bookings.test.js`
- `backend/src/modules/bookings/bookings.service.js`
- `backend/src/modules/branches/branches.controller.js`
- `backend/src/modules/branches/branches.service.js`
- `backend/src/modules/cash/cash.service.js`
- `backend/src/modules/catalogue/catalogue.service.js`
- `backend/src/modules/clients/clients.service.js`
- `backend/src/modules/commission/commission.service.js`
- `backend/src/modules/dashboard/__tests__/staffDashboard.test.js`
- `backend/src/modules/dashboard/dashboard.service.js`
- `backend/src/modules/expenses/expenses.service.js`
- `backend/src/modules/inventory/inventory.controller.js`
- `backend/src/modules/inventory/inventory.service.js`
- `backend/src/modules/ledger/ledger.service.js`
- `backend/src/modules/payroll/payroll.extras.service.js`
- `backend/src/modules/payroll/payroll.service.js`
- `backend/src/modules/pos/pos.refund.js`
- `backend/src/modules/pos/pos.service.js`
- `backend/src/modules/settings/settings.service.js`
- `backend/src/modules/settlements/settlements.service.js`
- `backend/src/modules/staff/staff.service.js`
- `backend/src/modules/tips/tips.service.js`
- `backend/src/modules/users/users.service.js`
- `STEP3_BACKEND_TENANT_ISOLATION_REPORT.md`
- `STEP3_TEST_RESULTS.md`
- `TENANT_API_SECURITY_MATRIX.md`
- `backend/prisma/migrations/20261201000002_tenant_contract/migration.sql`
- `backend/prisma/migrations/20261201000003_tenant_reference_constraints/migration.sql`
- `backend/prisma/migrations/20261201000004_tenant_inherited_ownership/migration.sql`
- `backend/prisma/scripts/build-step3-constraints.js`
- `backend/prisma/scripts/step3-backup.js`
- `backend/prisma/scripts/step3-isolated.js`
- `backend/prisma/scripts/step3-reconcile.js`
- `backend/scripts/build.js`
- `backend/src/__tests__/tenantIsolation.test.js`
- `backend/src/lib/tenantCache.js`
- `backend/src/lib/tenantContext.js`
- `backend/src/lib/tenantModels.js`
- `backend/src/lib/tenantPrisma.js`
