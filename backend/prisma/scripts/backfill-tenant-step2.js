import 'dotenv/config';
import { pathToFileURL } from 'node:url';
import { PrismaClient } from '@prisma/client';

const DEFAULT_TENANT_ID = '00000000-0000-4000-8000-000000000001';

const BRANCH_SCOPED_TABLES = [
  'TaxRule',
  'PaymentAccount',
  'ExpenseCategory',
  'PayrollPolicy',
  'Staff',
  'ServiceCategory',
  'Service',
  'Package',
  'Client',
  'Appointment',
  'Booking',
  'CashDrawer',
  'DrawerMovement',
  'AccountMovement',
  'CashTransfer',
  'InventoryBatch',
  'StockMovement',
  'SupplierLedger',
  'Purchase',
  'SupplierPayment',
  'SupplierReturn',
  'StockSettlement',
  'Invoice',
  'InvoicePayment',
  'CommissionEvent',
  'Expense',
  'Settlement',
  'CashVarianceAdjustment',
  'AttendanceRecord',
  'LeaveRecord',
  'BranchHoliday',
  'OvertimeRecord',
  'PayrollRun',
  'PayrollPayment',
  'StaffAllowance',
  'PayrollAdjustment',
  'SalaryAdvance',
  'CommissionRun',
  'CommissionPayment',
  'TipReceipt',
  'TipAllocation',
  'TipPayout',
  'Device',
  'DeviceLog',
];

const ALL_TENANT_OWNED_TABLES = [
  'Branch',
  'User',
  'InventoryItem',
  'Supplier',
  'Sequence',
  'SystemSetting',
  'AuditEvent',
  'IdempotencyKey',
  'InvoiceRefund',
  'BookingPayment',
  ...BRANCH_SCOPED_TABLES,
];

function slugify(name) {
  return String(name || 'default-salon')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'default-salon';
}

