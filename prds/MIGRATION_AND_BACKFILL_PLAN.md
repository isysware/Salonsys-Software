# Multi-Tenant Migration & Backfill Plan (Step 1 -> Step 2)

**Date:** 2026-12-01  
**Target Database:** PostgreSQL (`salon_saas_db` locally; future staging/production deployments)  
**Migration Strategy:** **Expand -> Backfill -> Verify -> Contract**

> **CURRENT STATUS (After Step 2):** Phases **2A–2E** (Backup, Isolated Test DB Dry-Run, Baseline Resolution, Expand Migration Apply `20261201000001_multi_tenant_schema_expand`, Transactional Tenant #1 Creation & Full Backfill across all `54` tables, and Financial Zero-Discrepancy Verification) are **COMPLETE** on `salon_saas_db`. **Phase 2F (Contract: `NOT NULL` enforcement + dropping legacy global unique indexes)** remains reserved alongside **Step 3** write-path updates (`tenantScope`, `sequence.js`, `auth.service.js`, `dates.js`) so current single-tenant endpoints stay 100% compatible until Step 3.

---

## 1. Current Database & Migration State Audit

Verified against local PostgreSQL (`salon_saas_db`):
- **Total Public Tables:** `78` (`77` domain tables incl. `_TaxBranches`, `_PaymentBranches` + `_prisma_migrations`).
- **Pre-existing Tenant Columns:** `0` (`PG_TENANT_COLS: []`).
- **Pre-existing `_prisma_migrations` Rows in `salon_saas_db`:** `19` historical rows from the restored SQL dump (`20261001000000_init` through `20261031125718_saas_multi_tenant_foundation`), even though `backend/prisma/migrations/` previously contained only `migration_lock.toml`.
- **`prisma migrate diff` Verification:** Diffing the live `salon_saas_db` schema against the pre-Step-1 `schema.prisma` returned an empty diff (`-- This is an empty migration.`), confirming exact schema parity before Step 1 changes.

### Verified Live Data Snapshot (`salon_saas_db` Pre-Migration Counts)
| Entity / Edge Case | Count | Backfill Implication in Step 2 |
|---|---|---|
| `Branch` | `1` | Mapped to Default Tenant #1 |
| `User` (Total / `branchId IS NULL`) | `23` / `14` | **14 users lack `branchId`** — must backfill directly from Tenant #1, not via `Branch` join |
| `AuditEvent` (`branchId IS NULL`) | `48` | Must backfill `branchId IS NULL` audit rows directly to Tenant #1 |
| `Supplier` (Total / `branchId = 'ALL'`) | `3` / `1` | `1` supplier uses `branchId = 'ALL'` — must backfill directly to Tenant #1 |
| `InventoryItem` | `8` | Global `branchAvailability: ['ALL']` — backfill directly to Tenant #1 |
| `Sequence` | `27` | Includes `'GLOBAL'` & `'ALL'` `branchCode` rows — backfill directly to Tenant #1 |
| `IdempotencyKey` | `89` | Backfill via `User.tenantId` (or Tenant #1 fallback) |
| `SystemSetting` | `0` | Empty currently; Step 2 seeds/sets tenant settings after transition if needed |
| `Invoice` / `InvoicePayment` / `InvoiceRefund` | `19` / `19` / `0` | Backfill via `Branch.tenantId` (and `Invoice.tenantId` for `InvoiceRefund`) |
| `Booking` / `BookingPayment` | `22` / `20` | Backfill via `Branch.tenantId` |
| `Appointment` / `Client` / `Staff` | `12` / `27` / `8` | Backfill via `Branch.tenantId` |
| `CashDrawer` / `DrawerMovement` / `AccountMovement` | `3` / `47` / `16` | Backfill via `Branch.tenantId` |
| `PaymentAccount` / `TaxRule` | `3` / `2` | Backfill via primary `branchId -> Branch.tenantId` |

---

## 2. Migration Artifacts Created in Step 1 (NOT Applied Yet)

1. **`backend/prisma/migrations/00000000000000_baseline/migration.sql`** (`80,340` bytes)
   - Generated cleanly via `prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script` **before** adding multi-tenant models.
   - Allows fresh empty environments (CI, staging, new developer setups) to create the full pre-tenant schema deterministically.
2. **`backend/prisma/migrations/20261201000001_multi_tenant_schema_expand/migration.sql`** (`29,676` bytes)
   - Generated cleanly via `prisma migrate diff --from-url ... --to-schema-datamodel prisma/schema.prisma --script`.
   - **Verified Safe Additive DDL Only:**
     - `CREATE TYPE "TenantStatus"`, `CREATE TYPE "SubscriptionStatus"`
     - `CREATE TABLE "Tenant"`, `CREATE TABLE "TenantEntitlement"`
     - `ALTER TABLE ... ADD COLUMN "tenantId" TEXT` (nullable!) on all `54` existing Category 1 & Category 2 tables
     - `CREATE INDEX` and additive `CREATE UNIQUE INDEX` statements
     - `ADD CONSTRAINT ... FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT` (and `CASCADE` on `TenantEntitlement`)
     - **0 `DROP`, 0 `TRUNCATE`, 0 `DELETE`, 0 `NOT NULL` alterations on existing tables.**

---

## 3. Exact Step 2 Execution & Backfill Plan (Reserved for Next Step)

Do **NOT** run these commands until Step 2 starts cleanly:

### Phase 2A — Mandatory Pre-Migration Backup
1. Take a full logical & custom-format backup of `salon_saas_db` before touching anything:
   ```powershell
   pg_dump -U postgres -h localhost -p 5432 -Fc -f "database_backups/salon_saas_db_pre_tenant_step2.dump" salon_saas_db
   ```
2. Verify row counts of `Invoice`, `InvoicePayment`, `DrawerMovement`, `AccountMovement`, `StockMovement`, `Booking`, `BookingPayment`, `User`, and `Branch`.

### Phase 2B — Baseline Reconciliation on Populated DB (`_prisma_migrations`)
Because `salon_saas_db` currently has 19 historical `_prisma_migrations` entries (`20261001...`..`20261031...`) not matching the new `backend/prisma/migrations/` folders:
1. Inspect `_prisma_migrations` and clean up orphaned historical records inside a safe backup-protected window:
   - Delete the 19 orphaned historical rows from `"_prisma_migrations"`, **then** run:
     ```bash
     npx prisma migrate resolve --applied 00000000000000_baseline
     ```
   - Confirm `npx prisma migrate status` reports ONLY `20261201000001_multi_tenant_schema_expand` as pending.

### Phase 2C — Apply Expand Migration & Regenerate Prisma Client
1. Apply the reviewed expand SQL via Prisma:
   ```bash
   npx prisma migrate deploy
   ```
2. Regenerate Prisma client (`npx prisma generate`).

### Phase 2D — Deterministic Transactional Data Backfill
Run one atomic PostgreSQL/Prisma transaction in Step 2:
1. **Create Tenant #1 & Entitlement:**
   - Insert deterministic default `Tenant` (using existing flagship branch name/contact/timezone/currency/logoUrl, e.g., slug `gulberg-flagship` or configurable `DEFAULT_TENANT_SLUG`, status `ACTIVE`, `isActive = true`) and matching `TenantEntitlement` (`subscriptionStatus = ACTIVE`, generous quotas `maxBranches >= currentBranches`, `maxUsers >= currentUsers`, `maxStaff >= currentStaff`).
2. **Backfill `Branch.tenantId`** -> set all branches to `Tenant #1` id.
3. **Backfill All Branch-Joined Tables** -> update `tenantId` from `Branch.tenantId` where `row."branchId" = b.id` (for `Staff`, `ServiceCategory`, `Service`, `Package`, `Client`, `Appointment`, `Booking`, `BookingPayment`, `ExpenseCategory`, `PayrollPolicy`, `TaxRule`, `PaymentAccount`, `CashDrawer`, `DrawerMovement`, `AccountMovement`, `CashTransfer`, `InventoryBatch`, `StockMovement`, `SupplierLedger`, `Purchase`, `SupplierPayment`, `SupplierReturn`, `StockSettlement`, `Invoice`, `InvoicePayment`, `CommissionEvent`, `Expense`, `Settlement`, `CashVarianceAdjustment`, `AttendanceRecord`, `LeaveRecord`, `BranchHoliday`, `OvertimeRecord`, `PayrollRun`, `PayrollPayment`, `StaffAllowance`, `PayrollAdjustment`, `SalaryAdvance`, `CommissionRun`, `CommissionPayment`, `TipReceipt`, `TipAllocation`, `TipPayout`, `Device`, `DeviceLog`).
4. **Backfill Indirect & Cross-Branch Tables:**
   - `InvoiceRefund`: `SET "tenantId" = i."tenantId" FROM "Invoice" i WHERE i.id = r."invoiceId"`.
   - `User`: backfill from `Branch.tenantId` when `branchId IS NOT NULL`; assign `Tenant #1` when `branchId IS NULL` (`14` existing rows).
   - `AuditEvent`: backfill from `Branch.tenantId` when `branchId IS NOT NULL`; assign `Tenant #1` when `branchId IS NULL` (`48` existing rows).
   - `Supplier`: backfill from `Branch.tenantId` when `branchId != 'ALL'`; assign `Tenant #1` when `branchId = 'ALL'` (`1` existing row).
   - `InventoryItem`, `Sequence`, `SystemSetting`: assign `Tenant #1`.
   - `IdempotencyKey`: backfill from `"User"."tenantId"` (matching `split_part(key, ':', 1)` or `userId`), falling back to `Tenant #1`.

### Phase 2E — Pre-Contract Verification Checks (Must All Return `0`)
Before enforcing `NOT NULL`, run SQL assertions checking `COUNT(*) FILTER (WHERE "tenantId" IS NULL) = 0` across all 54 tables, verify financial sums (`SUM(total)`, `SUM(amount)`, `COUNT(*)` per table) match pre-backfill snapshots, and verify no duplicate `(tenantId, <unique_key>)` collisions exist.

### Phase 2F — Contract Migration (After Step 2 Backfill + Step 3 Code Readiness)
Prepare and apply `20261201xxxxxx_multi_tenant_schema_contract`:
1. `ALTER TABLE ... ALTER COLUMN "tenantId" SET NOT NULL` across all 53 operational/master tables (keeping `SystemSetting.tenantId` nullable only if global defaults are retained, or `NOT NULL` if converted to surrogate UUID PK `id` + `@@unique([tenantId, key])`).
2. Drop legacy global unique indexes (`Branch_code_key`, `InventoryItem_sku_key`, `Supplier_supplierCode_key`, `Invoice_invoiceNumber_key`, `Sequence_branchCode_prefix_year_key`, etc.) **only in sync with** Step 3 code updates (`sequence.js`, `auth.service.js`, `dates.js`) so runtime `ON CONFLICT` / `findUnique` calls never break.

---

## 4. Rollback Procedures

- **During Step 1 (Current State):** No DB changes were applied; rollback is simply `git revert` / removing migration files on disk.
- **After Step 2 Expand (Before Contract Drop):** Reverse DDL (`DROP FOREIGN KEY`, `DROP INDEX`, `ALTER TABLE ... DROP COLUMN "tenantId"`, `DROP TABLE "TenantEntitlement"`, `DROP TABLE "Tenant"`, `DROP TYPE`) OR restore `pg_restore -c -d salon_saas_db salon_saas_db_pre_tenant_step2.dump`.
- **After Step 2 Contract:** Full database restore from pre-contract `pg_dump -Fc` snapshot (preferred to prevent partial index reconstruction risks on production data).
