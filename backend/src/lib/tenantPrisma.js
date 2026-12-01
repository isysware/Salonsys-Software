import { Prisma } from '@prisma/client';
import { getTenantContext } from './tenantContext.js';
import { forbidden } from './AppError.js';
import { TENANT_OWNED_MODELS, PARENT_TENANT_RELATIONS } from './tenantModels.js';
import { invalidateTenantCache } from './tenantCache.js';

const models = Object.fromEntries(Prisma.dmmf.datamodel.models.map(m => [m.name, m]));
const delegates = Object.fromEntries(Object.keys(models).map(n => [n[0].toLowerCase() + n.slice(1), n]));
const delegate = n => n[0].toLowerCase() + n.slice(1);
const deny = () => { throw forbidden('INVALID_REFERENCE', 'Record unavailable in this salon workspace.'); };
const arr = v => Array.isArray(v) ? v : [v];
const writes = new Set(['create', 'createMany', 'update', 'updateMany', 'upsert', 'delete', 'deleteMany']);
export function modelScope(model, tenantId) {
  if (TENANT_OWNED_MODELS.has(model) || model === 'TenantEntitlement') return { tenantId };
  if (model === 'Tenant') return { id: tenantId };
  if (PARENT_TENANT_RELATIONS[model]) return PARENT_TENANT_RELATIONS[model](tenantId);
  deny();
}
const scopedWhere = (model, where, tid) => ({ ...where, AND: [modelScope(model, tid), ...(where?.AND ? arr(where.AND) : [])] });

// Scalar references without Prisma relations still require authoritative ownership.
export const references = {
  branchId: 'Branch', staffId: 'Staff', assignedStaffId: 'Staff', directStaffId: 'Staff',
  clientId: 'Client', supplierId: 'Supplier', batchId: 'InventoryBatch', serviceId: 'Service',
  specificTaxRuleId: 'TaxRule', defaultTaxRuleId: 'TaxRule', assignedAdminId: 'User',
  accountId: 'PaymentAccount', paymentAccountId: 'PaymentAccount', onlineAccountId: 'PaymentAccount',
  drawerId: 'CashDrawer', cashDrawerId: 'CashDrawer', fromDrawerId: 'CashDrawer', toDrawerId: 'CashDrawer',
  paidFromDrawerId: 'CashDrawer', receivingDrawerId: 'CashDrawer', successorDrawerId: 'CashDrawer',
  destinationVaultId: 'CashDrawer', reversalReceivingDrawerId: 'CashDrawer',
  invoiceId: 'Invoice', linkedInvoiceId: 'Invoice', appointmentId: 'Appointment', bookingId: 'Booking',
  purchaseId: 'Purchase', payrollRunId: 'PayrollRun', consumedByRunId: 'CommissionRun',
  payslipId: 'Payslip', payrollPayslipId: 'Payslip', payrollPaymentId: 'PayrollPayment',
  statementId: 'CommissionStatement', leaveId: 'LeaveRecord', receiptId: 'TipReceipt',
  allocationId: 'TipAllocation', varianceAdjustmentRecordId: 'CashVarianceAdjustment',
};
async function owned(db, target, where, tid) {
  const row = await db[delegate(target)].findFirst({ where: scopedWhere(target, where, tid) });
  if (!row) deny();
  return row;
}

async function writeData(db, model, input, tid, creating, parentModel) {
  if (!input) return input;
  const data = { ...input };
  if ('tenantId' in data && data.tenantId !== tid) deny();
  if (creating && TENANT_OWNED_MODELS.has(model)) data.tenantId = tid;
  const meta = models[model];
  const ref = { ...references };
  for (const f of meta.fields) {
    if (f.kind === 'object' && f.relationFromFields?.length === 1 && f.type !== 'Tenant') ref[f.relationFromFields[0]] = f.type;
  }
  if (model === 'Service') ref.categoryId = 'ServiceCategory';
  if (['InventoryBatch', 'StockMovement', 'PurchaseLine', 'SupplierReturnLine', 'StockSettlementLine'].includes(model)) ref.itemId = 'InventoryItem';
  if (['InvoiceLine', 'AppointmentItem', 'BookingItem'].includes(model)) {
    ref.itemId = { SERVICE: 'Service', PACKAGE: 'Package', PRODUCT: 'InventoryItem', RETAIL_PRODUCT: 'InventoryItem' }[data.type];
  }
  if (model === 'TipReceipt') ref.paymentId = 'InvoicePayment';
  for (const [key, value] of Object.entries(data)) {
    const field = meta.fields.find(f => f.name === key);
    if (!field || field.kind === 'object' || key === 'tenantId') continue;
    const target = ref[key] || (/UserId$/.test(key) || /^(userId|createdById|updatedById|confirmedById|cancelledById|paidById|reversedById|approvedById)$/.test(key) ? 'User' : null);
    const id = value && typeof value === 'object' && 'set' in value ? value.set : value;
    if (target && id) {
      if (key === 'staffId' && id === 'house' && ['InvoiceLine', 'InvoiceLineComponent'].includes(model)) continue;
      if (key === 'branchId' && id === 'ALL' && model === 'Supplier') continue;
      // Historical audit attribution may retain a deleted branch; it is never an operational target.
      if (model === 'AuditEvent' && key === 'branchId') continue;
      const row = await owned(db, target, { id }, tid);
      if (key === 'branchId' && creating && row.isActive === false) deny();
    }
    if (key === 'branchAvailability') for (const id of arr(value)) if (id !== 'ALL') await owned(db, 'Branch', { id }, tid);
  }
  for (const f of meta.fields.filter(f => f.kind === 'object' && data[f.name])) {
    if (f.type === 'Tenant') deny();
    const nested = { ...data[f.name] };
    for (const op of Object.keys(nested)) {
      if (op === 'create') nested[op] = await Promise.all(arr(nested[op]).map(row => writeData(db, f.type, row, tid, true, model)));
      else if (op === 'createMany') nested[op] = { ...nested[op], data: await Promise.all(arr(nested[op].data).map(row => writeData(db, f.type, row, tid, true, model))) };
      else if (['connect', 'set', 'disconnect'].includes(op)) {
        if (typeof nested[op] === 'boolean') continue;
        for (const where of arr(nested[op])) await owned(db, f.type, where, tid);
      } else deny(); // Additional nested mutations require an explicit scoped implementation.
    }
    data[f.name] = nested;
  }
  return data;
}

