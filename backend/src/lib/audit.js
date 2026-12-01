// src/lib/audit.js
// Writes an AuditEvent inside the current Prisma transaction.
// Always call this INSIDE the same transaction as the business write.

import { redactSecrets } from './redactSecrets.js';
import { getCurrentTenantId } from './tenantContext.js';
import { forbidden } from './AppError.js';

export const auditLog = async (tx, opts) => {
  const tenantId = opts.tenantId ?? getCurrentTenantId() ?? null;
  if (!tenantId) throw forbidden('TENANT_REQUIRED', 'Audit attribution requires a salon context.');
  await tx.auditEvent.create({
    data: {
      tenantId,
      userId:   opts.userId,
      userName: opts.userName,
      action:   opts.action,
      entity:   opts.entity,
      entityId: opts.entityId ?? null,
      branchId: opts.branchId ?? null,
      before:   redactSecrets(opts.before) ?? undefined,
      after:    redactSecrets(opts.after) ?? undefined,
    },
  });
};
