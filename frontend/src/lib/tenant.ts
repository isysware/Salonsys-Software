import {
  PublicTenantContext,
  TenantEntitlementSummary,
  TenantSummary,
  User,
} from '@/types/auth';

const LEGACY_SHARED_LOCAL_KEYS = [
  'salonos_cleared_notifications',
  'salonos_tenant_id',
  'tenantId',
];

const LEGACY_SHARED_SESSION_KEYS = [
  'salonos_active_branch',
  'salonos_payroll_branch',
  'salonos_payroll_month',
  'salonos_payroll_year',
  'salonos_payroll_month_num',
  'salonos_tenant_id',
  'tenantId',
];

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Extracts an explicit tenant slug from the URL query string (?tenant= or ?workspace=)
 * or non-localhost subdomain. Never reads tenantId from browser storage as authority.
 */
export function extractUrlTenantSlug(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const params = new URLSearchParams(window.location.search);
    const paramSlug = (params.get('tenant') || params.get('workspace') || '').trim().toLowerCase();
    if (paramSlug && SLUG_REGEX.test(paramSlug)) {
      return paramSlug;
    }

    const hostname = window.location.hostname.trim().toLowerCase();
    if (
      !hostname ||
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname.startsWith('[') ||
      /^\d+\.\d+\.\d+\.\d+$/.test(hostname)
    ) {
      return undefined;
    }
    const parts = hostname.split('.');
    if (parts.length >= 3 && parts[0] !== 'www' && SLUG_REGEX.test(parts[0])) {
      return parts[0];
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * Detects manual URL manipulation attempts to inject tenantId or switch tenant slug
 * while a session is already active.
 */
export function detectUrlTenantManipulation(
  currentRoute: string,
  activeTenantSlug?: string | null
): { blocked: boolean; reason?: string } {
  try {
    const qIndex = currentRoute.indexOf('?');
    if (qIndex === -1) return { blocked: false };
    const params = new URLSearchParams(currentRoute.slice(qIndex + 1));

    const queryTenantId = params.get('tenantId') || params.get('tenant_id');
    if (queryTenantId) {
      return {
        blocked: true,
        reason: 'Cross-tenant access or switching via URL parameters is not permitted.',
      };
    }

    const querySlug = (params.get('tenant') || params.get('workspace') || '').trim().toLowerCase();
    if (querySlug && activeTenantSlug && querySlug !== activeTenantSlug.toLowerCase()) {
      return {
        blocked: true,
        reason: `Active session belongs to '${activeTenantSlug}'. Log out before signing into '${querySlug}'.`,
      };
    }
  } catch {
    return { blocked: false };
  }
  return { blocked: false };
}

/** Returns a tenant-and-user partitioned storage key for UI preferences only (never auth). */
export function getScopedStorageKey(
  baseKey: string,
  user?: Pick<User, 'id' | 'tenantId'> | null
): string {
  const tenantPart = user?.tenantId || 'default';
  const userPart = user?.id || 'anon';
  return `${baseKey}:${tenantPart}:${userPart}`;
}

/** Removes unpartitioned session/local preference keys so Tenant A state cannot leak to Tenant B. */
export function clearSessionScopedBrowserState(): void {
  if (typeof window === 'undefined') return;
  try {
    for (const k of LEGACY_SHARED_LOCAL_KEYS) localStorage.removeItem(k);
  } catch {
    /* ignore */
  }
  try {
    for (const k of LEGACY_SHARED_SESSION_KEYS) sessionStorage.removeItem(k);
    const toRemove: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i);
      if (key && (key.startsWith('salonos_active_branch') || key.startsWith('salonos_payroll_'))) {
        toRemove.push(key);
      }
    }
    for (const key of toRemove) sessionStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

/** Future SalonSys readiness: checks whether a synced feature flag is enabled (defaults to true). */
export function isTenantFeatureEnabled(
  entitlement: TenantEntitlementSummary | null | undefined,
  featureKey: string
): boolean {
  if (!entitlement || !entitlement.enabledFeatures) return true;
  if (Array.isArray(entitlement.enabledFeatures)) {
    return entitlement.enabledFeatures.includes(featureKey);
  }
  if (Object.prototype.hasOwnProperty.call(entitlement.enabledFeatures, featureKey)) {
    return entitlement.enabledFeatures[featureKey] !== false;
  }
  return true;
}

/** Maps a route pathname to an optional SalonSys entitlement feature key. */
export function routeFeatureKey(pathname: string): string | null {
  if (pathname === '/pos' || pathname.startsWith('/operations/pos') || pathname.startsWith('/operations/invoices')) return 'pos';
  if (pathname.startsWith('/operations/services-packages')) return 'services';
  if (pathname.startsWith('/operations/appointments')) return 'appointments';
  if (pathname.startsWith('/operations/clients')) return 'clients';
  if (pathname.startsWith('/operations/bookings') || pathname === '/bookings') return 'bookings';
  if (pathname.startsWith('/admin/branch-settings') || pathname.startsWith('/admin/payment-accounts')) return 'cash';
  if (pathname.startsWith('/accounts/expenses')) return 'expenses';
  if (pathname.startsWith('/operations/attendance') || pathname.startsWith('/operations/leaves') || pathname.startsWith('/operations/manual-overtime')) return 'attendance';
  if (pathname.startsWith('/accounts/commission')) return 'commission';
  if (pathname.startsWith('/accounts/tips')) return 'tips';
  if (pathname.startsWith('/reports')) return 'reports_basic';
  if (pathname.startsWith('/admin/devices') || pathname === '/admin/device-settings') return 'devices';
  if (
    pathname.startsWith('/operations/inventory') ||
    pathname === '/inventory' ||
    pathname.startsWith('/operations/stock-') ||
    pathname.startsWith('/operations/purchases') ||
    pathname.startsWith('/operations/suppliers') ||
    pathname.startsWith('/operations/vendors')
  ) {
    return 'inventory';
  }
  if (pathname.startsWith('/accounts/salary') || pathname === '/accounts/payroll') return 'payroll';
  return null;
}

export interface TenantStatusBannerInfo {
  severity: 'warning' | 'error';
  title: string;
  message: string;
}

/** Computes a user-facing banner for restricted or warning tenant/subscription states. */
export function getTenantStatusNotice(
  tenant?: Partial<TenantSummary | PublicTenantContext> | null,
  entitlement?: TenantEntitlementSummary | null
): TenantStatusBannerInfo | null {
  if (!tenant) return null;

  const tName = tenant.name || 'this salon workspace';
  if (tenant.isActive === false || tenant.status === 'SUSPENDED' || tenant.status === 'CANCELLED') {
    return {
      severity: 'error',
      title: `Workspace ${String(tenant.status || 'Inactive').toLowerCase()}`,
      message:
        tenant.suspensionReason ||
        `Access for ${tName} is currently disabled. Contact your administrator or SalonSys support.`,
    };
  }

  const subStatus = entitlement?.subscriptionStatus || ('subscriptionStatus' in tenant ? tenant.subscriptionStatus : undefined);
  if (subStatus === 'SUSPENDED' || subStatus === 'CANCELLED' || subStatus === 'EXPIRED') {
    return {
      severity: 'error',
      title: `Subscription ${String(subStatus).toLowerCase()}`,
      message: `The subscription for ${tName} is ${String(subStatus).toLowerCase()}. Operational access is restricted.`,
    };
  }

  if (tenant.status === 'PAST_DUE' || subStatus === 'PAST_DUE' || subStatus === 'GRACE_PERIOD') {
    return {
      severity: 'warning',
      title: subStatus === 'GRACE_PERIOD' ? 'Subscription Grace Period' : 'Subscription Past Due',
      message:
        subStatus === 'GRACE_PERIOD'
          ? `${tName} is currently in a subscription grace period.`
          : `Subscription payment for ${tName} is past due. Existing operations remain active during review.`,
    };
  }

  return null;
}

/** Resolves the display business name using Branch -> Tenant -> SalonOS fallback. */
export function resolveBusinessDisplayName(
  branchName?: string | null,
  tenantName?: string | null,
  fallback = 'SalonOS'
): string {
  return branchName?.trim() || tenantName?.trim() || fallback;
}
