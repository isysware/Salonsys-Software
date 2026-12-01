import { randomUUID } from 'crypto';
import { getCurrentTenantId } from './tenantContext.js';
import { forbidden } from './AppError.js';

// Human-readable business references are scoped strictly per tenantId, never across tenants.
// Allocate in the posting transaction; UUIDs and existing references stay intact.
const sources = {
  BKG: ['booking', 'bookingNumber'], BPR: ['bookingPayment', 'receiptNumber'],
  INV: ['invoice', 'invoiceNumber'], RCP: ['invoicePayment', 'receiptNumber'],
  SVR: ['service', 'code'], PKG: ['package', 'code'], BR: ['branch', 'code'],
  EMP: ['staff', 'employeeCode'], SKU: ['inventoryItem', 'sku'], SUP: ['supplier', 'supplierCode'],
  APT: ['appointment', 'appointmentNumber'], DFT: ['expense', 'voucherNumber'],
  EXP: ['expense', 'voucherNumber'], REV: ['expense', 'voucherNumber'],
  SET: ['settlement', 'settlementNumber'], CVA: ['cashVarianceAdjustment', 'adjustmentNumber'],
  LV: ['leaveRecord', 'leaveNumber'], OT: ['overtimeRecord', 'overtimeNumber'],
  PAY: ['payrollRun', 'payrollNumber'], PS: ['payslip', 'payslipNumber'],
  PAYMT: ['payrollPayment', 'paymentNumber'], ADV: ['salaryAdvance', 'advanceNumber'],
  COM: ['commissionRun', 'commissionNumber'], CS: ['commissionStatement', 'statementNumber'],
  COMPAY: ['commissionPayment', 'paymentNumber'], TR: ['tipReceipt', 'receiptNumber'],
  TA: ['tipAllocation', 'allocationNumber'], TP: ['tipPayout', 'payoutNumber'],
  SP: ['supplierPayment', 'paymentNumber'], PO: ['purchase', 'purchaseNumber'],
  PR: ['supplierReturn', 'returnNumber'], ST: ['stockSettlement', 'settlementNumber'],
  SM: ['stockMovement', 'movementNumber'], CXF: ['cashTransfer', 'transferNumber'],
  BAT: ['inventoryBatch', 'batchNumber'],
};

// Child tables inherit tenantId via parent relation (run.tenantId) rather than a direct column.
const CHILD_PARENT_FILTER = {
  payslip: (tenantId) => ({ run: { tenantId } }),
  commissionStatement: (tenantId) => ({ run: { tenantId } }),
};

export const nextSequence = async (tx, _branchCode, prefix, _year, pad = 4, explicitTenantId) => {
  const tenantId = explicitTenantId || getCurrentTenantId();
  if (!tenantId) throw forbidden('TENANT_REQUIRED', 'Tenant context is required for document sequence generation.');

  const rawKey = prefix.toUpperCase();
  const key = ['SRV', 'SVR'].includes(rawKey) ? 'SVR' : rawKey;
  if (!/^[A-Z0-9]+$/.test(key)) throw new Error('Invalid reference prefix');
  const label = key === 'SVR' ? 'Svr' : key;
  const source = sources[key] || (/^EMP\d*$/i.test(key) ? sources.EMP : undefined);
  let existingMax = 0;
  if (source) {
    const [model, field] = source;
    const scopeFilter = CHILD_PARENT_FILTER[model] ? CHILD_PARENT_FILTER[model](tenantId) : { tenantId };
    const records = await tx[model].findMany({
      where: { ...scopeFilter, [field]: { startsWith: `${label}-`, mode: 'insensitive' } },
      select: { [field]: true },
    });
    const pattern = new RegExp(`^${label}-(\\d+)$`, 'i');
    for (const record of records) {
      const match = record[field]?.match(pattern);
      if (match) existingMax = Math.max(existingMax, Number(match[1]));
    }
  }
  const start = existingMax + 1;
  const seqId = randomUUID();
  const rows = await tx.$queryRaw`
    INSERT INTO "Sequence" (id, "tenantId", "branchCode", prefix, year, "lastValue")
    VALUES (${seqId}, ${tenantId}, 'GLOBAL', ${key}, 0, ${start})
    ON CONFLICT ("tenantId", "branchCode", prefix, year)
    DO UPDATE SET "lastValue" = GREATEST("Sequence"."lastValue" + 1, ${start})
    RETURNING "lastValue"
  `;
  return `${label}-${String(rows[0].lastValue).padStart(Math.max(4, pad), '0')}`;
};

export const nextPeriodSequence = (tx, branchCode, prefix, _period, pad = 4, explicitTenantId) =>
  nextSequence(tx, branchCode, prefix, undefined, pad, explicitTenantId);
