import { describe, expect, it } from 'vitest';
import { assertEntitlementPresent, assertFeatureEnabled, assertQuotaAvailable } from './entitlement.js';
import { featureForPath } from './featureRegistry.js';

const basic = {
  subscriptionStatus: 'ACTIVE',
  enabledFeatures: ['pos', 'services', 'packages', 'clients', 'client_khata', 'expenses', 'reports_basic'],
};

describe('plan entitlement enforcement', () => {
  it('fails closed for missing, empty and invalid entitlement data', () => {
    expect(() => assertEntitlementPresent(undefined)).toThrowError(expect.objectContaining({ code: 'ENTITLEMENT_REQUIRED', status: 403 }));
    expect(() => assertEntitlementPresent({ subscriptionStatus: 'ACTIVE', enabledFeatures: {} })).toThrowError(expect.objectContaining({ code: 'ENTITLEMENT_INVALID', status: 403 }));
    expect(() => assertFeatureEnabled(basic, 'does_not_exist')).toThrowError(expect.objectContaining({ code: 'FEATURE_MAPPING_MISSING', status: 403 }));
  });

  it('denies disabled, unsupported and unmapped capabilities', () => {
    expect(() => assertFeatureEnabled(basic, 'inventory')).toThrowError(expect.objectContaining({ code: 'MODULE_NOT_ENTITLED', status: 403 }));
    expect(() => assertFeatureEnabled(basic, 'loyalty')).toThrowError(expect.objectContaining({ code: 'FEATURE_MAPPING_MISSING', status: 403 }));
    expect(() => assertFeatureEnabled(basic, null)).toThrowError(expect.objectContaining({ code: 'FEATURE_MAPPING_MISSING', status: 403 }));
    expect(() => assertEntitlementPresent({ subscriptionStatus: 'ACTIVE', enabledFeatures: ['loyalty', 'branded_sms'] })).not.toThrow();
    expect(() => assertFeatureEnabled({ subscriptionStatus: 'ACTIVE', enabledFeatures: ['loyalty'] }, 'loyalty')).toThrowError(expect.objectContaining({ code: 'FEATURE_MAPPING_MISSING', status: 403 }));
  });

  it('keeps enabled features and quota checks available', () => {
    expect(() => assertFeatureEnabled(basic, 'pos')).not.toThrow();
    expect(() => assertQuotaAvailable(0, 1, 'BRANCH_QUOTA_EXCEEDED', 'Branch')).not.toThrow();
    expect(() => assertQuotaAvailable(1, 1, 'BRANCH_QUOTA_EXCEEDED', 'Branch')).toThrowError(expect.objectContaining({ code: 'BRANCH_QUOTA_EXCEEDED', status: 403 }));
    expect(() => assertQuotaAvailable(0, undefined, 'DEVICE_QUOTA_EXCEEDED', 'Device')).toThrowError(expect.objectContaining({ code: 'ENTITLEMENT_QUOTA_UNAVAILABLE', status: 403 }));
  });

  it('uses canonical mappings for previously bypassable routes', () => {
    expect(featureForPath('/api/v1/commission/orders').key).toBe('commission');
    expect(featureForPath('/api/v1/reports/operating-profit').key).toBe('reports_advanced');
    expect(featureForPath('/api/v1/suppliers').key).toBe('vendors');
    expect(featureForPath('/api/v1/clients/123').key).toBe('clients');
    expect(featureForPath('/api/v1/unknown-premium-route').unknown).toBe(true);
  });

  it('treats Client Khata as an explicit action entitlement', () => {
    expect(() => assertFeatureEnabled(basic, 'client_khata')).not.toThrow();
    expect(() => assertFeatureEnabled({ subscriptionStatus: 'ACTIVE', enabledFeatures: ['clients'] }, 'client_khata'))
      .toThrowError(expect.objectContaining({ code: 'MODULE_NOT_ENTITLED', status: 403 }));
  });

  it('maps module reports identically to their Operational capability', () => {
    expect(featureForPath('/api/v1/auth/me').exempt).toBe(true);
    expect(featureForPath('/api/v1/auth/change-password').exempt).toBe(true);
    expect(featureForPath('/api/v1/auth/unknown').unknown).toBe(true);
    expect(featureForPath('/api/v1/auth/me/unknown').unknown).toBe(true);
    expect(featureForPath('/api/v1/reports/appointments').key).toBe('appointments');
    expect(featureForPath('/api/v1/reports/inventory').key).toBe('inventory');
    expect(featureForPath('/api/v1/reports/inventory-movement').key).toBe('inventory');
    expect(featureForPath('/api/v1/reports/attendance-overtime').key).toBe('reports_advanced');
    for (const path of ['/reports/appointments', '/reports/inventory', '/reports/attendance-overtime']) {
      expect(() => assertFeatureEnabled(basic, featureForPath(path).key))
        .toThrowError(expect.objectContaining({ status: 403 }));
    }
  });
});
