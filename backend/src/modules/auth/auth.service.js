// src/modules/auth/auth.service.js
// All authentication business logic — credential checks, session eligibility, token rotation.

import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import prisma, { basePrisma } from '../../config/prisma.js';
import { env } from '../../config/env.js';
import { runWithoutTenantScope } from '../../lib/tenantContext.js';
import { auditLog } from '../../lib/audit.js';
import { unauthorized, forbidden, badRequest } from '../../lib/AppError.js';

const BCRYPT_ROUNDS = 12;
const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const BLOCKED_TENANT_STATUSES = new Set(['SUSPENDED', 'CANCELLED']);
const BLOCKED_SUBSCRIPTION_STATUSES = new Set(['SUSPENDED', 'CANCELLED', 'EXPIRED']);

const PORTAL_NAMES = {
  SUPER_ADMIN: 'Super Administrator',
  ADMIN: 'Branch Administrator',
  ACCOUNTANT: 'Sales and Billing',
  STAFF: 'Staff / Stylist',
};

// ── Token helpers ────────────────────────────────────────────────────────────

const signAccessToken = (user) =>
  jwt.sign(
    { sub: user.id, tenantId: user.tenantId, role: user.role, branchId: user.branchId, staffId: user.staffId },
    env.jwtAccessSecret,
    { expiresIn: env.jwtAccessExpires }
  );

// jti makes every refresh token unique even when two are issued in the same second.
const signRefreshToken = (userId, tenantId) =>
  jwt.sign({ sub: userId, tenantId, jti: crypto.randomUUID() }, env.jwtRefreshSecret, { expiresIn: env.jwtRefreshExpires });

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

export const REFRESH_COOKIE = 'refreshToken';
export const REFRESH_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: env.nodeEnv === 'production',
  sameSite: env.nodeEnv === 'production' ? 'none' : 'lax',
  maxAge: REFRESH_TTL_MS,
  path: '/',
};

const userInclude = {
  tenant: {
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
      isActive: true,
      customDomain: true,
      city: true,
      country: true,
      timezone: true,
      currency: true,
      logoUrl: true,
      brandPrimaryColor: true,
      suspensionReason: true,
      entitlement: {
        select: {
          planCode: true,
          planName: true,
          subscriptionStatus: true,
          maxBranches: true,
          maxUsers: true,
          maxStaff: true,
          enabledFeatures: true,
          entitlementMode: true,
          pageEntitlementKeys: true,
          registryVersion: true,
          syncVersion: true,
          trialEndsAt: true,
          subscriptionStartsAt: true,
          subscriptionEndsAt: true,
          graceEndsAt: true,
        },
      },
    },
  },
  branch: { select: { tenantId: true, name: true, isActive: true } },
  staff: true,
};

const toPublicTenantBranding = (tenant, entitlement, extra = {}) => ({
  resolved: Boolean(tenant),
  name: tenant?.name || 'SalonOS',
  slug: tenant?.slug || null,
  status: tenant?.status || 'ACTIVE',
  isActive: tenant ? Boolean(tenant.isActive) : true,
  subscriptionStatus: entitlement?.subscriptionStatus || null,
  city: tenant?.city || null,
  country: tenant?.country || null,
  logoUrl: tenant?.logoUrl || null,
  brandPrimaryColor: tenant?.brandPrimaryColor || null,
  suspensionReason: tenant?.suspensionReason || null,
  ...extra,
});

export const getPublicTenantContext = async ({ tenantSlug, host } = {}) => {
  return runWithoutTenantScope(async () => {
    const { requested, tenant } = await resolveRequestedTenant({ tenantSlug, host });
    if (requested && !tenant) {
      return toPublicTenantBranding(null, null, { notFound: true, slug: String(tenantSlug || '').trim().toLowerCase() || null });
    }
    if (tenant) {
      const full = await prisma.tenant.findUnique({
        where: { id: tenant.id },
        select: {
          name: true,
          slug: true,
          status: true,
          isActive: true,
          city: true,
          country: true,
          logoUrl: true,
          brandPrimaryColor: true,
          suspensionReason: true,
          entitlement: { select: { subscriptionStatus: true } },
        },
      });
      return toPublicTenantBranding(full, full?.entitlement);
    }

    const total = await prisma.tenant.count();
    if (total === 1) {
      const single = await prisma.tenant.findFirst({
        select: {
          name: true,
          slug: true,
          status: true,
          isActive: true,
          city: true,
          country: true,
          logoUrl: true,
          brandPrimaryColor: true,
          suspensionReason: true,
          entitlement: { select: { subscriptionStatus: true } },
        },
      });
      return toPublicTenantBranding(single, single?.entitlement, { defaultSingleTenant: true });
    }

    return toPublicTenantBranding(null, null);
  });
};

