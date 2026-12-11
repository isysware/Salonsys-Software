// src/middleware/authenticate.js
// Verifies the Bearer JWT and attaches req.user.
// Session eligibility (inactive user/branch, revoked staff portal) is re-checked on every request.

import jwt         from 'jsonwebtoken';
import { env }     from '../config/env.js';
import prisma      from '../config/prisma.js';
import { AppError } from '../lib/AppError.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { runWithTenantContext, runWithoutTenantScope } from '../lib/tenantContext.js';
import { sessionBlockReason, resolveRequestedTenant } from '../modules/auth/auth.service.js';
import { assertFeatureEnabled, assertSubscriptionMutationAllowed } from '../lib/entitlement.js';

const featureForPath = (path = '') => {
  const normalized = path.toLowerCase();
  const rules = [
    [/\/(pos|invoices?)(\/|$)/, 'pos'],
    [/\/(services|services-packages|catalogue)(\/|$)/, 'services'],
    [/\/packages(\/|$)/, 'packages'],
    [/\/bookings(\/|$)/, 'bookings'],
    [/\/(clients|crm)(\/|$)/, 'clients'],
    [/\/(appointments|calendar)(\/|$)/, 'appointments'],
    [/\/(cash-drawers?|cash-transfers?|account-statements|custody|settlements)(\/|$)/, 'cash'],
    [/\/(expenses|expense-categories)(\/|$)/, 'expenses'],
    [/\/(attendance|leaves|holidays|overtime)(\/|$)/, 'attendance'],
    [/\/(payroll|commission)(\/|$)/, 'payroll'],
    [/\/(tips)(\/|$)/, 'tips'],
    [/\/(inventory|suppliers|purchases|supplier-returns|stock-movements|stock-settlements)(\/|$)/, 'inventory'],
    [/\/(reports|dashboard)(\/|$)/, 'reports_basic'],
    [/\/(devices|device-settings)(\/|$)/, 'biometrics'],
  ];
  return rules.find(([pattern]) => pattern.test(normalized))?.[1] || null;
};

export const authenticate = asyncHandler(async (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    throw new AppError(401, 'MISSING_TOKEN', 'Authentication token required');
  }

  let payload;
  try {
    payload = jwt.verify(header.slice(7), env.jwtAccessSecret);
  } catch (err) {
    const msg = err.name === 'TokenExpiredError' ? 'Token expired' : 'Invalid token';
    throw new AppError(401, 'INVALID_TOKEN', msg);
  }

  if (!payload?.sub || !payload?.tenantId) {
    throw new AppError(401, 'INVALID_TOKEN', 'Authentication token is missing tenant context.');
  }

  const user = await runWithoutTenantScope(() =>
    prisma.user.findUnique({
      where: { id: payload.sub },
      include: {
        tenant: {
          select: {
            id: true,
            name: true,
            slug: true,
            status: true,
            isActive: true,
            entitlement: { select: { subscriptionStatus: true, enabledFeatures: true } },
          },
        },
        branch: { select: { tenantId: true, name: true, isActive: true } },
        staff:  { select: { tenantId: true, name: true, isActive: true, hasPortalAccess: true, branchId: true } },
      },
    })
  );

  if (!user || user.tenantId !== payload.tenantId) {
    throw new AppError(401, 'INVALID_TOKEN', 'Session tenant context is no longer valid.');
  }

  const blocked = sessionBlockReason(user);
  if (blocked) throw new AppError(401, 'USER_INACTIVE', blocked);
  assertFeatureEnabled(user.tenant?.entitlement, featureForPath(`${req.baseUrl || ''}${req.path || ''}`));
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) assertSubscriptionMutationAllowed(user.tenant?.entitlement);
  const hostContext = await runWithoutTenantScope(() => resolveRequestedTenant({ host: req.headers.host }));
  if (hostContext.requested && hostContext.tenant?.id !== user.tenantId) throw new AppError(403, 'TENANT_FORBIDDEN', 'Invalid salon session context.');

  // Never trust a client-supplied tenantId or tenantSlug that conflicts with the authenticated tenant.
  const suppliedTenantIds = [req.headers['x-tenant-id'], req.query?.tenantId, req.body?.tenantId].filter(Boolean);
  if (suppliedTenantIds.some(id => String(id) !== user.tenantId)) {
    throw new AppError(403, 'TENANT_FORBIDDEN', 'Cross-tenant access denied.');
  }
  const suppliedTenantSlug = req.headers['x-tenant-slug'] || req.query?.tenantSlug;
  if (suppliedTenantSlug && user.tenant?.slug && String(suppliedTenantSlug).trim().toLowerCase() !== user.tenant.slug) {
    throw new AppError(403, 'TENANT_FORBIDDEN', 'Requested salon workspace does not match authenticated session.');
  }

  req.user = {
    id:         user.id,
    tenantId:   user.tenantId,
    tenantSlug: user.tenant?.slug,
    tenantName: user.tenant?.name,
    name:       user.name,
    email:      user.email,
    role:       user.role,
    branchId:   user.branchId,
    staffId:    user.staffId,
  };
  req.tenantId = user.tenantId;

  return runWithTenantContext(
    {
      tenantId:   user.tenantId,
      tenantSlug: user.tenant?.slug,
      userId:     user.id,
      role:       user.role,
      branchId:   user.branchId,
    },
    () => next()
  );
});
