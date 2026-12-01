import { conflict, forbidden } from './AppError.js';
import { getCurrentTenantId } from './tenantContext.js';

const resolveTenantId = (actor, explicitTenantId) => {
  const tenantId = explicitTenantId || actor?.tenantId || getCurrentTenantId();
  if (!tenantId) throw forbidden('Tenant context is required for this operation.');
  return tenantId;
};

// Use the same branch lock as payroll, commission and POS refunds.
export const lockStaffPayBranch = (tx, branchId, tenantId = getCurrentTenantId()) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`commission:${tenantId || 'default'}:${branchId}`}::text))`;

export const assertPayrollPeriodOpen = async (tx, staffId, startDate, endDate = startDate) => {
  const slips = await tx.payslip.findMany({ where: { staffId, run: { month: { gte: startDate.slice(0, 7), lte: endDate.slice(0, 7) }, status: { notIn: ['DRAFT', 'CANCELLED'] } } }, include: { run: true } });
  for (const slip of slips) {
    const { run, snapshot } = slip;
    const from = snapshot?.startDate || run.policySnapshot?.startDate || `${run.month}-01`;
    const [year, month] = run.month.split('-').map(Number);
    const to = snapshot?.endDate || run.policySnapshot?.endDate || `${run.month}-${new Date(Date.UTC(year, month, 0)).getUTCDate()}`;
    if (from <= endDate && to >= startDate) throw conflict('PAYROLL_PERIOD_LOCKED', 'This period is included in finalized payroll. Reverse payments and cancel that payroll before changing its HR inputs.');
  }
};

// Persist the successful response in the money transaction, before an HTTP retry can arrive.
export const replayMoneyRequest = async (tx, actor, rawKey, route) => {
  if (!rawKey) return null;
  const tenantId = resolveTenantId(actor);
  const key = `${tenantId}:${actor.id}:${rawKey}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`request:${key}`}::text))`;
  const saved = await tx.idempotencyKey.findUnique({ where: { key } });
  if (saved && (saved.route !== route || (saved.tenantId && saved.tenantId !== tenantId))) {
    throw conflict('IDEMPOTENCY_CONFLICT', 'This request key was already used for a different operation.');
  }
  return saved ? JSON.parse(saved.responseJson).data : null;
};

export const saveMoneyResponse = async (tx, actor, rawKey, route, data) => {
  if (rawKey) {
    const tenantId = resolveTenantId(actor);
    await tx.idempotencyKey.create({
      data: { key: `${tenantId}:${actor.id}:${rawKey}`, tenantId, userId: actor.id, route, statusCode: 201, responseJson: JSON.stringify({ data }) },
    });
  }
  return data;
};
