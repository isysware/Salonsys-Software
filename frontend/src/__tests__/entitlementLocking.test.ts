import assert from 'node:assert/strict';
import test from 'node:test';
import { isTenantFeatureEnabled, routeEntitlementKey } from '../lib/tenant';

test('PAGE_LEVEL access is explicit and fails closed', () => {
  const entitlement = { planCode: 'TEST', subscriptionStatus: 'ACTIVE' as const, maxBranches: 1, maxUsers: 10, maxStaff: 10, enabledFeatures: [], entitlementMode: 'PAGE_LEVEL' as const, pageEntitlementKeys: ['page.services.catalogue'] };
  assert.equal(isTenantFeatureEnabled(entitlement, 'page.services.catalogue'), true);
  assert.equal(isTenantFeatureEnabled(entitlement, 'page.inventory.stock'), false);
  assert.equal(isTenantFeatureEnabled(undefined, 'page.services.catalogue'), false);
  assert.equal(routeEntitlementKey('/reports/operating-profit'), 'report.operating_profit');
  assert.equal(routeEntitlementKey('/reports/tax'), 'report.tax');
  assert.equal(routeEntitlementKey('/reports/tax-management'), 'report.tax');
  assert.equal(routeEntitlementKey('/accounts/invoices'), 'report.sales_invoices');
});

test('legacy access uses enabled features without opening page-level keys', () => {
  const entitlement = { planCode: 'TEST', subscriptionStatus: 'ACTIVE' as const, maxBranches: 1, maxUsers: 10, maxStaff: 10, entitlementMode: 'LEGACY_MODULES' as const, enabledFeatures: ['services'] };
  assert.equal(isTenantFeatureEnabled(entitlement, 'services'), true);
  assert.equal(isTenantFeatureEnabled(entitlement, 'inventory'), false);
  assert.equal(isTenantFeatureEnabled(entitlement, 'page.services.catalogue'), true);
  assert.equal(isTenantFeatureEnabled(entitlement, 'page.clients.directory'), false);
});

test('legacy Gold compatibility resolves the four admin page keys and routes', () => {
  const entitlement = {
    planCode: 'GOLD', subscriptionStatus: 'ACTIVE' as const, maxBranches: 1, maxUsers: 10, maxStaff: 10,
    entitlementMode: 'LEGACY_MODULES' as const,
    enabledFeatures: ['cash', 'attendance', 'biometrics'],
  };
  const expected = [
    ['page.cash.payment_accounts', '/admin/payment-accounts'],
    ['page.admin.tax_settings', '/admin/tax-settings'],
    ['page.attendance.settings', '/admin/attendance-settings'],
    ['page.biometrics.devices', '/admin/devices'],
  ] as const;
  for (const [key, route] of expected) {
    assert.equal(isTenantFeatureEnabled(entitlement, key), true, key);
    assert.equal(routeEntitlementKey(route), key, route);
  }
});

test('QA custom PAGE_LEVEL selection grants only the eight canonical keys', () => {
  const entitlement = {
    planCode: 'QA_CUSTOM_PAGE_ACCESS_TEST',
    subscriptionStatus: 'TRIALING' as const,
    maxBranches: 1,
    maxUsers: 5,
    maxStaff: 10,
    enabledFeatures: ['pos', 'services', 'clients', 'reports_basic'],
    entitlementMode: 'PAGE_LEVEL' as const,
    pageEntitlementKeys: [
      'page.pos.billing', 'page.services.catalogue', 'page.clients.directory',
      'capability.client_khata', 'page.staff.directory', 'page.attendance.punches',
      'report.sales_invoices', 'report.tax',
    ],
  };
  assert.equal(isTenantFeatureEnabled(entitlement, 'page.staff.directory'), true);
  assert.equal(isTenantFeatureEnabled(entitlement, 'page.attendance.punches'), true);
  assert.equal(isTenantFeatureEnabled(entitlement, 'report.sales_invoices'), true);
  assert.equal(isTenantFeatureEnabled(entitlement, 'report.tax'), true);
  assert.equal(isTenantFeatureEnabled(entitlement, 'report.income_expense'), false);
  assert.equal(isTenantFeatureEnabled(entitlement, 'report.receivables'), false);
});
