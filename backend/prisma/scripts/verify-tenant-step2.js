import 'dotenv/config';
import { pathToFileURL } from 'node:url';
import { PrismaClient } from '@prisma/client';

const TENANT_OWNED_TABLES = [
  'Branch', 'User', 'InventoryItem', 'Supplier', 'TaxRule', 'PaymentAccount',
  'Sequence', 'SystemSetting', 'AuditEvent', 'IdempotencyKey',
  'ExpenseCategory', 'PayrollPolicy', 'Staff', 'ServiceCategory', 'Service', 'Package',
  'Client', 'Appointment', 'Booking', 'BookingPayment', 'CashDrawer', 'DrawerMovement',
  'AccountMovement', 'CashTransfer', 'InventoryBatch', 'StockMovement', 'SupplierLedger',
  'Purchase', 'SupplierPayment', 'SupplierReturn', 'StockSettlement', 'Invoice',
  'InvoicePayment', 'CommissionEvent', 'InvoiceRefund', 'Expense', 'Settlement',
  'CashVarianceAdjustment', 'AttendanceRecord', 'LeaveRecord', 'BranchHoliday',
  'OvertimeRecord', 'PayrollRun', 'PayrollPayment', 'StaffAllowance', 'PayrollAdjustment',
  'SalaryAdvance', 'CommissionRun', 'CommissionPayment', 'TipReceipt', 'TipAllocation',
  'TipPayout', 'Device', 'DeviceLog',
];

