import {
  PublicTenantContext,
  TenantEntitlementSummary,
  TenantSummary,
  User,
} from '@/types/auth';
import featureRegistry from '../../../feature-registry.json';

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

const FEATURE_KEYS = new Set(Object.keys(featureRegistry.features));
const IMPLEMENTED_FEATURE_KEYS = new Set(
  Object.entries(featureRegistry.features)
    .filter(([, value]) => value.implemented)
    .map(([key]) => key)
);

const pathMatches = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

const UNIVERSAL_UI_PATHS = [
  '/dashboard',
  '/admin/branches',
  '/admin/users',
  '/admin/users-access',
  '/admin/branch-settings',
  '/admin/salon-profile',
  '/admin/activity-log',
  '/my-performance',
  '/my-attendance',
  '/my-reports',
];

/** Explicit allow-list for routes that are universal and must not require a commercial feature. */
export function isUniversalUiRoute(pathname: string): boolean {
  return UNIVERSAL_UI_PATHS.some((prefix) => pathMatches(pathname.toLowerCase(), prefix));
}

/** Checks a synced feature flag using the same deny-by-default contract as Operational backend. */
export function isTenantFeatureEnabled(
  entitlement: TenantEntitlementSummary | null | undefined,
  featureKey: string
): boolean {
  if (!entitlement) return false;
  if (entitlement.entitlementMode === 'PAGE_LEVEL' && (featureKey.startsWith('page.') || featureKey.startsWith('report.') || featureKey.startsWith('capability.'))) {
    return (entitlement.pageEntitlementKeys || []).includes(featureKey);
  }
  // Legacy subscriptions are still consumed by page-level UI components. Resolve
  // those canonical keys through the explicit compatibility map rather than
  // making every page invent its own legacy fallback.
  if (entitlement.entitlementMode !== 'PAGE_LEVEL' && (featureKey.startsWith('page.') || featureKey.startsWith('report.') || featureKey.startsWith('capability.'))) {
    const legacyKey = PAGE_TO_LEGACY_MODULE[featureKey];
    return Boolean(legacyKey && isTenantFeatureEnabled(entitlement, legacyKey));
  }
  if (!entitlement.enabledFeatures || !FEATURE_KEYS.has(featureKey) || !IMPLEMENTED_FEATURE_KEYS.has(featureKey)) return false;
  if (Array.isArray(entitlement.enabledFeatures)) {
    return entitlement.enabledFeatures.includes(featureKey);
  }
  if (Object.prototype.hasOwnProperty.call(entitlement.enabledFeatures, featureKey)) {
    return entitlement.enabledFeatures[featureKey] === true;
  }
  return false;
}

const PAGE_ROUTE_KEYS: Record<string, string> = {
  '/pos': 'page.pos.billing', '/operations/pos': 'page.pos.billing',
  '/operations/services-packages': 'page.services.catalogue',
  '/operations/clients': 'page.clients.directory', '/clients': 'page.clients.directory',
  '/operations/appointments': 'page.appointments.calendar', '/appointments': 'page.appointments.calendar',
  '/operations/bookings': 'page.bookings', '/bookings': 'page.bookings',
  '/operations/staff': 'page.staff.directory', '/operations/attendance': 'page.attendance.punches',
  '/operations/leaves': 'page.attendance.leaves', '/operations/manual-overtime': 'page.attendance.overtime',
  '/accounts/payroll': 'page.payroll.generate', '/accounts/salary/generate': 'page.payroll.generate',
  '/accounts/salary/manage': 'page.payroll.manage', '/accounts/salary/allowances': 'page.payroll.allowances',
  '/accounts/salary/loans': 'page.payroll.loans', '/accounts/commission': 'page.commission.manage',
  '/accounts/expenses': 'page.expenses.manage', '/expenses': 'page.expenses.manage',
  '/accounts/my-balance-sheet': 'page.cash.balance_sheet', '/accounts/account-settlement': 'page.cash.settlement',
  '/accounts/tips-management': 'page.tips.manage', '/accounts/ledger': 'page.ledger.general',
  '/admin/payment-accounts': 'page.cash.payment_accounts',
  '/admin/tax-settings': 'page.admin.tax_settings',
  '/admin/attendance-settings': 'page.attendance.settings',
  '/admin/devices': 'page.biometrics.devices', '/admin/device-settings': 'page.biometrics.devices',
  '/operations/inventory': 'page.inventory.stock', '/operations/stock-in': 'page.inventory.purchases',
  '/operations/suppliers': 'page.vendors.directory', '/operations/supplier-ledger': 'page.vendors.ledger',
  '/operations/stock-adjustments': 'page.inventory.adjustments',
  '/reports/income-expense': 'report.income_expense', '/reports/operating-profit': 'report.operating_profit',
  '/reports/detailed-income': 'report.detailed_income', '/reports/detailed-expenses': 'report.detailed_expenses',
  '/reports/tax': 'report.tax', '/reports/tax-management': 'report.tax', '/reports/debit-credit': 'report.debit_credit',
  '/reports/sales-invoices': 'report.sales_invoices', '/reports/unpaid-invoices': 'report.receivables', '/accounts/receivables': 'report.receivables',
  '/reports/appointments': 'report.appointments', '/reports/staff-performance': 'report.staff_performance',
  '/reports/staff-salary': 'report.staff_salary', '/reports/staff-commission': 'report.staff_commission',
  '/reports/attendance': 'report.attendance_overtime', '/reports/tips-statement': 'report.tips_statement',
  '/reports/inventory-movement': 'report.inventory_movement',
  '/invoices/sales': 'report.sales_invoices', '/accounts/invoices': 'report.sales_invoices', '/invoices/unpaid': 'report.receivables',
};

