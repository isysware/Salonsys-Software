import { describe, expect, it } from 'vitest';
import { effectivePageKeys } from './entitlement.js';

describe('page-level effective entitlement resolver', () => {
  it('does not fall back to legacy modules for an explicit empty page selection', () => {
    const keys = effectivePageKeys({ entitlementMode: 'PAGE_LEVEL', enabledFeatures: ['pos', 'reports_basic'], pageEntitlementKeys: [] });
    expect(keys.has('page.dashboard')).toBe(true);
    expect(keys.has('page.pos.billing')).toBe(false);
    expect(keys.has('report.sales_invoices')).toBe(false);
  });

  it('expands legacy modules only in legacy mode', () => {
    const keys = effectivePageKeys({ entitlementMode: 'LEGACY_MODULES', enabledFeatures: ['pos'] });
    expect(keys.has('page.pos.billing')).toBe(true);
    expect(keys.has('report.sales_invoices')).toBe(true);
  });

  it('preserves exact page-level selections', () => {
    const keys = effectivePageKeys({ entitlementMode: 'PAGE_LEVEL', enabledFeatures: ['pos'], pageEntitlementKeys: ['page.services.catalogue'] });
    expect(keys.has('page.services.catalogue')).toBe(true);
    expect(keys.has('page.pos.billing')).toBe(false);
  });
});
