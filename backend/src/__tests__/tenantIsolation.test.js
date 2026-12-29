import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import app from '../app.js';
import prisma from '../config/prisma.js';
import { env } from '../config/env.js';
import { runWithTenantContext } from '../lib/tenantContext.js';
import { nextSequence } from '../lib/sequence.js';
import { paymentPosting } from '../lib/paymentPosting.js';
import { tenantCacheRevision } from '../lib/tenantCache.js';

const enabled = process.env.STEP3_ISOLATED === '1';
if (enabled && new URL(process.env.DATABASE_URL).pathname !== '/salon_step3_isolation_20261201') throw new Error('Isolated database required');
const suite = enabled ? describe : describe.skip;
suite('Tenant isolation against restored PostgreSQL (never application DB)', () => {
  const base = new PrismaClient();
  const a = '00000000-0000-4000-8000-000000000001', b = 'step3-tenant-b';
  let owner, other, branch, item, userToken;
  const scoped = (tid, fn) => runWithTenantContext({ tenantId: tid, role: 'SUPER_ADMIN' }, fn);
  const token = (user, tid = user.tenantId) => jwt.sign({ sub: user.id, tenantId: tid }, env.jwtAccessSecret, { expiresIn: '15m' });
  const get = (path, t = userToken) => request(app).get('/api/v1' + path).set('Authorization', `Bearer ${t}`);
  beforeAll(async () => {
    await base.tenant.upsert({ where: { id: b }, create: { id: b, slug: 'step3-b', name: 'Isolation B', status: 'ACTIVE' }, update: { status: 'ACTIVE' } });
    branch = await base.branch.upsert({ where: { id: 'step3-branch-b' }, create: { id: 'step3-branch-b', tenantId: b, code: 'BR-0001', name: 'Isolation B Branch', city: 'Test', address: 'Test', phone: '0' }, update: {} });
    other = await base.user.upsert({ where: { email: 'step3-b@example.test' }, create: { id: 'step3-owner-b', tenantId: b, name: 'Isolation B Owner', email: 'step3-b@example.test', role: 'SUPER_ADMIN', passwordHash: await bcrypt.hash('Test-only-Password-123', 4) }, update: {} });
    item = await base.inventoryItem.upsert({ where: { tenantId_sku: { tenantId: b, sku: 'SKU-0001' } }, create: { tenantId: b, sku: 'SKU-0001', name: 'Isolation B Product', category: 'Test', itemType: 'RETAIL_PRODUCT', branchAvailability: ['ALL'] }, update: {} });
    owner = await base.user.findFirst({ where: { tenantId: a, role: 'SUPER_ADMIN', isActive: true } });
    userToken = token(owner);
  }, 30000);
  afterAll(async () => { await base.$disconnect(); await prisma.$disconnect(); });
  it('requires tenant context for operational queries', async () => {
    await expect(prisma.invoice.findMany()).rejects.toMatchObject({ code: 'TENANT_REQUIRED' });
  });
  it('scopes all direct and inherited reads, counts and aggregates', async () => {
    await scoped(b, async () => {
      expect(await prisma.invoice.count()).toBe(await base.invoice.count({ where: { tenantId: b } }));
      expect(await prisma.invoiceLine.count()).toBe(await base.invoiceLine.count({ where: { invoice: { tenantId: b } } }));
      expect(await prisma.invoice.aggregate({ _sum: { total: true } })).toEqual(await base.invoice.aggregate({ where: { tenantId: b }, _sum: { total: true } }));
      expect((await prisma.branch.findMany()).map(r => r.id)).toEqual([branch.id]);
    });
    expect(await scoped(a, () => prisma.inventoryItem.findUnique({ where: { id: item.id } }))).toBeNull();
  });
  it('blocks forged tenant context and stale JWT tenant membership', async () => {
    expect((await get('/branches', token(owner, b))).status).toBe(401);
    expect((await get('/branches').set('x-tenant-id', b)).status).toBe(403);
  });
  it('isolates owner API lists and arbitrary IDs', async () => {
    const rows = await get('/branches');
    expect(rows.status).toBe(200);
    expect(JSON.stringify(rows.body)).not.toContain('Isolation B');
    expect([403, 404]).toContain((await get('/inventory/items/' + item.id)).status);
    expect([403, 404]).toContain((await get('/branches/' + branch.id)).status);
  });
  it('preserves historical booking reports for the owner', async () => {
    const rows = await get('/bookings');
    expect(rows.status).toBe(200);
    expect(rows.body.data.length).toBe(22);
  });
  it('rejects cross-tenant update, upsert, and bulk ownership reassignment', async () => scoped(a, async () => {
    await expect(prisma.inventoryItem.update({ where: { id: item.id }, data: { name: 'Intrusion' } })).rejects.toMatchObject({ code: 'P2025' });
    await expect(prisma.inventoryItem.updateMany({ data: { tenantId: b } })).rejects.toMatchObject({ code: 'INVALID_REFERENCE' });
    await expect(prisma.inventoryItem.upsert({ where: { id: item.id }, create: { sku: 'NO', name: 'No', category: 'Test', itemType: 'RETAIL_PRODUCT', branchAvailability: ['ALL'] }, update: { tenantId: b } })).rejects.toMatchObject({ code: 'INVALID_REFERENCE' });
    expect((await prisma.inventoryItem.deleteMany({ where: { id: item.id } })).count).toBe(0);
  }));
  it('validates scalar and nested shared-branch references', async () => scoped(a, async () => {
    await expect(prisma.systemSetting.upsert({ where: { tenantId_key: { tenantId: b, key: 'test' } }, create: { key: 'test', value: 'x' }, update: { tenantId: b } })).rejects.toMatchObject({ code: 'INVALID_REFERENCE' });
    await expect(prisma.taxRule.create({ data: { branchId: 'branch-1', name: 'Invalid', rate: 0, branches: { connect: { id: branch.id } } } })).rejects.toMatchObject({ code: 'INVALID_REFERENCE' });
    await expect(prisma.client.create({ data: { branchId: branch.id, name: 'Invalid', phone: '0', phoneNormalized: '0' } })).rejects.toMatchObject({ code: 'INVALID_REFERENCE' });
  }));
  it('saves tenant identity and separates settings and sequences', async () => {
    for (const tid of [a,b]) await scoped(tid, () => prisma.systemSetting.upsert({ where: { tenantId_key: { tenantId: tid, key: 'isolation-test' } }, create: { key: 'isolation-test', value: tid }, update: { value: tid } }));
    expect(await scoped(a, () => prisma.systemSetting.findMany({ where: { key: 'isolation-test' } }))).toEqual([expect.objectContaining({ tenantId: a, value: a })]);
    const result = await scoped(b, () => prisma.$transaction(tx => nextSequence(tx, '', 'SKU')));
    expect(result).toMatch(/^SKU-\d+$/);
  });
  it('checks suspended tenants on requests and refresh', async () => {
    const login = await request(app).post('/api/v1/auth/login').send({ identifier: other.email, password: 'Test-only-Password-123', portal: 'SUPER_ADMIN', tenantSlug: 'step3-b' });
    expect(login.status).toBe(200);
    await base.tenant.update({ where: { id: b }, data: { status: 'SUSPENDED' } });
    expect((await get('/branches', token(other))).status).toBe(401);
    expect((await request(app).post('/api/v1/auth/refresh').set('Cookie', login.headers['set-cookie'])).status).toBe(401);
    await base.tenant.update({ where: { id: b }, data: { status: 'ACTIVE' } });
  });
  it('rotates refresh tokens once and keeps tenant context', async () => {
    const login = await request(app).post('/api/v1/auth/login').send({ identifier: other.email, password: 'Test-only-Password-123', portal: 'SUPER_ADMIN' });
    expect(login.status).toBe(200);
    const cookie = login.headers['set-cookie'];
    const responses = await Promise.all([1,2].map(() => request(app).post('/api/v1/auth/refresh').set('Cookie', cookie)));
    expect(responses.map(r => r.status).sort()).toEqual([200,401]);
    const success = responses.find(r => r.status === 200);
    expect(JSON.stringify(success.body)).toContain(b);
  });
  it('revokes logout without tenant context, clears the cookie, and is idempotent', async () => {
    const login = await request(app).post('/api/v1/auth/login').send({ identifier: other.email, password: 'Test-only-Password-123', portal: 'SUPER_ADMIN', tenantSlug: 'step3-b' });
    expect(login.status).toBe(200);
    const cookie = login.headers['set-cookie'];

    const logout = await request(app).post('/api/v1/auth/logout').set('Cookie', cookie);
    expect(logout.status).toBe(200);
    expect(logout.headers['set-cookie']?.join(';')).toContain('refreshToken=;');

    expect((await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie)).status).toBe(401);
    expect((await request(app).post('/api/v1/auth/logout').set('Cookie', cookie)).status).toBe(200);
    expect((await request(app).post('/api/v1/auth/logout')).status).toBe(200);
  });
  it('keeps role dashboards and finance/search/report endpoints operational', async () => {
    for (const path of ['/dashboard/super-admin', '/invoices', '/appointments', '/clients', '/inventory/items', '/suppliers', '/reports/sales-invoices']) {
      const response = await get(path);
      expect(response.status, path + ': ' + JSON.stringify(response.body)).toBe(200);
      expect(JSON.stringify(response.body)).not.toContain('Isolation B');
    }
  }, 30000);
  it('enforces ownership independently in PostgreSQL', async () => {
    await expect(base.inventoryItem.update({ where: { id: item.id }, data: { tenantId: a } })).rejects.toBeDefined();
    await expect(base.taxRule.create({ data: { tenantId: a, branchId: 'branch-1', name: 'Cross tenant relation', rate: 0, branches: { connect: { id: branch.id } } } })).rejects.toBeDefined();
    await expect(base.client.create({ data: { tenantId: a, branchId: branch.id, name: 'Cross tenant client', phone: '0', phoneNormalized: '0' } })).rejects.toBeDefined();
  });
  it('blocks child IDs across tenants and retains scoped nested creates', async () => {
    const line = await base.bookingItem.findFirst();
    expect(await scoped(b, () => prisma.bookingItem.findUnique({ where: { id: line.id } }))).toBeNull();
    await expect(scoped(b, () => prisma.bookingItem.update({ where: { id: line.id }, data: { name: 'Intrusion' } }))).rejects.toMatchObject({ code: 'P2025' });
    await scoped(b, async () => {
      const category = await prisma.serviceCategory.create({ data: { branchId: branch.id, name: 'Nested ' + Date.now() } });
      const service = await prisma.service.create({ data: { branchId: branch.id, categoryId: category.id, code: 'TEST-' + Date.now(), name: 'Test service', durationMinutes: 30, price: 100 } });
      const pack = await prisma.package.create({ data: { branchId: branch.id, code: 'PKG-' + Date.now(), name: 'Test nested', price: 100, components: { create: [{ serviceId: service.id, quantity: 1, allocationPercentage: 100 }] } }, include: { components: true } });
      expect(pack.tenantId).toBe(b);
      expect(pack.components).toHaveLength(1);
    });
  });
  it('keeps branch admins restricted and staff personal dashboards working', async () => {
    const admin = await base.user.findFirst({ where: { tenantId: a, role: 'ADMIN', isActive: true, branchId: 'branch-1' } });
    expect([403,404]).toContain((await get('/branches/' + branch.id, token(admin))).status);
    const staffUser = await base.user.findFirst({ where: { tenantId: a, role: 'STAFF', isActive: true, staff: { isActive: true, hasPortalAccess: true } } });
    const dashboard = await get('/dashboard/staff', token(staffUser));
    expect(dashboard.status, JSON.stringify(dashboard.body)).toBe(200);
    expect((await get('/dashboard/super-admin', token(staffUser))).status).toBe(403);
  });
  it('namespaces dashboard caches and invalidates after writes', async () => {
    const before = tenantCacheRevision(b);
    await scoped(b, () => prisma.inventoryItem.update({ where: { id: item.id }, data: { name: 'Isolation B Product' } }));
    expect(tenantCacheRevision(b)).toBeGreaterThan(before);
    const response = await get('/dashboard/super-admin', token(other));
    expect(response.status).toBe(200);
    expect(JSON.stringify(response.body)).not.toContain('Gulberg');
  });
  it('keeps idempotent posting atomic and scoped under concurrent retries', async () => scoped(b, async () => {
    const key = 'isolated-post-' + Date.now();
    const actor = { ...other, tenantId: b };
    const request = { key, route: 'STEP3_TEST', hash: 'same-payload' };
    let calls = 0;
    const work = async tx => {
      calls++;
      const row = await tx.systemSetting.create({ data: { key, value: 'posted' } });
      return { key: row.key };
    };
    const results = await Promise.all([paymentPosting(actor, request, work), paymentPosting(actor, request, work)]);
    expect(results[0]).toEqual(results[1]);
    expect(calls).toBe(1);
    expect(await prisma.idempotencyKey.count({ where: { key: `${b}:${other.id}:${key}` } })).toBe(1);
    await expect(paymentPosting(actor, { ...request, hash: 'different' }, work)).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
  }));
  it('posts a real isolated POS invoice once with unchanged house-service calculations', async () => {
    const service = await base.service.findFirst({ where: { tenantId: b } });
    const key = 'pos-' + Date.now();
    const payload = { branchId: branch.id, clientName: 'Isolated credit customer', clientPhone: '03009998888', applyTax: false, cartItems: [{ type: 'SERVICE', item: { id: service.id, price: 100 }, quantity: 1, staffId: 'house' }], payments: [] };
    const post = () => request(app).post('/api/v1/pos/invoices/checkout').set('Authorization', `Bearer ${token(other)}`).set('Idempotency-Key', key).send(payload);
    const first = await post();
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const second = await post();
    expect(second.status).toBe(201);
    expect(second.body.data.id).toBe(first.body.data.id);
    const invoice = await base.invoice.findUnique({ where: { id: first.body.data.id } });
    expect(invoice.tenantId).toBe(b);
    expect(Number(invoice.total)).toBe(100);
    expect(Number(invoice.amountDue)).toBe(100);
    expect((await get('/invoices/' + invoice.id)).status).toBe(404);
  });
  it('resolves public tenant context safely by slug and omits internal IDs', async () => {
    const slugRow = await base.tenant.findUnique({ where: { id: b }, select: { slug: true, name: true } });
    const withSlug = await request(app).get(`/api/v1/auth/tenant-context?tenant=${slugRow.slug}`);
    expect(withSlug.status).toBe(200);
    expect(withSlug.body.data.resolved).toBe(true);
    expect(withSlug.body.data.slug).toBe(slugRow.slug);
    expect(withSlug.body.data.name).toBe(slugRow.name);
    expect(withSlug.body.data.id).toBeUndefined();
    expect(withSlug.body.data.tenantId).toBeUndefined();

    const missing = await request(app).get('/api/v1/auth/tenant-context?tenant=nonexistent-salon-slug');
    expect(missing.status).toBe(200);
    expect(missing.body.data.resolved).toBe(false);
    expect(missing.body.data.notFound).toBe(true);

    const noHint = await request(app).get('/api/v1/auth/tenant-context');
    expect(noHint.status).toBe(200);
    expect(noHint.body.data.resolved).toBe(false);

    const meB = await get('/auth/me', token(other));
    expect(meB.status).toBe(200);
    expect(meB.body.data.tenant?.slug).toBe(slugRow.slug);

    const meA = await get('/auth/me');
    expect(meA.status).toBe(200);
    expect(meA.body.data.tenant?.slug).toBe('gulberg-flagship-lounge');
    expect(meA.body.data.entitlement?.subscriptionStatus).toBe('ACTIVE');
  });
});