export async function verifyStep2Integrity(prismaClient) {
  const prisma = prismaClient || new PrismaClient();
  const shouldDisconnect = !prismaClient;
  try {
    const tenants = await prisma.$queryRawUnsafe('SELECT id, name, slug, status, "isActive" FROM "Tenant" ORDER BY "createdAt" ASC');
    const entitlements = await prisma.$queryRawUnsafe('SELECT id, "tenantId", "planCode", "subscriptionStatus", "maxBranches", "maxUsers", "maxStaff" FROM "TenantEntitlement"');

    const nullCounts = {};
    const tableTotals = {};
    const orphanTenantRefs = {};

    for (const table of TENANT_OWNED_TABLES) {
      const [tot] = await prisma.$queryRawUnsafe(`SELECT COUNT(*)::int AS c FROM "${table}"`);
      const [nul] = await prisma.$queryRawUnsafe(`SELECT COUNT(*)::int AS c FROM "${table}" WHERE "tenantId" IS NULL`);
      const [orph] = await prisma.$queryRawUnsafe(
        `SELECT COUNT(*)::int AS c FROM "${table}" r LEFT JOIN "Tenant" t ON t.id = r."tenantId" WHERE r."tenantId" IS NOT NULL AND t.id IS NULL`,
      );
      tableTotals[table] = tot.c;
      if (nul.c > 0) nullCounts[table] = nul.c;
      if (orph.c > 0) orphanTenantRefs[table] = orph.c;
    }

    // Verify child -> parent FK tenant alignment
    const [mismatchBookingPayments] = await prisma.$queryRawUnsafe(
      'SELECT COUNT(*)::int AS c FROM "BookingPayment" bp JOIN "Booking" b ON b.id = bp."bookingId" WHERE bp."tenantId" IS DISTINCT FROM b."tenantId"',
    );
    const [mismatchRefunds] = await prisma.$queryRawUnsafe(
      'SELECT COUNT(*)::int AS c FROM "InvoiceRefund" r JOIN "Invoice" i ON i.id = r."invoiceId" WHERE r."tenantId" IS DISTINCT FROM i."tenantId"',
    );
    const [mismatchInvoicePayments] = await prisma.$queryRawUnsafe(
      'SELECT COUNT(*)::int AS c FROM "InvoicePayment" p JOIN "Invoice" i ON i.id = p."invoiceId" WHERE p."tenantId" IS DISTINCT FROM i."tenantId"',
    );

    // Check duplicates across tenant-scoped keys
    const duplicateChecks = {};
    const dupQueries = {
      Branch_code: 'SELECT "tenantId", code, COUNT(*)::int AS c FROM "Branch" GROUP BY "tenantId", code HAVING COUNT(*) > 1',
      User_email: 'SELECT "tenantId", email, COUNT(*)::int AS c FROM "User" GROUP BY "tenantId", email HAVING COUNT(*) > 1',
      InventoryItem_sku: 'SELECT "tenantId", sku, COUNT(*)::int AS c FROM "InventoryItem" GROUP BY "tenantId", sku HAVING COUNT(*) > 1',
      Supplier_code: 'SELECT "tenantId", "supplierCode", COUNT(*)::int AS c FROM "Supplier" GROUP BY "tenantId", "supplierCode" HAVING COUNT(*) > 1',
      Invoice_number: 'SELECT "tenantId", "invoiceNumber", COUNT(*)::int AS c FROM "Invoice" GROUP BY "tenantId", "invoiceNumber" HAVING COUNT(*) > 1',
      Booking_number: 'SELECT "tenantId", "bookingNumber", COUNT(*)::int AS c FROM "Booking" GROUP BY "tenantId", "bookingNumber" HAVING COUNT(*) > 1',
      BookingPayment_receipt: 'SELECT "tenantId", "receiptNumber", COUNT(*)::int AS c FROM "BookingPayment" GROUP BY "tenantId", "receiptNumber" HAVING COUNT(*) > 1',
      Appointment_number: 'SELECT "tenantId", "appointmentNumber", COUNT(*)::int AS c FROM "Appointment" GROUP BY "tenantId", "appointmentNumber" HAVING COUNT(*) > 1',
    };
    for (const [k, sql] of Object.entries(dupQueries)) {
      const rows = await prisma.$queryRawUnsafe(sql);
      if (rows.length > 0) duplicateChecks[k] = rows;
    }

    const fin = await prisma.$queryRawUnsafe(`
      SELECT
        (SELECT COALESCE(SUM(total),0)::text FROM "Invoice") AS inv_total,
        (SELECT COALESCE(SUM("netSales"),0)::text FROM "Invoice") AS inv_net,
        (SELECT COALESCE(SUM(tax),0)::text FROM "Invoice") AS inv_tax,
        (SELECT COALESCE(SUM(tip),0)::text FROM "Invoice") AS inv_tip,
        (SELECT COALESCE(SUM("amountPaid"),0)::text FROM "Invoice") AS inv_paid,
        (SELECT COALESCE(SUM("amountDue"),0)::text FROM "Invoice") AS inv_due,
        (SELECT COALESCE(SUM(amount),0)::text FROM "InvoicePayment" WHERE "reversedAt" IS NULL) AS inv_pay_active,
        (SELECT COALESCE(SUM("cashOut"),0)::text FROM "InvoiceRefund") AS inv_refund_cashout,
        (SELECT COALESCE(SUM("totalAmount"),0)::text FROM "Booking") AS bkg_total,
        (SELECT COALESCE(SUM(CASE WHEN "isRefund" THEN -amount ELSE amount END),0)::text FROM "BookingPayment") AS bkg_net_pay,
        (SELECT COALESCE(SUM(CASE WHEN direction='IN' THEN amount ELSE -amount END),0)::text FROM "DrawerMovement") AS drawer_net,
        (SELECT COALESCE(SUM(CASE WHEN direction='IN' THEN amount ELSE -amount END),0)::text FROM "AccountMovement") AS account_net,
        (SELECT COALESCE(SUM("openingBalance"),0)::text FROM "PaymentAccount") AS account_opening,
        (SELECT COALESCE(SUM("remainingQuantity"),0)::text FROM "InventoryBatch") AS batch_rem_qty,
        (SELECT COALESCE(SUM(CASE WHEN direction='IN' THEN quantity ELSE -quantity END),0)::text FROM "StockMovement") AS stock_net_qty,
        (SELECT COALESCE(SUM(credit - debit),0)::text FROM "SupplierLedger") AS supplier_net_payable,
        (SELECT COALESCE(SUM(amount),0)::text FROM "Expense" WHERE status='POSTED') AS expense_posted,
        (SELECT COALESCE(SUM("netPayable"),0)::text FROM "Payslip") AS payslip_net,
        (SELECT COALESCE(SUM(amount),0)::text FROM "PayrollPayment" WHERE status='COMPLETED') AS payroll_paid,
        (SELECT COALESCE(SUM(CASE WHEN type='EARN' THEN amount ELSE -amount END),0)::text FROM "CommissionEvent") AS comm_net,
        (SELECT COALESCE(SUM(amount),0)::text FROM "CommissionPayment" WHERE status='COMPLETED') AS comm_paid,
        (SELECT COALESCE(SUM("collectedAmount"),0)::text FROM "TipReceipt") AS tip_collected,
        (SELECT COALESCE(SUM(amount),0)::text FROM "TipPayout" WHERE status='COMPLETED') AS tip_paid
    `);

    return {
      tenants,
      entitlements,
      tablesChecked: TENANT_OWNED_TABLES.length,
      tableTotals,
      nullCounts,
      orphanTenantRefs,
      crossTenantMismatches: {
        bookingPayments: mismatchBookingPayments.c,
        invoiceRefunds: mismatchRefunds.c,
        invoicePayments: mismatchInvoicePayments.c,
      },
      duplicateChecks,
      financialTotals: fin[0],
    };
  } finally {
    if (shouldDisconnect) await prisma.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = await verifyStep2Integrity();
  console.log(JSON.stringify(out, null, 2));
}
