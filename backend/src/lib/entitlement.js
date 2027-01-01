import { forbidden } from './AppError.js';
import { isImplementedFeatureKey, isKnownFeatureKey } from './featureRegistry.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BLOCKED_STATUSES = new Set(['SUSPENDED', 'EXPIRED', 'CANCELLED']);
const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const canonicalRegistry = JSON.parse(fs.readFileSync(path.join(backendRoot, 'page-entitlement-registry.json'), 'utf8'));
const canonicalEntries = canonicalRegistry.entries || [];
const legacyExpansion = canonicalRegistry.legacyFeatureExpansion || {};

export const pageKeyForPath = (pathname) => {
  // Express middleware may provide the mounted API prefix in req.baseUrl
  // (for example /api/v1/reports/sales-invoices). Entitlements are defined
  // against canonical application routes, so remove transport prefixes first.
  const normalized = `/${String(pathname || '')
    .replace(/^\/(?:api\/v1|v1)(?=\/|$)/i, '')
    .replace(/^\/+/, '')
    .toLowerCase()}`.replace(/\/+$/, '') || '/';
  if (normalized === '/invoices/outstanding' || /\/invoices\/[^/]+\/payments(?:\/[^/]+)?$/.test(normalized)) return 'capability.client_khata';
  if (normalized === '/expense-categories') return 'page.expenses.manage';
  if (normalized === '/reports/operating-profit') return 'report.operating_profit';
  const reportRouteKeys = {
    '/reports/income-expense': 'report.income_expense', '/reports/detailed-income': 'report.detailed_income',
    '/reports/detailed-expenses': 'report.detailed_expenses', '/reports/tax': 'report.tax',
    '/reports/debit-credit': 'report.debit_credit', '/reports/debit-credit-statement': 'report.debit_credit',
    '/reports/sales-invoices': 'report.sales_invoices', '/reports/unpaid-invoices': 'report.receivables',
    '/reports/appointments': 'report.appointments', '/reports/staff-performance': 'report.staff_performance',
    '/reports/staff-salary': 'report.staff_salary', '/reports/staff-commission': 'report.staff_commission',
    '/reports/attendance': 'report.attendance_overtime', '/reports/attendance-overtime': 'report.attendance_overtime',
    '/reports/tips-statement': 'report.tips_statement', '/reports/inventory-movement': 'report.inventory_movement',
  };
  if (reportRouteKeys[normalized]) return reportRouteKeys[normalized];
  if (normalized === '/reports/unpaid-invoices') return 'report.receivables';
  if (normalized === '/reports/sales-invoices') return 'report.sales_invoices';
  if (normalized === '/reports/debit-credit' || normalized === '/reports/debit-credit-statement') return 'report.debit_credit';
  const entry = canonicalEntries.find((item) => [item.route, ...(item.aliases || []), ...(item.apiRoutes || [])].some((route) => route && (normalized === route || normalized.startsWith(`${route}/`))));
  return entry?.key || null;
};

export const effectivePageKeys = (entitlement) => {
  if (!entitlement || entitlement.entitlementMode !== 'PAGE_LEVEL') {
    const modules = Array.isArray(entitlement?.enabledFeatures) ? entitlement.enabledFeatures : Object.keys(entitlement?.enabledFeatures || {}).filter((key) => entitlement.enabledFeatures[key] === true);
    return new Set([...(canonicalRegistry.universalPageKeys || []), ...modules.flatMap((feature) => legacyExpansion[feature] || [])]);
  }
  return new Set([...(canonicalRegistry.universalPageKeys || []), ...(Array.isArray(entitlement.pageEntitlementKeys) ? entitlement.pageEntitlementKeys : [])]);
};

export const assertRouteEntitled = (entitlement, pathname, legacyKey) => {
  assertEntitlementPresent(entitlement);
  const pageKey = pageKeyForPath(pathname);
  if (entitlement.entitlementMode === 'PAGE_LEVEL') {
    if (!pageKey || !effectivePageKeys(entitlement).has(pageKey)) throw forbidden('MODULE_NOT_ENTITLED', 'This page is not included in the salon plan.');
    return;
  }
  assertFeatureEnabled(entitlement, legacyKey);
};
export const assertSubscriptionMutationAllowed = (entitlement) => {
  assertEntitlementPresent(entitlement);
  if (BLOCKED_STATUSES.has(entitlement.subscriptionStatus)) {
    throw forbidden('SUBSCRIPTION_INACTIVE', `Operational changes are unavailable while the subscription is ${entitlement.subscriptionStatus.toLowerCase()}.`);
  }
};

export const assertEntitlementPresent = (entitlement) => {
  if (!entitlement || typeof entitlement !== 'object') {
    throw forbidden('ENTITLEMENT_REQUIRED', 'This salon does not have a valid plan entitlement.');
  }
  if (!['TRIALING', 'ACTIVE', 'GRACE_PERIOD', 'PAST_DUE', 'SUSPENDED', 'CANCELLED', 'EXPIRED'].includes(entitlement.subscriptionStatus)) {
    throw forbidden('ENTITLEMENT_INVALID', 'This salon plan entitlement is invalid or stale.');
  }
  const features = entitlement.enabledFeatures;
  if (!Array.isArray(features) && (!features || typeof features !== 'object' || Object.keys(features).length === 0)) {
    throw forbidden('ENTITLEMENT_INVALID', 'This salon plan entitlement is invalid or stale.');
  }
  if (Array.isArray(features) && features.some((key) => !isKnownFeatureKey(key))) {
    throw forbidden('ENTITLEMENT_INVALID', 'This salon plan entitlement contains an unsupported feature.');
  }
  if (!Array.isArray(features) && Object.entries(features).some(([key, value]) => !isKnownFeatureKey(key) || typeof value !== 'boolean')) {
    throw forbidden('ENTITLEMENT_INVALID', 'This salon plan entitlement contains an unsupported feature.');
  }
};

export const assertFeatureEnabled = (entitlement, featureKey) => {
  assertEntitlementPresent(entitlement);
  if (!featureKey || !isKnownFeatureKey(featureKey) || !isImplementedFeatureKey(featureKey)) {
    throw forbidden('FEATURE_MAPPING_MISSING', 'This operational capability has no active entitlement mapping.');
  }
  const features = entitlement.enabledFeatures;
  const enabled = Array.isArray(features)
    ? features.includes(featureKey)
    : Object.prototype.hasOwnProperty.call(features, featureKey) && features[featureKey] === true;
  if (!enabled) throw forbidden('MODULE_NOT_ENTITLED', `The ${featureKey} module is not included in this salon plan.`);
  if (entitlement.entitlementMode === 'PAGE_LEVEL') {
    const pageKey = featureKey.startsWith('page.') || featureKey.startsWith('report.') || featureKey.startsWith('capability.') ? featureKey : null;
    if (pageKey && !effectivePageKeys(entitlement).has(pageKey)) throw forbidden('MODULE_NOT_ENTITLED', `The ${featureKey} capability is not included in this salon plan.`);
  }
};
export const assertQuotaAvailable = (count, limit, code, label) => {
  if (!Number.isFinite(limit) || limit < 0) throw forbidden('ENTITLEMENT_QUOTA_UNAVAILABLE', `${label} quota is unavailable for this salon plan.`);
  if (Number.isFinite(limit) && count >= limit) throw forbidden(code, `${label} quota reached. Upgrade the salon plan to add more.`);
};