export async function runStep2Backfill(prismaClient) {
  const prisma = prismaClient || new PrismaClient();
  const shouldDisconnect = !prismaClient;

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Serialize concurrent invocations of Step 2 backfill.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('step2-multi-tenant-backfill'))`;

      const branches = await tx.$queryRawUnsafe(
        'SELECT * FROM "Branch" ORDER BY "isActive" DESC, "createdAt" ASC',
      );
      if (branches.length === 0) {
        throw new Error('Cannot backfill Tenant #1: no Branch rows exist in database.');
      }

      const flagship = branches[0];
      const existingTenants = await tx.$queryRawUnsafe('SELECT * FROM "Tenant" ORDER BY "createdAt" ASC');
      const [userCountRow] = await tx.$queryRawUnsafe('SELECT COUNT(*)::int AS c FROM "User"');
      const [staffCountRow] = await tx.$queryRawUnsafe('SELECT COUNT(*)::int AS c FROM "Staff"');

      // 1. Detect orphaned/ambiguous branch references prior to updates
      const orphanSummary = {};
      for (const table of [...BRANCH_SCOPED_TABLES, 'BookingPayment']) {
        const orphanRows = await tx.$queryRawUnsafe(
          `SELECT t.id, t."branchId" FROM "${table}" t LEFT JOIN "Branch" b ON b.id = t."branchId" WHERE b.id IS NULL AND t."tenantId" IS NULL`,
        );
        if (orphanRows.length > 0) {
          orphanSummary[table] = { count: orphanRows.length, sampleBranchIds: [...new Set(orphanRows.map((r) => r.branchId))] };
        }
      }
      const nullUserBranches = await tx.$queryRawUnsafe(
        'SELECT COUNT(*)::int AS c FROM "User" WHERE "branchId" IS NULL AND "tenantId" IS NULL',
      );
      const nullOrMissingAuditBranches = await tx.$queryRawUnsafe(
        'SELECT COUNT(*)::int AS c FROM "AuditEvent" a LEFT JOIN "Branch" b ON b.id = a."branchId" WHERE (a."branchId" IS NULL OR b.id IS NULL) AND a."tenantId" IS NULL',
      );
      const supplierAllRows = await tx.$queryRawUnsafe(
        'SELECT COUNT(*)::int AS c FROM "Supplier" WHERE "branchId" = \'ALL\' AND "tenantId" IS NULL',
      );

      // 2. Create or reuse Tenant #1 cleanly (rerun-safe)
      let tenant = existingTenants[0];
      let tenantCreated = false;
      if (!tenant) {
        const tenantSlug = slugify(flagship.name);
        const inserted = await tx.$queryRawUnsafe(
          `INSERT INTO "Tenant" (
            id, name, slug, status, "contactName", "contactEmail", "contactPhone",
            address, city, country, timezone, currency, "logoUrl", "isActive", "createdAt", "updatedAt"
          ) VALUES (
            $1, $2, $3, 'ACTIVE', $4, $5, $6,
            $7, $8, 'Pakistan', $9, $10, $11, true, NOW(), NOW()
          ) RETURNING *`,
          DEFAULT_TENANT_ID,
          flagship.name,
          tenantSlug,
          flagship.name,
          flagship.email || null,
          flagship.phone || null,
          flagship.address || null,
          flagship.city || null,
          flagship.timezone || 'Asia/Karachi',
          flagship.currency || 'PKR',
          flagship.logoUrl || null,
        );
        tenant = inserted[0];
        tenantCreated = true;
      }

      // Ensure local TenantEntitlement snapshot exists cleanly
      const existingEnt = await tx.$queryRawUnsafe(
        'SELECT id FROM "TenantEntitlement" WHERE "tenantId" = $1',
        tenant.id,
      );
      if (existingEnt.length === 0) {
        const enabledFeatures = JSON.stringify({
          pos: true,
          appointments: true,
          bookings: true,
          inventory: true,
          payroll: true,
          commissions: true,
          tips: true,
          reports: true,
          devices: true,
        });
        await tx.$executeRawUnsafe(
          `INSERT INTO "TenantEntitlement" (
            id, "tenantId", "planCode", "planName", "subscriptionStatus",
            "maxBranches", "maxUsers", "maxStaff", "enabledFeatures", "lastSyncedAt", "syncVersion", "createdAt", "updatedAt"
          ) VALUES (
            gen_random_uuid()::text, $1, 'FOUNDATION', 'Existing Salon Plan Snapshot', 'ACTIVE',
            $2, $3, $4, $5::jsonb, NOW(), 1, NOW(), NOW()
          )`,
          tenant.id,
          Math.max(5, branches.length),
          Math.max(50, userCountRow.c),
          Math.max(50, staffCountRow.c),
          enabledFeatures,
        );
      }

      const updatedCounts = {};

      // 3. Backfill Branch rows -> Tenant #1
      updatedCounts.Branch = await tx.$executeRawUnsafe(
        'UPDATE "Branch" SET "tenantId" = $1 WHERE "tenantId" IS NULL',
        tenant.id,
      );

      // 4. Backfill Branch-scoped tables via Branch.tenantId
      for (const table of BRANCH_SCOPED_TABLES) {
        const viaBranch = await tx.$executeRawUnsafe(
          `UPDATE "${table}" t SET "tenantId" = b."tenantId" FROM "Branch" b WHERE t."branchId" = b.id AND b."tenantId" IS NOT NULL AND t."tenantId" IS NULL`,
        );
        updatedCounts[table] = viaBranch;
      }

      // 5. Backfill User via Branch.tenantId, then branchless system users -> Tenant #1
      const usersViaBranch = await tx.$executeRawUnsafe(
        'UPDATE "User" u SET "tenantId" = b."tenantId" FROM "Branch" b WHERE u."branchId" = b.id AND b."tenantId" IS NOT NULL AND u."tenantId" IS NULL',
      );
      const usersWithoutBranch = await tx.$executeRawUnsafe(
        'UPDATE "User" SET "tenantId" = $1 WHERE "branchId" IS NULL AND "tenantId" IS NULL',
        tenant.id,
      );
      updatedCounts.User = usersViaBranch + usersWithoutBranch;

      // 6. Backfill Booking orphans via Booking.createdById -> User.tenantId (explicitly preserving historical records)
      const bookingsViaCreator = await tx.$executeRawUnsafe(
        'UPDATE "Booking" bk SET "tenantId" = u."tenantId" FROM "User" u WHERE bk."createdById" = u.id AND u."tenantId" IS NOT NULL AND bk."tenantId" IS NULL',
      );
      updatedCounts.Booking += bookingsViaCreator;

      // 7. Backfill BookingPayment strictly from Booking.tenantId
      updatedCounts.BookingPayment = await tx.$executeRawUnsafe(
        'UPDATE "BookingPayment" bp SET "tenantId" = bk."tenantId" FROM "Booking" bk WHERE bp."bookingId" = bk.id AND bk."tenantId" IS NOT NULL AND bp."tenantId" IS NULL',
      );

      // 8. Backfill InvoiceRefund strictly from Invoice.tenantId
      updatedCounts.InvoiceRefund = await tx.$executeRawUnsafe(
        'UPDATE "InvoiceRefund" r SET "tenantId" = i."tenantId" FROM "Invoice" i WHERE r."invoiceId" = i.id AND i."tenantId" IS NOT NULL AND r."tenantId" IS NULL',
      );

      // 9. Backfill Supplier (branch match first, then branchId = 'ALL' -> Tenant #1)
      const suppliersViaBranch = await tx.$executeRawUnsafe(
        'UPDATE "Supplier" s SET "tenantId" = b."tenantId" FROM "Branch" b WHERE s."branchId" = b.id AND b."tenantId" IS NOT NULL AND s."tenantId" IS NULL',
      );
      const suppliersAll = await tx.$executeRawUnsafe(
        'UPDATE "Supplier" SET "tenantId" = $1 WHERE "branchId" = \'ALL\' AND "tenantId" IS NULL',
        tenant.id,
      );
      updatedCounts.Supplier = suppliersViaBranch + suppliersAll;

      // 10. Backfill InventoryItem, Sequence, SystemSetting -> Tenant #1
      updatedCounts.InventoryItem = await tx.$executeRawUnsafe(
        'UPDATE "InventoryItem" SET "tenantId" = $1 WHERE "tenantId" IS NULL',
        tenant.id,
      );
      updatedCounts.Sequence = await tx.$executeRawUnsafe(
        'UPDATE "Sequence" SET "tenantId" = $1 WHERE "tenantId" IS NULL',
        tenant.id,
      );
      updatedCounts.SystemSetting = await tx.$executeRawUnsafe(
        'UPDATE "SystemSetting" SET "tenantId" = $1 WHERE "tenantId" IS NULL',
        tenant.id,
      );

      // 11. Backfill IdempotencyKey via User.tenantId, then fallback to Tenant #1
      const idemViaUser = await tx.$executeRawUnsafe(
        'UPDATE "IdempotencyKey" ik SET "tenantId" = u."tenantId" FROM "User" u WHERE ik."userId" = u.id AND u."tenantId" IS NOT NULL AND ik."tenantId" IS NULL',
      );
      const idemFallback = await tx.$executeRawUnsafe(
        'UPDATE "IdempotencyKey" SET "tenantId" = $1 WHERE "tenantId" IS NULL',
        tenant.id,
      );
      updatedCounts.IdempotencyKey = idemViaUser + idemFallback;

      // 12. Backfill AuditEvent via Branch -> User -> Tenant #1 (for deleted historical branch audit rows)
      const auditViaBranch = await tx.$executeRawUnsafe(
        'UPDATE "AuditEvent" a SET "tenantId" = b."tenantId" FROM "Branch" b WHERE a."branchId" = b.id AND b."tenantId" IS NOT NULL AND a."tenantId" IS NULL',
      );
      const auditViaUser = await tx.$executeRawUnsafe(
        'UPDATE "AuditEvent" a SET "tenantId" = u."tenantId" FROM "User" u WHERE a."userId" = u.id AND u."tenantId" IS NOT NULL AND a."tenantId" IS NULL',
      );
      const auditFallback = await tx.$executeRawUnsafe(
        'UPDATE "AuditEvent" SET "tenantId" = $1 WHERE "tenantId" IS NULL',
        tenant.id,
      );
      updatedCounts.AuditEvent = auditViaBranch + auditViaUser + auditFallback;

      // 13. Hard check: verify ZERO NULL tenantId values remain in any of the 54 tables
      const remainingNulls = {};
      for (const table of ALL_TENANT_OWNED_TABLES) {
        const [r] = await tx.$queryRawUnsafe(
          `SELECT COUNT(*)::int AS c FROM "${table}" WHERE "tenantId" IS NULL`,
        );
        if (r.c > 0) remainingNulls[table] = r.c;
      }
      if (Object.keys(remainingNulls).length > 0) {
        throw new Error(`Backfill aborted: NULL tenantId remains in ${JSON.stringify(remainingNulls)}`);
      }

      return {
        tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug, status: tenant.status, createdNow: tenantCreated },
        ambiguousOrOrphanedDetected: {
          ...orphanSummary,
          userWithoutBranch: nullUserBranches[0].c,
          auditNullOrDeletedBranch: nullOrMissingAuditBranches[0].c,
          supplierAllBranches: supplierAllRows[0].c,
        },
        updatedCounts,
        remainingNullsCount: Object.keys(remainingNulls).length,
      };
    }, { timeout: 60000 });

    return result;
  } finally {
    if (shouldDisconnect) await prisma.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = await runStep2Backfill();
  console.log(JSON.stringify(out, null, 2));
}