export const resolveRequestedTenant = async ({ tenantSlug, host }) => {
  if (tenantSlug) {
    const slug = String(tenantSlug).trim().toLowerCase();
    const tenant = await prisma.tenant.findUnique({ where: { slug } });
    return { requested: true, tenant };
  }
  const hostname = String(host || '').split(':')[0].trim().toLowerCase();
  if (!hostname || hostname === 'localhost' || hostname === '127.0.0.1' || hostname.startsWith('[')) {
    return { requested: false, tenant: null };
  }
  // The shared API hostname is not a tenant workspace. Authenticated API
  // requests must be authorized by the JWT tenant claim, not by the API host.
  if (env.operationalApiHost && hostname === env.operationalApiHost) {
    return { requested: false, tenant: null };
  }
  const byDomain = await prisma.tenant.findUnique({ where: { customDomain: hostname } });
  if (byDomain) return { requested: true, tenant: byDomain };
  const baseDomain = env.operationalBaseDomain;
  if (baseDomain && hostname.endsWith(`.${baseDomain}`)) {
    const prefix = hostname.slice(0, -(baseDomain.length + 1));
    if (prefix && !prefix.includes('.') && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(prefix)) {
      const bySlug = await prisma.tenant.findUnique({ where: { slug: prefix } });
      return { requested: true, tenant: bySlug };
    }
  }
  return { requested: false, tenant: null };
};

/**
 * Shared session-eligibility rules (used by login, refresh and every authenticated request).
 * Validates tenant status, subscription status, user status, branch ownership/status, and staff portal access.
 * @returns {string|null} error message, or null when the user may hold a session
 */
export const sessionBlockReason = (user) => {
  if (!user || !user.isActive) return 'Account is inactive or no longer exists.';
  if (!user.tenantId || !user.tenant) return 'Access Denied: Account is not assigned to a valid salon workspace.';
  if (!user.tenant.isActive || BLOCKED_TENANT_STATUSES.has(user.tenant.status)) {
    return `Access Denied: Salon workspace '${user.tenant.name}' is currently ${String(user.tenant.status || 'inactive').toLowerCase()}.`;
  }
  if (user.tenant.entitlement && BLOCKED_SUBSCRIPTION_STATUSES.has(user.tenant.entitlement.subscriptionStatus)) {
    return `Access Denied: Salon subscription for '${user.tenant.name}' is currently ${String(user.tenant.entitlement.subscriptionStatus).toLowerCase()}.`;
  }
  if (user.branch && user.branch.tenantId && user.branch.tenantId !== user.tenantId) {
    return 'Access Denied: Assigned branch does not belong to the user salon.';
  }
  if (user.role !== 'SUPER_ADMIN') {
    if (!user.branch) return 'Access Denied: The assigned salon branch does not exist.';
    if (!user.branch.isActive) return `Access Denied: Branch '${user.branch.name}' is currently deactivated.`;
  }
  if (user.role === 'STAFF') {
    const staff = user.staff;
    if (!staff) return 'Access Denied: Account is not linked to an employee profile.';
    if (staff.tenantId && staff.tenantId !== user.tenantId) return 'Access Denied: Employee profile does not belong to the user salon.';
    if (!staff.isActive) return `Access Denied: Employee '${staff.name}' is currently inactive.`;
    if (!staff.hasPortalAccess) return `Access Denied: Portal access has been revoked for employee '${staff.name}'.`;
    if (staff.branchId !== user.branchId) return 'Access Denied: Employee branch does not match login account branch.';
  }
  return null;
};

