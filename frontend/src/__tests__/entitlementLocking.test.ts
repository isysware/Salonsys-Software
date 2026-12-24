import assert from 'node:assert/strict';
import test from 'node:test';
import { isTenantFeatureEnabled, routeEntitlementKey } from '../lib/tenant';

test('PAGE_LEVEL access is explicit and fails closed', () => {
  const entitlement = { planCode: 'TEST', subscriptionStatus: 'ACTIVE' as const, maxBranches: 1, maxUsers: 10, maxStaff: 10, enabledFeatures: [], entitlementMode: 'PAGE_LEVEL' as const, pageEntitlementKeys: ['page.services.catalogue'] };
  assert.equal(isTenantFeatureEnabled(entitlement, 'page.services.catalogue'), true);
  assert.equal(isTenantFeatureEnabled(entitlement, 'page.inventory.stock'), false);
  assert.equal(isTenantFeatureEnabled(undefined, 'page.services.catalogue'), false);
  assert.equal(routeEntitlementKey('/reports/operating-profit'), 'report.operating_profit');
});

test('legacy access uses enabled features without opening page-level keys', () => {
  const entitlement = { planCode: 'TEST', subscriptionStatus: 'ACTIVE' as const, maxBranches: 1, maxUsers: 10, maxStaff: 10, entitlementMode: 'LEGACY_MODULES' as const, enabledFeatures: ['services'] };
  assert.equal(isTenantFeatureEnabled(entitlement, 'services'), true);
  assert.equal(isTenantFeatureEnabled(entitlement, 'inventory'), false);
  assert.equal(isTenantFeatureEnabled(entitlement, 'page.services.catalogue'), true);
  assert.equal(isTenantFeatureEnabled(entitlement, 'page.clients.directory'), false);
});
