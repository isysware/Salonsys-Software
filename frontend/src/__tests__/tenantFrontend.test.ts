import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import {
  clearSessionScopedBrowserState,
  detectUrlTenantManipulation,
  extractUrlTenantSlug,
  getScopedStorageKey,
  getTenantStatusNotice,
  isTenantFeatureEnabled,
  resolveBusinessDisplayName,
  routeFeatureKey,
} from '../lib/tenant';
import { api, clearApiCache, getAccessToken, setAccessToken } from '../services/http/apiClient';

const makeStorage = () => {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => { store.clear(); },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() { return store.size; },
  };
};

const makeJwt = (payload: Record<string, unknown>) => {
  const encode = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.sig`;
};

beforeEach(() => {
  (globalThis as any).localStorage = makeStorage();
  (globalThis as any).sessionStorage = makeStorage();
  (globalThis as any).window = {
    location: { search: '', hostname: 'localhost', pathname: '/' },
  };
  setAccessToken(null);
  clearApiCache();
});

test('extractUrlTenantSlug resolves query slug or non-local subdomain only', () => {
  assert.equal(extractUrlTenantSlug(), undefined);

  (globalThis as any).window.location = { search: '?tenant=Gulberg-Lounge', hostname: 'localhost' };
  assert.equal(extractUrlTenantSlug(), 'gulberg-lounge');

  (globalThis as any).window.location = { search: '', hostname: 'luxe-salon.salonsys.com' };
  assert.equal(extractUrlTenantSlug(), 'luxe-salon');

  (globalThis as any).window.location = { search: '', hostname: '127.0.0.1' };
  assert.equal(extractUrlTenantSlug(), undefined);
});

test('detectUrlTenantManipulation blocks forged tenantId or mismatched tenant slug during active session', () => {
  assert.deepEqual(detectUrlTenantManipulation('/dashboard?tenantId=other-tenant', 'gulberg-lounge'), {
    blocked: true,
    reason: 'Cross-tenant access or switching via URL parameters is not permitted.',
  });

  const mismatched = detectUrlTenantManipulation('/operations/pos?tenant=other-salon', 'gulberg-lounge');
  assert.equal(mismatched.blocked, true);

  assert.equal(detectUrlTenantManipulation('/operations/pos?tenant=gulberg-lounge', 'gulberg-lounge').blocked, false);
  assert.equal(detectUrlTenantManipulation('/dashboard', 'gulberg-lounge').blocked, false);
});

test('getScopedStorageKey partitions UI keys per tenant & user and clears legacy/session residue', () => {
  const keyA = getScopedStorageKey('salonos_cleared_notifications', { id: 'u1', tenantId: 't1' });
  const keyB = getScopedStorageKey('salonos_cleared_notifications', { id: 'u2', tenantId: 't2' });
  assert.notEqual(keyA, keyB);

  localStorage.setItem('salonos_cleared_notifications', '["a"]');
  localStorage.setItem('tenantId', 'forged');
  sessionStorage.setItem('salonos_active_branch', 'branch-1');
  sessionStorage.setItem('salonos_payroll_branch:t1:u1', 'branch-1');
  sessionStorage.setItem('salonos_payroll_branch', 'branch-1');

  clearSessionScopedBrowserState();

  assert.equal(localStorage.getItem('salonos_cleared_notifications'), null);
  assert.equal(localStorage.getItem('tenantId'), null);
  assert.equal(sessionStorage.getItem('salonos_active_branch'), null);
  assert.equal(sessionStorage.getItem('salonos_payroll_branch:t1:u1'), null);
  assert.equal(sessionStorage.getItem('salonos_payroll_branch'), null);
});

test('API client cache isolates entries across tenant tokens and clears on session change', async () => {
  let fetchCount = 0;
  let activeTenantResponse = 'Tenant A Branches';

  (globalThis as any).fetch = async () => {
    fetchCount += 1;
    return {
      ok: true,
      status: 200,
      json: async () => ({ data: [{ name: activeTenantResponse }] }),
    };
  };

  setAccessToken(makeJwt({ sub: 'u-a', tenantId: 'tenant-a' }));
  assert.ok(getAccessToken());
  const first = await api.get('/branches');
  assert.equal(first[0].name, 'Tenant A Branches');
  assert.equal(fetchCount, 1);

  // Cached hit for Tenant A
  const cached = await api.get('/branches');
  assert.equal(cached[0].name, 'Tenant A Branches');
  assert.equal(fetchCount, 1);

  // Switching session / logging into Tenant B clears and partitions cache
  activeTenantResponse = 'Tenant B Branches';
  setAccessToken(null);
  setAccessToken(makeJwt({ sub: 'u-b', tenantId: 'tenant-b' }));
  const second = await api.get('/branches');
  assert.equal(second[0].name, 'Tenant B Branches');
  assert.equal(fetchCount, 2);
});

test('SalonSys entitlement & tenant status notices work safely', () => {
  assert.equal(isTenantFeatureEnabled(undefined, 'bookings'), false);
  assert.equal(isTenantFeatureEnabled({
    planCode: 'STARTER', subscriptionStatus: 'ACTIVE', maxBranches: 1, maxUsers: 5, maxStaff: 10,
    enabledFeatures: { bookings: false, inventory: true },
  }, 'bookings'), false);
  assert.equal(routeFeatureKey('/operations/bookings'), 'bookings');
  assert.equal(routeFeatureKey('/accounts/payroll'), 'payroll');
  assert.equal(routeFeatureKey('/accounts/commission'), 'commission');
  assert.equal(routeFeatureKey('/reports/operating-profit'), 'reports_advanced');
  assert.equal(routeFeatureKey('/operations/suppliers'), 'vendors');
  assert.equal(routeFeatureKey('/admin/devices'), 'biometrics');
  assert.equal(routeFeatureKey('/reports/appointments'), 'appointments');
  assert.equal(routeFeatureKey('/reports/inventory'), 'inventory');
  for (const invalid of [null, undefined, 'true', 1]) {
    assert.equal(isTenantFeatureEnabled({
      planCode: 'CUSTOM', subscriptionStatus: 'ACTIVE', maxBranches: 1, maxUsers: 1, maxStaff: 1,
      enabledFeatures: { inventory: invalid } as any,
    }, 'inventory'), false);
  }

  const suspended = getTenantStatusNotice({ name: 'Test Salon', status: 'SUSPENDED', isActive: false });
  assert.equal(suspended?.severity, 'error');

  const grace = getTenantStatusNotice(
    { name: 'Test Salon', status: 'ACTIVE', isActive: true },
    { planCode: 'PRO', subscriptionStatus: 'GRACE_PERIOD', maxBranches: 5, maxUsers: 20, maxStaff: 50, enabledFeatures: {} }
  );
  assert.equal(grace?.severity, 'warning');
  assert.equal(resolveBusinessDisplayName(null, 'Gulberg Flagship Lounge', 'SalonOS'), 'Gulberg Flagship Lounge');
});