// Includes traverse the same ownership boundary as top-level reads (including child collections).
function readRelations(model, args, tid) {
  const out = { ...args };
  for (const kind of ['include', 'select']) {
    if (!out[kind]) continue;
    out[kind] = { ...out[kind] };
    for (const f of models[model].fields.filter(f => f.kind === 'object' && out[kind][f.name])) {
      let nested = out[kind][f.name] === true ? {} : out[kind][f.name];
      nested = readRelations(f.type, nested, tid);
      if (f.isList) nested.where = scopedWhere(f.type, nested.where, tid);
      out[kind][f.name] = nested;
    }
  }
  return out;
}

export function scopedClient(db, inTransaction = false) {
  return new Proxy(db, { get(target, key) {
    if (key === '$transaction') return (work, options) => {
      if (typeof work !== 'function') throw new Error('Use a callback transaction for tenant operations');
      return target.$transaction(tx => work(scopedClient(tx, true)), options).then(result => {
        invalidateTenantCache(getTenantContext()?.tenantId);
        return result;
      });
    };
    const model = delegates[key];
    if (!model) {
      const value = target[key];
      if (['$queryRaw', '$executeRaw', '$queryRawUnsafe', '$executeRawUnsafe'].includes(key)) return (...args) => {
        const sql = typeof args[0] === 'string' ? args[0] : args[0]?.join?.('?') || args[0]?.sql || '';
        if (/^SELECT 1\s*$/i.test(sql.trim())) return value.apply(target, args);
        const ctx = getTenantContext();
        if (!ctx?.tenantId || ctx.bypassTenantCheck) throw forbidden('TENANT_REQUIRED', 'Scoped SQL context required.');
        if (!sql.includes('pg_advisory_xact_lock') && (!sql.includes('"tenantId"') || !args.slice(1).includes(ctx.tenantId))) deny();
        return value.apply(target, args);
      };
      return typeof value === 'function' ? value.bind(target) : value;
    }
    return new Proxy(target[key], { get(d, operation) {
      if (typeof d[operation] !== 'function') return d[operation];
      return async (args = {}) => {
        const ctx = getTenantContext();
        if (ctx?.bypassTenantCheck) return d[operation](args);
        if (!ctx?.tenantId) throw forbidden('TENANT_REQUIRED', 'Authenticated salon context required.');
        const tid = ctx.tenantId;
        if (writes.has(operation) && ['Tenant', 'TenantEntitlement'].includes(model)) deny();
        if (writes.has(operation) && !inTransaction) return target.$transaction(tx => scopedClient(tx, true)[key][operation](args));
        let next = readRelations(model, args, tid);
        if (!['create', 'createMany'].includes(operation)) next.where = scopedWhere(model, args.where, tid);
        if (operation === 'createMany') next.data = await Promise.all(arr(args.data).map(row => writeData(target, model, row, tid, true)));
        else if (['create', 'update', 'updateMany'].includes(operation)) next.data = await writeData(target, model, args.data, tid, operation === 'create');
        else if (operation === 'upsert') {
          next.create = await writeData(target, model, args.create, tid, true);
          next.update = await writeData(target, model, args.update, tid, false);
        }
        const result = await d[operation](next);
        if (writes.has(operation)) invalidateTenantCache(tid);
        return result;
      };
    } });
  } });
}