// Explicit compatibility only: legacy module subscriptions never become page-level grants.
const PAGE_TO_LEGACY_MODULE: Record<string, string> = {
  'page.pos.billing': 'pos', 'page.services.catalogue': 'services', 'page.clients.directory': 'clients',
  'page.packages.catalogue': 'packages', 'capability.client_khata': 'client_khata',
  'page.appointments.calendar': 'appointments', 'page.bookings': 'bookings',
  'page.staff.directory': 'attendance', 'page.attendance.punches': 'attendance',
  'page.attendance.leaves': 'attendance', 'page.attendance.overtime': 'attendance',
  'page.payroll.generate': 'payroll', 'page.payroll.manage': 'payroll', 'page.payroll.allowances': 'payroll',
  'page.payroll.loans': 'payroll', 'page.commission.manage': 'commission', 'page.expenses.manage': 'expenses',
  'page.cash.balance_sheet': 'cash', 'page.cash.payment_accounts': 'cash', 'page.cash.settlement': 'cash',
  'page.admin.tax_settings': 'cash', 'page.attendance.settings': 'attendance', 'page.biometrics.devices': 'biometrics',
  'page.tips.manage': 'tips',
  'page.ledger.general': 'reports_advanced', 'page.inventory.stock': 'inventory',
  'page.inventory.purchases': 'inventory', 'page.vendors.directory': 'vendors',
  'page.vendors.ledger': 'vendors', 'page.inventory.adjustments': 'inventory',
  'report.income_expense': 'reports_basic', 'report.sales_invoices': 'reports_basic',
  'report.receivables': 'reports_basic', 'report.tax': 'reports_basic',
  'report.operating_profit': 'reports_advanced', 'report.detailed_income': 'reports_advanced',
  'report.detailed_expenses': 'expenses', 'report.debit_credit': 'reports_advanced',
  'report.appointments': 'appointments', 'report.staff_performance': 'reports_advanced',
  'report.staff_salary': 'reports_advanced', 'report.staff_commission': 'reports_advanced',
  'report.attendance_overtime': 'reports_advanced', 'report.tips_statement': 'reports_advanced',
  'report.inventory_movement': 'inventory',
};

export function routeEntitlementKey(pathname: string): string | null {
  const path = pathname.toLowerCase().split('?')[0];
  return PAGE_ROUTE_KEYS[path] || null;
}

export type RouteAccessStatus = 'allowed' | 'denied' | 'unresolved' | 'universal';
export interface RouteAccessDecision {
  status: RouteAccessStatus;
  canonicalKey: string | null;
  legacyKey: string | null;
  label: string;
}

const humanize = (key: string | null) => key
  ? key.replace(/^(page|report)\./, '').replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  : 'This feature';

/** The single frontend route decision used by router and navigation. */
export function getRouteAccessDecision(
  pathname: string,
  entitlement: TenantEntitlementSummary | null | undefined,
  roleAllowed: boolean
): RouteAccessDecision {
  const canonicalKey = routeEntitlementKey(pathname);
  if (isUniversalUiRoute(pathname) && !canonicalKey) return { status: roleAllowed ? 'universal' : 'denied', canonicalKey: null, legacyKey: null, label: 'Workspace' };
  if (!roleAllowed) return { status: 'denied', canonicalKey, legacyKey: null, label: humanize(canonicalKey) };
  if (!entitlement) return { status: 'unresolved', canonicalKey, legacyKey: null, label: humanize(canonicalKey) };
  if (canonicalKey) {
    if (entitlement.entitlementMode === 'PAGE_LEVEL') {
      return { status: isTenantFeatureEnabled(entitlement, canonicalKey) ? 'allowed' : 'denied', canonicalKey, legacyKey: null, label: humanize(canonicalKey) };
    }
    const legacyKey = PAGE_TO_LEGACY_MODULE[canonicalKey] || null;
    return { status: legacyKey && isTenantFeatureEnabled(entitlement, legacyKey) ? 'allowed' : 'denied', canonicalKey, legacyKey, label: humanize(canonicalKey) };
  }
  const legacyKey = routeFeatureKey(pathname);
  if (!legacyKey) return { status: 'denied', canonicalKey: null, legacyKey: null, label: 'This feature' };
  return { status: isTenantFeatureEnabled(entitlement, legacyKey) ? 'allowed' : 'denied', canonicalKey: null, legacyKey, label: humanize(legacyKey) };
}

/** Maps a route pathname to the canonical feature registry key. */
export function routeFeatureKey(pathname: string): string | null {
  const normalized = pathname.toLowerCase();
  for (const [key, value] of Object.entries(featureRegistry.features)) {
    const uiPaths = 'uiPaths' in value ? value.uiPaths : [];
    if ([...value.paths, ...uiPaths].some((prefix) => pathMatches(normalized, prefix))) return key;
  }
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
