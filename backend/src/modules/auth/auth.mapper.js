// src/modules/auth/auth.mapper.js
// Maps DB User rows to the Session/User DTO shapes the frontend expects (src/types/auth.ts).

import { opt, iso } from '../../lib/dto.js';

const toTenantDTO = (tenant) => (
  tenant
    ? {
        id:                tenant.id,
        name:              tenant.name,
        slug:              tenant.slug,
        status:            tenant.status,
        isActive:          tenant.isActive,
        city:              opt(tenant.city),
        country:           opt(tenant.country),
        timezone:          tenant.timezone,
        currency:          tenant.currency,
        logoUrl:           opt(tenant.logoUrl),
        brandPrimaryColor: opt(tenant.brandPrimaryColor),
        suspensionReason:  opt(tenant.suspensionReason),
      }
    : undefined
);

const toEntitlementDTO = (entitlement) => (
  entitlement
    ? {
        planCode:             entitlement.planCode,
        planName:             opt(entitlement.planName),
        subscriptionStatus:   entitlement.subscriptionStatus,
        maxBranches:          entitlement.maxBranches,
        maxUsers:             entitlement.maxUsers,
        maxStaff:             entitlement.maxStaff,
        enabledFeatures:      entitlement.enabledFeatures && typeof entitlement.enabledFeatures === 'object' ? entitlement.enabledFeatures : null,
        entitlementMode:      entitlement.entitlementMode || 'LEGACY_MODULES',
        registryVersion:      entitlement.registryVersion || 0,
        pageEntitlementKeys:  Array.isArray(entitlement.pageEntitlementKeys) ? entitlement.pageEntitlementKeys : [],
        syncVersion:          entitlement.syncVersion || 0,
        trialEndsAt:          iso(entitlement.trialEndsAt),
        subscriptionStartsAt: iso(entitlement.subscriptionStartsAt),
        subscriptionEndsAt:   iso(entitlement.subscriptionEndsAt),
        graceEndsAt:          iso(entitlement.graceEndsAt),
      }
    : undefined
);

/**
 * Maps a User row (optionally with `branch` & `tenant` included) to the frontend User type.
 * SUPER_ADMIN users have branchId 'ALL' on the frontend. Never exposes passwordHash.
 */
export const toUserDTO = (user, actorRole) => {
  const isSuper = user.role === 'SUPER_ADMIN';
  return {
    id:          user.id,
    tenantId:    user.tenantId,
    tenantSlug:  opt(user.tenant?.slug),
    tenantName:  opt(user.tenant?.name),
    tenant:      toTenantDTO(user.tenant),
    entitlement: toEntitlementDTO(user.tenant?.entitlement),
    name:        user.name,
    email:       user.email,
    role:        user.role,
    branchId:    isSuper ? (user.branchId ?? 'ALL') : user.branchId,
    branchName:  isSuper && !user.branchId ? 'All Branches (Consolidated)' : opt(user.branch?.name),
    staffId:     opt(user.staffId),
    title:       user.title ?? '',
    phone:       opt(user.phone),
    avatarUrl:   opt(user.avatarUrl),
    isActive:    user.isActive,
    createdAt:   iso(user.createdAt)?.slice(0, 10),
  };
};

/** Session shape returned on login (matches frontend `Session`). */
export const toSessionDTO = (user, accessToken) => ({
  user:           toUserDTO(user),
  token:          accessToken,
  loginTime:      new Date().toISOString(),
  tenantId:       user.tenantId,
  tenantSlug:     opt(user.tenant?.slug),
  tenant:         toTenantDTO(user.tenant),
  entitlement:    toEntitlementDTO(user.tenant?.entitlement),
  activeBranchId: user.role === 'SUPER_ADMIN' ? 'ALL' : user.branchId,
});