const issueRefreshToken = async (tx, user, res) => {
  const refreshToken = signRefreshToken(user.id, user.tenantId);
  await tx.refreshToken.create({
    data: { userId: user.id, tokenHash: hashToken(refreshToken), expiresAt: new Date(Date.now() + REFRESH_TTL_MS) },
  });
  res.cookie(REFRESH_COOKIE, refreshToken, REFRESH_COOKIE_OPTIONS);
};

// ── Auth Service ─────────────────────────────────────────────────────────────

/**
 * Login — validates credentials, tenant context, portal match and session eligibility, then issues tokens.
 * Identifier may be the email or the user id.
 */
export const login = async ({ identifier, password, portal, tenantSlug, host }, res) => {
  return runWithoutTenantScope(async () => {
    const { requested, tenant: requestedTenant } = await resolveRequestedTenant({ tenantSlug, host });
    const user = await prisma.user.findFirst({
      where: { OR: [{ email: identifier }, { id: identifier }] },
      include: userInclude,
    });

    // Same error for "not found", unknown tenantSlug, and wrong password — prevents enumeration
    if ((requested && !requestedTenant) || !user || !(await bcrypt.compare(password, user.passwordHash))) {
      throw unauthorized('INVALID_CREDENTIALS', 'Invalid login identifier or password. Please check your credentials.');
    }

    if (requestedTenant && user.tenantId !== requestedTenant.id) {
      throw forbidden('TENANT_MISMATCH', 'This account does not belong to the requested salon workspace.');
    }

    if (!user.isActive) {
      throw forbidden('ACCOUNT_DISABLED', `Account Disabled: The login credentials for '${user.email}' have been deactivated. Access denied.`);
    }

    if (portal !== user.role && !(user.role === 'SUPER_ADMIN' && portal === 'ADMIN')) {
      throw forbidden(
        'PORTAL_MISMATCH',
        `Portal Mismatch: The account '${user.email}' is designated as a ${PORTAL_NAMES[user.role]}. ` +
        `You selected the ${PORTAL_NAMES[portal]} portal. Please switch to the ${PORTAL_NAMES[user.role]} portal.`
      );
    }

    const blocked = sessionBlockReason(user);
    if (blocked) throw forbidden('SESSION_NOT_ALLOWED', blocked);

    await prisma.$transaction(async (tx) => {
      await issueRefreshToken(tx, user, res);
      await auditLog(tx, {
        tenantId: user.tenantId,
        userId: user.id,
        userName: user.name,
        action: 'LOGIN',
        entity: 'User',
        entityId: user.id,
        branchId: user.branchId,
      });
    });

    return { user, accessToken: signAccessToken(user) };
  });
};

