// src/lib/scope.js
// Centralized fail-closed tenant + branch scope helpers shared by every module service.

import { forbidden, badRequest, notFound } from './AppError.js';
import { getCurrentTenantId } from './tenantContext.js';

export const isSuperAdmin = (user) => user.role === 'SUPER_ADMIN';

/**
 * Authoritatively resolve active tenantId from authenticated actor (or ALS context fallback).
 * Never trusts client-supplied tenantId values.
 */
export const requireTenantId = (actor) => {
  if (actor?.tenantId && getCurrentTenantId() && actor.tenantId !== getCurrentTenantId()) throw forbidden('TENANT_FORBIDDEN', 'Invalid salon context.');
  const tid = actor?.tenantId || getCurrentTenantId();
  if (!tid) throw forbidden('TENANT_REQUIRED', 'Access Denied: Valid salon tenant context is required.');
  return tid;
};

/** Prisma `where` fragment requiring records to belong to actor's tenant. */
export const tenantWhere = (actor, extra = {}) => ({
  ...extra,
  tenantId: requireTenantId(actor),
});

/** Throw 403 if target record does not belong to actor's tenant. */
export const assertTenantAccess = (actor, targetTenantId, message = 'Access Denied: Cannot access records belonging to another salon.') => {
  const actorTenantId = requireTenantId(actor);
  if (!targetTenantId || targetTenantId !== actorTenantId) {
    throw forbidden('TENANT_FORBIDDEN', message);
  }
};

/** Verify both tenant ownership AND branch authorization for an entity record. */
export const assertRecordScope = (actor, record, message = 'Access Denied: Cannot access records from another branch.') => {
  // Older migrated services pass (record, tenantId, entityLabel).
  if (typeof record === 'string') {
    const row = actor;
    const tenantId = requireTenantId({ tenantId: record });
    if (!row) throw notFound('NOT_FOUND', 'Record not found.');
    assertTenantAccess({ tenantId }, row.tenantId);
    return row;
  }
  if (!record) throw notFound('NOT_FOUND', 'Record not found.');
  assertTenantAccess(actor, record.tenantId);
  assertBranchAccess(actor, record.branchId, message);
  return record;
};

/** Async DB verification that a requested branch belongs to actor's tenant and exists. */
export const assertBranchInTenant = async (tx, actor, branchId, { requireActive = false } = {}) => {
  if (typeof actor === 'string') {
    const requestedBranchId = actor;
    actor = { tenantId: branchId };
    branchId = requestedBranchId;
  }
  const tenantId = requireTenantId(actor);
  const branch = await tx.branch.findUnique({ where: { id: branchId } });
  if (!branch) throw notFound('BRANCH_NOT_FOUND', `Branch '${branchId}' not found.`);
  assertTenantAccess(actor, branch.tenantId, 'Access Denied: Branch belongs to another salon.');
  if (requireActive && !branch.isActive) {
    throw badRequest('BRANCH_INACTIVE', `Branch '${branchId}' is invalid or deactivated.`);
  }
  return branch;
};

export const assertInvoiceAccess = (actor, invoice) => {
  assertRecordScope(actor, invoice);
  if (actor.role === 'SUPER_ADMIN' || actor.role === 'ADMIN') return;
  if (actor.role !== 'ACCOUNTANT' || !actor.id || invoice.processedByUserId !== actor.id) {
    throw forbidden('INVOICE_FORBIDDEN', 'Access Denied: You can only access your own sales.');
  }
};

/**
 * Resolve which branch a read query should be filtered by.
 * Non-super users are always locked to their own branch inside their tenant.
 * SUPER_ADMIN operates across all branches of THEIR OWN tenant only (`null` = all tenant branches).
 * @returns {string|null} branchId, or null meaning "all branches of actor's tenant"
 */
export const resolveReadBranch = (user, requested) => {
  requireTenantId(user);
  if (!isSuperAdmin(user)) {
    if (!user.branchId) throw forbidden('BRANCH_REQUIRED', 'A branch assignment is required to access records.');
    if (requested && requested !== 'ALL' && requested !== user.branchId) {
      // Preserve existing behavior where non-super users read their own branch, unless strict mode needed;
      // branch access checks reject cross-branch ID lookups on single entities.
      return user.branchId;
    }
    return user.branchId;
  }
  if (!requested || requested === 'ALL') return null;
  return requested;
};

/** Prisma `where` fragment for a tenant- + branch-scoped read (fail-closed: always includes tenantId). */
export const branchWhere = (user, requested) => {
  const tenantId = requireTenantId(user);
  const b = resolveReadBranch(user, requested);
  return b ? { tenantId, branchId: b } : { tenantId };
};

/** Throw 403 if the user may not touch records of `branchId` (within their tenant). */
export const assertBranchAccess = (user, branchId, message = 'Access Denied: Cannot access records from another branch.') => {
  requireTenantId(user);
  if (isSuperAdmin(user)) return;
  if (!branchId || branchId !== user.branchId) throw forbidden('BRANCH_FORBIDDEN', message);
};

/**
 * Resolve the branch a mutation targets.
 * Non-super users always write to their own branch (naming another branch is a 403);
 * SUPER_ADMIN must name an explicit branch within their own tenant.
 */
export const resolveWriteBranch = (user, requested, message = 'Access Denied: Cannot modify records of another branch.') => {
  requireTenantId(user);
  if (!isSuperAdmin(user)) {
    if (requested && requested !== 'ALL' && requested !== user.branchId) throw forbidden('BRANCH_FORBIDDEN', message);
    return user.branchId;
  }
  if (!requested || requested === 'ALL') {
    throw badRequest('BRANCH_REQUIRED', 'Please select a specific branch for this operation.');
  }
  return requested;
};