/** Refresh — validates tenant membership + status, rotates refresh token, and returns a new access token. */
export const refresh = async (cookieToken, res, { tenantSlug } = {}) => {
  if (!cookieToken) throw unauthorized('MISSING_TOKEN', 'Refresh token required');

  let payload;
  try {
    payload = jwt.verify(cookieToken, env.jwtRefreshSecret);
  } catch {
    throw unauthorized('INVALID_TOKEN', 'Invalid or expired refresh token');
  }

  return runWithoutTenantScope(async () => {
    const stored = await prisma.refreshToken.findFirst({
      where: { userId: payload.sub, tokenHash: hashToken(cookieToken), revokedAt: null, expiresAt: { gt: new Date() } },
    });
    if (!stored) throw unauthorized('TOKEN_REUSE', 'Refresh token already used or revoked');

    const user = await prisma.user.findUnique({ where: { id: payload.sub }, include: userInclude });
    if (payload.tenantId && user?.tenantId !== payload.tenantId) {
      throw unauthorized('TENANT_MISMATCH', 'Session tenant mismatch');
    }
    if (tenantSlug && user?.tenant?.slug && user.tenant.slug !== String(tenantSlug).trim().toLowerCase()) {
      throw forbidden('TENANT_MISMATCH', 'Refresh request does not match the active salon workspace.');
    }

    const blocked = sessionBlockReason(user);
    if (blocked) throw unauthorized('SESSION_NOT_ALLOWED', blocked);

    await prisma.$transaction(async (tx) => {
      const revoked = await tx.refreshToken.updateMany({
        where: { id: stored.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (revoked.count !== 1) {
        throw unauthorized('TOKEN_REUSE', 'Refresh token already used or revoked');
      }
      await issueRefreshToken(tx, user, res);
    });

    return { user, accessToken: signAccessToken(user) };
  });
};

/** Logout — revokes the refresh token from the cookie. */
export const logout = async (cookieToken) => {
  if (!cookieToken) return;
  // Logout is intentionally pre-tenant: the refresh cookie is the credential
  // being revoked, and tenant-scoped Prisma cannot be used before auth context
  // exists. This does not weaken any business route because this function only
  // updates the hash-matched RefreshToken row.
  await basePrisma.refreshToken.updateMany({
    where: { tokenHash: hashToken(cookieToken), revokedAt: null },
    data: { revokedAt: new Date() },
  });
};

/** Current user (me). */
export const getMe = async (userId) => prisma.user.findUnique({ where: { id: userId }, include: userInclude });

/** Change password — requires old password verification; revokes all sessions. */
export const changePassword = async (userId, { oldPassword, newPassword }) => {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!(await bcrypt.compare(oldPassword, user.passwordHash))) {
    throw unauthorized('INVALID_CREDENTIALS', 'Current password is incorrect');
  }

  const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { passwordHash, plainPassword: null } });
    await tx.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await auditLog(tx, {
      tenantId: user.tenantId, userId, userName: user.name, action: 'PASSWORD_CHANGED', entity: 'User', entityId: userId, branchId: user.branchId,
    });
  });
};

/** Recovery is administrator-assisted until email delivery is configured. */
export const forgotPassword = async ({ identifier }) => ({
  success: false,
  userEmail: identifier,
  message: 'Email password recovery is not available. Please contact your salon administrator to reset your password.',
});

// Service-only owner handoff. Only the authenticated integration caller receives
// the one-time token; only its hash is persisted and it is never audit-logged.
export const createOwnerActivationToken = async ({ userId, tenantId }) => {
  // This is a verified service-to-service handoff, not a salon-user request.
  // Resolve the tenant and owner explicitly, then perform the token mutation
  // without requiring a pre-existing salon session context.
  return runWithoutTenantScope(async () => {
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true, isActive: true } });
    if (!tenant?.isActive) throw badRequest('TENANT_NOT_FOUND', 'Active salon tenant was not found.');
    const user = await prisma.user.findFirst({
      where: { id: userId, tenantId: tenant.id, role: { in: ['ADMIN', 'SUPER_ADMIN'] }, isActive: true },
    });
    if (!user) throw badRequest('OWNER_NOT_FOUND', 'Active salon owner was not found for this tenant.');
    const token = crypto.randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await prisma.passwordResetToken.deleteMany({ where: { userId: user.id } });
    await prisma.passwordResetToken.create({ data: { userId: user.id, tokenHash: hashToken(token), expiresAt } });
    return { activationPath: `/auth/reset-password?token=${encodeURIComponent(token)}`, expiresAt: expiresAt.toISOString() };
  });
};

/** Reset password using a valid reset token. */
export const resetPassword = async ({ token, password }) => {
  return runWithoutTenantScope(async () => {
    const record = await prisma.passwordResetToken.findFirst({
      where: { tokenHash: hashToken(token), usedAt: null, expiresAt: { gt: new Date() } },
      include: { user: true },
    });
    if (!record) throw badRequest('INVALID_RESET_TOKEN', 'Reset token is invalid or has expired');

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: record.userId }, data: { passwordHash, plainPassword: null } });
      await tx.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } });
      await tx.refreshToken.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await auditLog(tx, {
        tenantId: record.user.tenantId,
        userId: record.userId,
        userName: record.user.name,
        action: 'PASSWORD_RESET',
        entity: 'User',
        entityId: record.userId,
        branchId: record.user.branchId,
      });
    });
  });
};

/** Hash a plain password — used by seed and user creation. */
export const hashPassword = (plain) => bcrypt.hash(plain, BCRYPT_ROUNDS);
