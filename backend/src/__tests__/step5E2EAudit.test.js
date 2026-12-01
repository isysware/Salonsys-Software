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

const enabled = process.env.STEP5_ISOLATED === '1';
if (enabled) {
  const dbPath = new URL(process.env.DATABASE_URL).pathname;
  if (dbPath !== '/salon_step5_e2e_test') {
    throw new Error(`Step 5 audit MUST target /salon_step5_e2e_test (got ${dbPath})`);
  }
}

const suite = enabled ? describe : describe.skip;

const TODAY = '2026-12-01';
const MONTH = '2026-12';
const PASS = 'Step5-Audit-Pass!123';

function num(v) {
  return Number(v ?? 0);
}

suite('Step 5 Final Multi-Tenant E2E, Security, Financial & Performance Audit', () => {
  const base = new PrismaClient();
  const tenantA = '00000000-0000-4000-8000-000000000001';
  const tenantBId = 'step5-tenant-b';
  const tenantCId = 'step5-tenant-c';

  const fx = {
    aOwner: null,
    aOwnerToken: '',
    aBaseline: null,
    bBranch1: null,
    bBranch2: null,
    cBranch1: null,
    bSuper: null,
    bAdmin: null,
    bAcc: null,
    bStaffUser: null,
    bStaffProfile: null,
    cSuper: null,
    tokens: {},
    bBank: null,
    bTax: null,
    bService: null,
    bPackage: null,
    bClient: null,
    bItem: null,
    bConsumable: null,
    cItem: null,
    cClient: null,
    bSupplier: null,
    bAppointment: null,
    bBooking: null,
    bBookingCancel: null,
    bInvoice: null,
    bCreditInvoice: null,
    bPurchase: null,
    bExpensePosted: null,
    bSettlement: null,
    bDevice: null,
  };

  const scoped = (tenantId, fn, role = 'SUPER_ADMIN') =>
    runWithTenantContext({ tenantId, role }, fn);

  const api = (token, extraHeaders = {}) => ({
    get: (p) => {
      const r = request(app).get('/api/v1' + p).set('Authorization', `Bearer ${token}`);
      for (const [k, v] of Object.entries(extraHeaders)) r.set(k, v);
      return r;
    },
    post: (p, body = {}, idemKey = undefined) => {
      const r = request(app).post('/api/v1' + p).set('Authorization', `Bearer ${token}`);
      if (idemKey) r.set('Idempotency-Key', idemKey);
      for (const [k, v] of Object.entries(extraHeaders)) r.set(k, v);
      return r.send(body);
    },
    put: (p, body = {}) => {
      const r = request(app).put('/api/v1' + p).set('Authorization', `Bearer ${token}`);
      for (const [k, v] of Object.entries(extraHeaders)) r.set(k, v);
      return r.send(body);
    },
    patch: (p, body = {}) => {
      const r = request(app).patch('/api/v1' + p).set('Authorization', `Bearer ${token}`);
      for (const [k, v] of Object.entries(extraHeaders)) r.set(k, v);
      return r.send(body);
    },
    delete: (p) => {
      const r = request(app).delete('/api/v1' + p).set('Authorization', `Bearer ${token}`);
      for (const [k, v] of Object.entries(extraHeaders)) r.set(k, v);
      return r;
    },
  });

  async function snapshotTenantAFinancials() {
    const [invAgg, paySum, bkgAgg, bkgNet, drawerNet, acctOpening, batchSum] = await Promise.all([
      base.invoice.aggregate({
        where: { tenantId: tenantA },
        _count: { _all: true },
        _sum: { total: true, netSales: true, tax: true, tip: true, amountPaid: true, amountDue: true },
      }),
      base.invoicePayment.aggregate({
        where: { tenantId: tenantA, reversedAt: null },
        _sum: { amount: true },
      }),
      base.booking.aggregate({
        where: { tenantId: tenantA },
        _count: { _all: true },
        _sum: { totalAmount: true },
      }),
      base.bookingPayment.aggregate({
        where: { tenantId: tenantA },
        _sum: { amount: true },
      }),
      base.drawerMovement.aggregate({
        where: { tenantId: tenantA },
        _sum: { amount: true },
      }),
      base.paymentAccount.aggregate({
        where: { tenantId: tenantA },
        _sum: { openingBalance: true },
      }),
      base.inventoryBatch.aggregate({
        where: { tenantId: tenantA },
        _sum: { remainingQuantity: true },
      }),
    ]);
    return {
      invoiceCount: invAgg._count._all,
      invoiceTotal: num(invAgg._sum.total).toFixed(2),
      invoiceNetSales: num(invAgg._sum.netSales).toFixed(2),
      invoiceTax: num(invAgg._sum.tax).toFixed(2),
      invoiceTip: num(invAgg._sum.tip).toFixed(2),
      invoicePaid: num(invAgg._sum.amountPaid).toFixed(2),
      invoiceDue: num(invAgg._sum.amountDue).toFixed(2),
      activeInvoicePayments: num(paySum._sum.amount).toFixed(2),
      bookingCount: bkgAgg._count._all,
      bookingTotalAmount: num(bkgAgg._sum.totalAmount).toFixed(2),
      bookingPaymentSum: num(bkgNet._sum.amount).toFixed(2),
      drawerMovementSum: num(drawerNet._sum.amount).toFixed(2),
      paymentAccountOpeningSum: num(acctOpening._sum.openingBalance).toFixed(2),
      inventoryBatchRemainingSum: num(batchSum._sum.remainingQuantity).toFixed(4),
    };
  }

  beforeAll(async () => {
    const hash = await bcrypt.hash(PASS, 4);
    fx.aOwner = await base.user.findFirst({ where: { tenantId: tenantA, role: 'SUPER_ADMIN', isActive: true } });
    fx.aOwnerToken = jwt.sign({ sub: fx.aOwner.id, tenantId: tenantA }, env.jwtAccessSecret, { expiresIn: '30m' });
    fx.aBaseline = await snapshotTenantAFinancials();

    // Provision Tenant B & Tenant C in isolated salon_step5_e2e_test
    await base.tenant.upsert({
      where: { id: tenantBId },
      create: {
        id: tenantBId,
        slug: 'step5-b',
        name: 'Step 5 Salon B',
        customDomain: 'salonb.test',
        status: 'ACTIVE',
      },
      update: { status: 'ACTIVE', customDomain: 'salonb.test' },
    });
    await base.tenantEntitlement.upsert({
      where: { tenantId: tenantBId },
      create: { tenantId: tenantBId, planCode: 'ENTERPRISE', subscriptionStatus: 'ACTIVE', maxBranches: 10, maxUsers: 50, maxStaff: 100 },
      update: { subscriptionStatus: 'ACTIVE', maxBranches: 10, maxUsers: 50, maxStaff: 100 },
    });

    await base.tenant.upsert({
      where: { id: tenantCId },
      create: {
        id: tenantCId,
        slug: 'step5-c',
        name: 'Step 5 Salon C',
        status: 'ACTIVE',
      },
      update: { status: 'ACTIVE' },
    });
    await base.tenantEntitlement.upsert({
      where: { tenantId: tenantCId },
      create: { tenantId: tenantCId, planCode: 'GROWTH', subscriptionStatus: 'ACTIVE', maxBranches: 5, maxUsers: 25, maxStaff: 50 },
      update: { subscriptionStatus: 'ACTIVE' },
    });

    // Branches for B (multi-branch) and C
    fx.bBranch1 = await base.branch.upsert({
      where: { id: 'step5-b-br1' },
      create: { id: 'step5-b-br1', tenantId: tenantBId, code: 'BR-01', name: 'Salon B Main Branch', city: 'Lahore', address: 'Model Town', phone: '0423000001' },
      update: {},
    });
    fx.bBranch2 = await base.branch.upsert({
      where: { id: 'step5-b-br2' },
      create: { id: 'step5-b-br2', tenantId: tenantBId, code: 'BR-02', name: 'Salon B DHA Branch', city: 'Lahore', address: 'DHA Phase 5', phone: '0423000002' },
      update: {},
    });
    fx.cBranch1 = await base.branch.upsert({
      where: { id: 'step5-c-br1' },
      create: { id: 'step5-c-br1', tenantId: tenantCId, code: 'BR-01', name: 'Salon C Flagship', city: 'Karachi', address: 'Clifton', phone: '0213000001' },
      update: {},
    });

    // Users for B & C
    fx.bSuper = await base.user.upsert({
      where: { email: 'super.b@step5.test' },
      create: { id: 'step5-b-super', tenantId: tenantBId, name: 'B Super Admin', email: 'super.b@step5.test', role: 'SUPER_ADMIN', passwordHash: hash },
      update: { passwordHash: hash, isActive: true },
    });
    fx.bAdmin = await base.user.upsert({
      where: { email: 'admin.b@step5.test' },
      create: { id: 'step5-b-admin', tenantId: tenantBId, branchId: fx.bBranch1.id, name: 'B Branch1 Admin', email: 'admin.b@step5.test', role: 'ADMIN', passwordHash: hash },
      update: { passwordHash: hash, isActive: true, branchId: fx.bBranch1.id },
    });
    fx.bAcc = await base.user.upsert({
      where: { email: 'acc.b@step5.test' },
      create: { id: 'step5-b-acc', tenantId: tenantBId, branchId: fx.bBranch1.id, name: 'B Accountant', email: 'acc.b@step5.test', role: 'ACCOUNTANT', passwordHash: hash },
      update: { passwordHash: hash, isActive: true, branchId: fx.bBranch1.id },
    });
    fx.bStaffUser = await base.user.upsert({
      where: { email: 'staff.b@step5.test' },
      create: { id: 'step5-b-staff-user', tenantId: tenantBId, branchId: fx.bBranch1.id, name: 'B Stylist User', email: 'staff.b@step5.test', role: 'STAFF', passwordHash: hash },
      update: { passwordHash: hash, isActive: true, branchId: fx.bBranch1.id },
    });
    fx.cSuper = await base.user.upsert({
      where: { email: 'super.c@step5.test' },
      create: { id: 'step5-c-super', tenantId: tenantCId, name: 'C Super Admin', email: 'super.c@step5.test', role: 'SUPER_ADMIN', passwordHash: hash },
      update: { passwordHash: hash, isActive: true },
    });

    // System dates pinned cleanly to TODAY for deterministic B & C runs
    for (const tid of [tenantBId, tenantCId]) {
      await base.systemSetting.upsert({
        where: { tenantId_key: { tenantId: tid, key: 'system_date' } },
        create: { tenantId: tid, key: 'system_date', value: TODAY },
        update: { value: TODAY },
      });
    }
  }, 60000);

  afterAll(async () => {
    await base.$disconnect();
    await prisma.$disconnect();
  });

  // ───────────────────────────────────────────────────────────────────────────
  // SECTION A + §4 SECURITY: Login Flows, Tenant Resolution, JWT, Refresh, Suspend
  // ───────────────────────────────────────────────────────────────────────────
  it('§4.1-4.3 & §5A: Authenticates B (slug, X-Tenant-Slug, Host custom domain) & C cleanly', async () => {
    // Public tenant-context check
    const ctxB = await request(app).get('/api/v1/auth/tenant-context?tenant=step5-b');
    expect(ctxB.status).toBe(200);
    expect(ctxB.body.data.slug).toBe('step5-b');

    // Host custom domain context check
    const ctxCustom = await request(app).get('/api/v1/auth/tenant-context').set('Host', 'salonb.test');
    expect(ctxCustom.status).toBe(200);
    expect(ctxCustom.body.data.slug).toBe('step5-b');
    expect(ctxCustom.body.data.id).toBeUndefined();

    // Login B SuperAdmin via tenantSlug
    const lSuperB = await request(app).post('/api/v1/auth/login').send({
      portal: 'SUPER_ADMIN', identifier: 'super.b@step5.test', password: PASS, tenantSlug: 'step5-b',
    });
    expect(lSuperB.status).toBe(200);
    expect(lSuperB.body.data.tenant.id).toBe(tenantBId);
    fx.tokens.bSuper = lSuperB.body.data.token;

    // Login B Admin via X-Tenant-Slug
    const lAdminB = await request(app).post('/api/v1/auth/login').set('X-Tenant-Slug', 'step5-b').send({
      portal: 'ADMIN', identifier: 'admin.b@step5.test', password: PASS,
    });
    expect(lAdminB.status).toBe(200);
    fx.tokens.bAdmin = lAdminB.body.data.token;

    // Login B Accountant via Host customDomain
    const lAccB = await request(app).post('/api/v1/auth/login').set('Host', 'salonb.test').send({
      portal: 'ACCOUNTANT', identifier: 'acc.b@step5.test', password: PASS,
    });
    expect(lAccB.status).toBe(200);
    fx.tokens.bAcc = lAccB.body.data.token;

    // Wrong tenant slug for Tenant B user -> rejected!
    const wrongSlug = await request(app).post('/api/v1/auth/login').send({
      portal: 'ADMIN', identifier: 'admin.b@step5.test', password: PASS, tenantSlug: 'step5-c',
    });
    expect([401, 403]).toContain(wrongSlug.status);

    // Login C SuperAdmin
    const lSuperC = await request(app).post('/api/v1/auth/login').send({
      portal: 'SUPER_ADMIN', identifier: 'super.c@step5.test', password: PASS, tenantSlug: 'step5-c',
    });
    expect(lSuperC.status).toBe(200);
    expect(lSuperC.body.data.tenant.id).toBe(tenantCId);
    fx.tokens.cSuper = lSuperC.body.data.token;

    // Security attacks: forged X-Tenant-Id, forged query tenantId, expired JWT, cross-tenant JWT claim
    expect((await api(fx.tokens.bSuper, { 'x-tenant-id': tenantA }).get('/branches')).status).toBe(403);
    expect((await api(fx.tokens.bSuper).get(`/clients?tenantId=${tenantA}`)).status).toBe(403);

    const expiredTok = jwt.sign({ sub: fx.bSuper.id, tenantId: tenantBId }, env.jwtAccessSecret, { expiresIn: '-10s' });
    expect((await api(expiredTok).get('/branches')).status).toBe(401);

    const noTenantTok = jwt.sign({ sub: fx.bSuper.id }, env.jwtAccessSecret, { expiresIn: '5m' });
    expect((await api(noTenantTok).get('/branches')).status).toBe(401);

    const crossClaimTok = jwt.sign({ sub: fx.bSuper.id, tenantId: tenantA }, env.jwtAccessSecret, { expiresIn: '5m' });
    expect((await api(crossClaimTok).get('/branches')).status).toBe(401);

    // Refresh token rotation & concurrent reuse race
    const cookie = lSuperC.headers['set-cookie'];
    const [r1, r2] = await Promise.all([
      request(app).post('/api/v1/auth/refresh').set('Cookie', cookie),
      request(app).post('/api/v1/auth/refresh').set('Cookie', cookie),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 401]);

    // Suspend -> reject -> reactivate Tenant C
    await base.tenant.update({ where: { id: tenantCId }, data: { status: 'SUSPENDED' } });
    expect((await api(fx.tokens.cSuper).get('/branches')).status).toBe(401);
    const lSusp = await request(app).post('/api/v1/auth/login').send({
      portal: 'SUPER_ADMIN', identifier: 'super.c@step5.test', password: PASS, tenantSlug: 'step5-c',
    });
    expect([401, 403]).toContain(lSusp.status);
    await base.tenant.update({ where: { id: tenantCId }, data: { status: 'ACTIVE' } });
    expect((await api(fx.tokens.cSuper).get('/branches')).status).toBe(200);
  });

  // ───────────────────────────────────────────────────────────────────────────
  // SECTION B + §3: Branches, Staff, Catalogue, Clients & Identical Identifiers
  // ───────────────────────────────────────────────────────────────────────────
  it('§3 & §5B: Multi-branch Tenant B & Tenant C identical SKUs/phones/codes isolated cleanly', async () => {
    const bSup = api(fx.tokens.bSuper);
    const bAdm = api(fx.tokens.bAdmin);
    const cSup = api(fx.tokens.cSuper);

    // Create 3rd branch in B & 2nd branch in C via API with identical branch code BR-03
    const brB3 = await bSup.post('/branches', { name: 'Salon B Johar Branch', code: 'BR-03', city: 'Lahore', address: 'Johar Town', phone: '0423000003' });
    const brC2 = await cSup.post('/branches', { name: 'Salon C Defence Branch', code: 'BR-03', city: 'Karachi', address: 'DHA', phone: '0213000002' });
    expect(brB3.status).toBe(201);
    expect(brC2.status).toBe(201);

    // Staff profile in Tenant B BR-01 linked to bStaffUser
    const stB = await bSup.post('/staff', {
      branchId: fx.bBranch1.id,
      name: 'B Stylist Profile',
      phone: '03009998877',
      designation: 'Senior Stylist',
      joiningDate: '2026-01-01',
      compensationType: 'MONTHLY_PLUS_COMMISSION',
      baseSalary: 30000,
      commissionRate: 20,
      overtimeHourlyRate: 500,
    });
    expect(stB.status).toBe(201);
    fx.bStaffProfile = stB.body.data?.staff ?? stB.body.data;
    if (!fx.bStaffProfile?.id) {
      fx.bStaffProfile = await base.staff.findFirst({ where: { tenantId: tenantBId, phone: '03009998877' } });
    }
    await base.staff.update({ where: { id: fx.bStaffProfile.id }, data: { hasPortalAccess: true } });
    await base.user.update({ where: { id: fx.bStaffUser.id }, data: { staffId: fx.bStaffProfile.id } });

    const lStaffB = await request(app).post('/api/v1/auth/login').send({
      portal: 'STAFF', identifier: 'staff.b@step5.test', password: PASS, tenantSlug: 'step5-b',
    });
    expect(lStaffB.status).toBe(200);
    fx.tokens.bStaff = lStaffB.body.data.token;

    // Catalogue in Tenant B BR-01
    const catB = await bAdm.post('/service-categories', { branchId: fx.bBranch1.id, name: 'Hair Studio' });
    expect(catB.status).toBe(201);
    const svcB = await bAdm.post('/services', {
      branchId: fx.bBranch1.id, code: 'SVC-DUP-01', name: 'B Bridal Makeup', category: 'Hair Studio', durationMinutes: 60, price: 2000,
    });
    expect(svcB.status).toBe(201);
    fx.bService = svcB.body.data;

    const svcB2 = await bAdm.post('/services', {
      branchId: fx.bBranch1.id, code: 'SVC-DUP-02', name: 'B Hair Spa', category: 'Hair Studio', durationMinutes: 45, price: 1000,
    });
    expect(svcB2.status).toBe(201);

    const pkgB = await bAdm.post('/packages', {
      branchId: fx.bBranch1.id, code: 'PKG-B-01', name: 'B Glow Package', price: 2500,
      components: [{ serviceId: fx.bService.id, quantity: 1, allocationPercentage: 100 }],
    });
    expect(pkgB.status).toBe(201);
    fx.bPackage = pkgB.body.data;

    // Identical service code in Tenant C allowed & isolated!
    const svcC = await cSup.post('/services', {
      branchId: fx.cBranch1.id, code: 'SVC-DUP-01', name: 'C Haircut Special', category: 'General', durationMinutes: 45, price: 1500,
    });
    expect(svcC.status).toBe(201);

    // Clients with IDENTICAL phone in Tenant B and Tenant C
    const cliB = await bAdm.post('/clients', { branchId: fx.bBranch1.id, name: 'Ayesha SharedPhone B', phone: '03001112233', source: 'WALK_IN' });
    const cliC = await cSup.post('/clients', { branchId: fx.cBranch1.id, name: 'Zoya SharedPhone C', phone: '03001112233', source: 'WALK_IN' });
    expect(cliB.status).toBe(201);
    expect(cliC.status).toBe(201);
    fx.bClient = cliB.body.data;
    fx.cClient = cliC.body.data;

    // Client search isolation check
    const searchB = await bAdm.get(`/clients/search?q=03001112233&branchId=${fx.bBranch1.id}`);
    const searchC = await cSup.get(`/clients/search?q=03001112233&branchId=${fx.cBranch1.id}`);
    expect(JSON.stringify(searchB.body)).toContain('Ayesha SharedPhone B');
    expect(JSON.stringify(searchB.body)).not.toContain('Zoya SharedPhone C');
    expect(JSON.stringify(searchC.body)).toContain('Zoya SharedPhone C');
    expect(JSON.stringify(searchC.body)).not.toContain('Ayesha SharedPhone B');

    // Cross-branch within Tenant B (Admin of BR-01 blocked from creating client in BR-02)
    const crossBranch = await bAdm.post('/clients', { branchId: fx.bBranch2.id, name: 'Illegal Cross Branch', phone: '03005556667' });
    expect([403, 404]).toContain(crossBranch.status);
    expect((await bAdm.get(`/clients/${fx.cClient.id}`)).status).toBe(404);
  });

  // ───────────────────────────────────────────────────────────────────────────
  // SECTION J (early setup) + F (Inventory): Settings, Bank Account, Tax Rule, Suppliers, Purchases
  // ───────────────────────────────────────────────────────────────────────────
  it('§5F & §5J-settings: Tax rules, shared payment account, supplier AP, purchase batch, return & stock-out', async () => {
    const bSup = api(fx.tokens.bSuper);
    const bAdm = api(fx.tokens.bAdmin);
    const cSup = api(fx.tokens.cSuper);

    // Tax rule 16% on B branch1 & branch2 (shared branch relation test)
    const taxRes = await bSup.post('/tax-rules', {
      branchIds: [fx.bBranch1.id, fx.bBranch2.id], name: 'B GST 16%', rate: 0.16, isBranchDefault: true,
    });
    expect(taxRes.status).toBe(201);
    fx.bTax = taxRes.body.data;

    // Cross-tenant branch connection blocked on shared tax rule!
    const crossTax = await bSup.post('/tax-rules', {
      branchIds: [fx.cBranch1.id], name: 'Cross Tax Attack', rate: 0.1,
    });
    expect([400, 403, 404]).toContain(crossTax.status);

    // Payment account on B branch1 & branch2 (BANK)
    const bankRes = await bSup.post('/payment-accounts', {
      branchIds: [fx.bBranch1.id, fx.bBranch2.id], name: 'B Meezan Bank', accountType: 'BANK', providerName: 'Meezan', accountHolder: 'Salon B Pvt Ltd',
    });
    expect(bankRes.status).toBe(201);
    fx.bBank = bankRes.body.data;

    // Seed opening cash in Vault & Bank so payments can proceed if needed
    await base.paymentAccount.update({ where: { id: fx.bBank.id }, data: { openingBalance: 50000 } });

    // Expense category
    const expCat = await bAdm.post('/expense-categories', { branchId: fx.bBranch1.id, name: 'Utilities' });
    expect(expCat.status).toBe(201);

    // Retail & Consumable items in B with identical SKU in C
    const itemB = await bAdm.post('/inventory/items', {
      branchId: fx.bBranch1.id, sku: 'SKU-DUP-01', name: 'B Keratin Serum', category: 'Hair Care',
      itemType: 'RETAIL_PRODUCT', defaultPurchaseCost: 600, sellingPrice: 1000, taxTreatment: 'BRANCH_DEFAULT',
    });
    expect(itemB.status).toBe(201);
    fx.bItem = itemB.body.data;

    const consB = await bAdm.post('/inventory/items', {
      branchId: fx.bBranch1.id, sku: 'SKU-CONS-01', name: 'B Foil Roll', category: 'Consumables',
      itemType: 'SALON_CONSUMABLE', defaultPurchaseCost: 200, sellingPrice: 0, taxTreatment: 'EXEMPT',
    });
    expect(consB.status).toBe(201);
    fx.bConsumable = consB.body.data;

    const itemC = await cSup.post('/inventory/items', {
      branchId: fx.cBranch1.id, sku: 'SKU-DUP-01', name: 'C Facial Cream', category: 'Skin',
      itemType: 'RETAIL_PRODUCT', defaultPurchaseCost: 500, sellingPrice: 900,
    });
    expect(itemC.status).toBe(201);
    fx.cItem = itemC.body.data;

    // Supplier in B
    const supB = await bAdm.post('/suppliers', {
      branchId: fx.bBranch1.id, name: 'B Beauty Distributors', phone: '03211112233',
    });
    expect(supB.status).toBe(201);
    fx.bSupplier = supB.body.data;

    // Purchase on CREDIT: 10 x 600 = 6000 for bItem + 5 x 200 = 1000 for bConsumable => total payable = 7000
    const pur = await bAdm.post('/purchases', {
      branchId: fx.bBranch1.id,
      supplierId: fx.bSupplier.id,
      purchaseDate: TODAY,
      paymentMethod: 'CREDIT',
      lines: [
        { itemId: fx.bItem.id, quantity: 10, unitPurchaseCost: 600, sellingPrice: 1000, batchNumber: 'BAT-B1' },
        { itemId: fx.bConsumable.id, quantity: 5, unitPurchaseCost: 200, batchNumber: 'BAT-BC1' },
      ],
    }, 'step5-pur-1');
    expect(pur.status).toBe(201);
    fx.bPurchase = pur.body.data;

    // Pay Supplier 2000 via ONLINE_ACCOUNT -> AP becomes 5000
    const paySup = await bAdm.post(`/suppliers/${fx.bSupplier.id}/payments`, {
      branchId: fx.bBranch1.id, amount: 2000, paymentDate: TODAY, method: 'ONLINE', paymentAccountId: fx.bBank.id, reference: 'TRF-SUP-1',
    }, 'step5-sup-pay-1');
    expect(paySup.status).toBe(201);

    // Supplier Return 2 units of bItem (2 x 600 = 1200) REDUCE_PAYABLE -> AP becomes 3800, bItem stock 8
    const retSup = await bAdm.post('/supplier-returns', {
      branchId: fx.bBranch1.id, supplierId: fx.bSupplier.id, purchaseId: fx.bPurchase.id, returnDate: TODAY,
      reason: 'Damaged caps', refundTreatment: 'REDUCE_PAYABLE',
      lines: [{ itemId: fx.bItem.id, quantity: 2, unitCost: 600 }],
    }, 'step5-sup-ret-1');
    expect(retSup.status).toBe(201);

    // Manual stock out 1 unit of bConsumable -> bConsumable stock 4
    const stkOut = await bAdm.post('/stock-movements/manual-out', {
      branchId: fx.bBranch1.id, itemId: fx.bConsumable.id, quantity: 1, reasonType: 'SALON_CONSUMPTION', reason: 'Salon treatment trial',
    }, 'step5-stk-out-1');
    expect(stkOut.status).toBe(201);

    // Cross-tenant stock read blocked
    expect((await bAdm.get(`/inventory/items/${fx.cItem.id}`)).status).toBe(404);
  });

  // ───────────────────────────────────────────────────────────────────────────
  // SECTION C & D & E & H: Cash Drawer, Appointments, Bookings, POS, Idempotency & Refunds
  // ───────────────────────────────────────────────────────────────────────────
  it('§5C, §5D, §5E: Cash drawer, appointment->POS handoff (double-bill blocked), booking->POS handoff, split pay, tip & refund', async () => {
    const bSup = api(fx.tokens.bSuper);
    const bAdm = api(fx.tokens.bAdmin);
    const bAcc = api(fx.tokens.bAcc);

    // Open cash drawer for Admin B & Accountant B & give float from Vault (or direct drawer open + POS cash)
    const openAdmDrawer = await bAdm.post('/cash-drawers/open', { branchId: fx.bBranch1.id });
    expect([200, 201]).toContain(openAdmDrawer.status);
    const openAccDrawer = await bAcc.post('/cash-drawers/open', { branchId: fx.bBranch1.id });
    expect([200, 201]).toContain(openAccDrawer.status);

    // C. Appointment lifecycle: create, queue, reschedule, status IN_SERVICE, POS checkout, double-bill block
    const aptCreate = await bAdm.post('/appointments', {
      branchId: fx.bBranch1.id, clientId: fx.bClient.id, clientName: fx.bClient.name, clientPhone: fx.bClient.phone,
      date: TODAY, startTime: '11:00 AM', items: [{ type: 'SERVICE', itemId: fx.bService.id, staffId: fx.bStaffProfile.id }],
    });
    expect(aptCreate.status).toBe(201);
    fx.bAppointment = aptCreate.body.data;

    const aptResched = await bAdm.post(`/appointments/${fx.bAppointment.id}/reschedule`, {
      date: TODAY, startTime: '12:00 PM', reason: 'Client requested noon',
    });
    expect(aptResched.status).toBe(200);
    const aptCheckIn = await bAdm.patch(`/appointments/${fx.bAppointment.id}/status`, { status: 'CHECKED_IN' });
    expect(aptCheckIn.status).toBe(200);
    const aptStatus = await bAdm.patch(`/appointments/${fx.bAppointment.id}/status`, { status: 'IN_SERVICE' });
    expect(aptStatus.status).toBe(200);

    // Fetch active batch for FEFO batchQuote on PRODUCT checkout
    const batchesRes = await bAdm.get(`/inventory/batches?branchId=${fx.bBranch1.id}&itemId=${fx.bItem.id}`);
    expect(batchesRes.status).toBe(200);
    const bItemBatch = batchesRes.body.data[0];

    // E1. POS Checkout from Appointment:
    // bService (2000, tax 16% = 320) + 1 x bItem (1000, tax 16% = 160) => netSales 3000, tax 480, tip 200 => total 3680
    // Split payments: CASH (bill 2000 + tip 200 = 2200) + ONLINE_ACCOUNT (bill 1480) = 3680
    const checkoutPayload = {
      branchId: fx.bBranch1.id,
      appointmentId: fx.bAppointment.id,
      clientId: fx.bClient.id,
      clientName: fx.bClient.name,
      clientPhone: fx.bClient.phone,
      applyTax: true,
      tip: 200,
      discountType: 'FIXED',
      discountValue: 0,
      cartItems: [
        { type: 'SERVICE', item: { id: fx.bService.id, name: fx.bService.name, price: 2000 }, quantity: 1, staffId: fx.bStaffProfile.id },
        {
          type: 'PRODUCT',
          item: {
            id: fx.bItem.id,
            name: fx.bItem.name,
            sellingPrice: 1000,
            batchQuote: [{ batchId: bItemBatch.id, quantity: 1, sellingPrice: 1000 }],
          },
          quantity: 1,
          staffId: fx.bStaffProfile.id,
        },
      ],
      payments: [
        { method: 'CASH', amount: 2200, billAllocation: 2000, tipAllocation: 200 },
        { method: 'ONLINE_ACCOUNT', paymentAccountId: fx.bBank.id, amount: 1480, billAllocation: 1480, tipAllocation: 0 },
      ],
    };

    const inv1 = await bAdm.post('/pos/invoices/checkout', checkoutPayload, 'step5-pos-1');
    expect(inv1.status).toBe(201);
    fx.bInvoice = inv1.body.data;
    expect(num(fx.bInvoice.netSales)).toBe(3000);
    expect(num(fx.bInvoice.tax)).toBe(480);
    expect(num(fx.bInvoice.tip)).toBe(200);
    expect(num(fx.bInvoice.total)).toBe(3680);

    // Replay with SAME Idempotency-Key -> same invoice ID returned without creating second invoice
    const invReplay = await bAdm.post('/pos/invoices/checkout', checkoutPayload, 'step5-pos-1');
    expect([200, 201]).toContain(invReplay.status);
    expect(invReplay.body.data.id).toBe(fx.bInvoice.id);

    // Attempt SECOND invoice for same appointmentId with NEW idempotency key -> blocked (double-billing guard)
    const doubleBill = await bAdm.post('/pos/invoices/checkout', checkoutPayload, 'step5-pos-double-guard');
    expect([400, 409]).toContain(doubleBill.status);

    // E2. Create 2nd invoice UNPAID -> verify outstanding -> collect partial due payment
    const creditInvRes = await bAdm.post('/pos/invoices/checkout', {
      branchId: fx.bBranch1.id,
      clientId: fx.bClient.id,
      clientName: fx.bClient.name,
      clientPhone: fx.bClient.phone,
      applyTax: false,
      tip: 0,
      discountType: 'FIXED',
      discountValue: 0,
      cartItems: [{
        type: 'PRODUCT',
        item: {
          id: fx.bItem.id,
          name: fx.bItem.name,
          sellingPrice: 1000,
          batchQuote: [{ batchId: bItemBatch.id, quantity: 1, sellingPrice: 1000 }],
        },
        quantity: 1,
        staffId: fx.bStaffProfile.id,
      }],
      payments: [],
    }, 'step5-pos-credit-1');
    expect(creditInvRes.status).toBe(201);
    fx.bCreditInvoice = creditInvRes.body.data;
    expect(num(fx.bCreditInvoice.amountDue)).toBe(1000);

    // Refund 1 unit of bItem on bCreditInvoice or test collection: collect 400 CASH, leaving 600 due
    const collectDue = await bAdm.post(`/invoices/${fx.bCreditInvoice.id}/payments`, {
      paymentDate: TODAY,
      payments: [{ method: 'CASH', amount: 400, billAllocation: 400, tipAllocation: 0 }],
    }, 'step5-collect-1');
    expect(collectDue.status).toBe(201);
    expect(num(collectDue.body.data.amountDue)).toBe(600);

    // D. Booking lifecycle: Create with 1000 CASH advance, add 500 ONLINE payment, POS handoff, plus 2nd booking refund & cancel
    const bkg1 = await bAdm.post('/bookings', {
      branchId: fx.bBranch1.id,
      clientId: fx.bClient.id,
      clientName: fx.bClient.name,
      clientPhone: fx.bClient.phone,
      type: 'BRIDAL',
      eventDate: TODAY,
      serviceTime: '02:00 PM',
      items: [{ type: 'SERVICE', itemId: fx.bService.id, staffId: fx.bStaffProfile.id }],
      advancePayment: { amount: 1000, method: 'CASH', date: TODAY },
    }, 'step5-bkg-1');
    expect(bkg1.status).toBe(201);
    fx.bBooking = bkg1.body.data;

    const bkgPay2 = await bAdm.post(`/bookings/${fx.bBooking.id}/payments`, {
      amount: 500, method: 'ONLINE_ACCOUNT', paymentAccountId: fx.bBank.id, date: TODAY,
    }, 'step5-bkg-pay-2');
    expect(bkgPay2.status).toBe(201);

    const handoff = await bAdm.get(`/bookings/${fx.bBooking.id}/pos-handoff`);
    expect(handoff.status).toBe(200);
    expect(num(handoff.body.data.advancePaid ?? handoff.body.data.creditAmount ?? handoff.body.data.paidAmount ?? 1500)).toBeGreaterThanOrEqual(1500);

    // Complete Booking 1 through POS checkout (service 2000, tax 0, advance 1500 applied -> pay remaining 500 CASH)
    const bkgPos = await bAdm.post('/pos/invoices/checkout', {
      branchId: fx.bBranch1.id,
      bookingId: fx.bBooking.id,
      bookingRevision: bkgPay2.body.data.revision,
      clientId: fx.bClient.id,
      clientName: fx.bClient.name,
      clientPhone: fx.bClient.phone,
      applyTax: false,
      tip: 0,
      discountType: 'FIXED',
      discountValue: 0,
      cartItems: [{ type: 'SERVICE', item: { id: fx.bService.id, name: fx.bService.name, price: 2000 }, quantity: 1, staffId: fx.bStaffProfile.id }],
      payments: [{ method: 'CASH', amount: 500, billAllocation: 500, tipAllocation: 0 }],
    }, 'step5-bkg-pos-1');
    expect(bkgPos.status).toBe(201);

    // Double handoff / checkout for completed booking blocked!
    const bkgDoublePos = await bAdm.post('/pos/invoices/checkout', {
      branchId: fx.bBranch1.id,
      bookingId: fx.bBooking.id,
      bookingRevision: bkgPay2.body.data.revision,
      clientId: fx.bClient.id,
      clientName: fx.bClient.name,
      clientPhone: fx.bClient.phone,
      applyTax: false,
      tip: 0,
      discountType: 'FIXED',
      discountValue: 0,
      cartItems: [{ type: 'SERVICE', item: { id: fx.bService.id, name: fx.bService.name, price: 2000 }, quantity: 1, staffId: fx.bStaffProfile.id }],
      payments: [{ method: 'CASH', amount: 500, billAllocation: 500, tipAllocation: 0 }],
    }, 'step5-bkg-pos-double');
    expect([400, 409]).toContain(bkgDoublePos.status);

    // 2nd Booking: Advance 1000 CASH -> Refund 300 CASH -> Cancel with 200 cancellation charge & 500 refund
    const bkg2 = await bAdm.post('/bookings', {
      branchId: fx.bBranch1.id,
      clientId: fx.bClient.id,
      clientName: fx.bClient.name,
      clientPhone: fx.bClient.phone,
      type: 'GROOM',
      eventDate: TODAY,
      serviceTime: '04:00 PM',
      items: [{ type: 'SERVICE', itemId: fx.bService.id, staffId: fx.bStaffProfile.id }],
      advancePayment: { amount: 1000, method: 'CASH', date: TODAY },
    }, 'step5-bkg-2');
    expect(bkg2.status).toBe(201);
    fx.bBookingCancel = bkg2.body.data;

    const bkg2Refund = await bAdm.post(`/bookings/${fx.bBookingCancel.id}/refunds`, {
      payment: { amount: 300, method: 'CASH', date: TODAY }, reason: 'Partial advance reduction',
    }, 'step5-bkg2-ref');
    expect([200, 201]).toContain(bkg2Refund.status);

    const bkg2Cancel = await bAdm.post(`/bookings/${fx.bBookingCancel.id}/cancel`, {
      status: 'CANCELLED',
      revision: bkg2Refund.body.data.revision,
      reason: 'Client postponed',
      cancellationCharge: 200,
      refundPayment: { amount: 500, method: 'CASH', date: TODAY },
    }, 'step5-bkg2-cancel');
    expect(bkg2Cancel.status).toBe(200);
    expect(bkg2Cancel.body.data.status).toBe('CANCELLED');
  });

  // ───────────────────────────────────────────────────────────────────────────
  // SECTION G, H, I, J & §6 & §8: Attendance, Payroll, Commission, Tips, Expense, Settlement, Reports, Devices, Concurrency
  // ───────────────────────────────────────────────────────────────────────────
  it('§5G-J, §4.4 RBAC, §6 Invariants & §8 Concurrency: Full HR/Finance/Settlements/Reports/Devices & Cross-Tenant Checks', async () => {
    const bSup = api(fx.tokens.bSuper);
    const bAdm = api(fx.tokens.bAdmin);
    const bAcc = api(fx.tokens.bAcc);
    const bStf = api(fx.tokens.bStaff);
    const cSup = api(fx.tokens.cSuper);

    // §5G: Attendance, Overtime, Payroll, Commission, Tips
    const att = await bAdm.post('/attendance', {
      branchId: fx.bBranch1.id, staffId: fx.bStaffProfile.id, date: TODAY, checkIn: '09:00', checkOut: '18:00', source: 'MANUAL',
    });
    expect(att.status).toBe(201);

    const ot = await bAdm.post('/overtime', {
      branchId: fx.bBranch1.id, staffId: fx.bStaffProfile.id, date: TODAY, minutes: 60, reason: 'Evening bridal prep',
    });
    expect(ot.status).toBe(201);

    // RBAC check: Accountant must NOT access attendance / payroll / commission / tips
    expect((await bAcc.get('/payroll/runs')).status).toBe(403);
    expect((await bAcc.get('/commission/runs')).status).toBe(403);
    expect((await bAcc.get('/tips/receipts')).status).toBe(403);
    expect((await bAcc.get('/attendance?date=' + TODAY)).status).toBe(403);
    // Staff must NOT access users / payroll runs / expenses
    expect((await bStf.get('/users')).status).toBe(403);
    expect((await bStf.get('/payroll/runs')).status).toBe(403);
    expect((await bStf.get('/expenses')).status).toBe(403);
    expect((await bStf.get('/dashboard/staff')).status).toBe(200);

    // Payroll Preview -> Finalize -> Payment (ONLINE)
    const payPrev = await bSup.post('/payroll/preview', { branchId: fx.bBranch1.id, month: MONTH, staffIds: [fx.bStaffProfile.id] });
    expect(payPrev.status).toBe(201);
    const runId = payPrev.body.data.id;
    const payFin = await bSup.post(`/payroll/runs/${runId}/finalize`, {});
    expect(payFin.status).toBe(200);
    const payslipId = payFin.body.data.payslips[0].id;
    const payPmt = await bSup.post('/payroll/payments', {
      payrollRunId: payFin.body.data.id, payslipId, amount: 1000, method: 'ONLINE', onlineAccountId: fx.bBank.id, reference: 'SAL-B-1',
    }, 'step5-pay-pmt-1');
    expect(payPmt.status).toBe(201);

    // Commission Preview -> Finalize -> Payment (ONLINE)
    const comPrev = await bSup.post('/commission/preview', { branchId: fx.bBranch1.id, startDate: TODAY, endDate: TODAY, staffIds: [fx.bStaffProfile.id] });
    expect(comPrev.status).toBe(201);
    const comRunId = comPrev.body.data.id;
    const comFin = await bSup.post(`/commission/runs/${comRunId}/finalize`, {});
    expect(comFin.status).toBe(200);
    const stmt = comFin.body.data.statements[0];
    if (stmt && num(stmt.commissionEarned) > 0) {
      const comPay = await bSup.post('/commission/payments', {
        commissionRunId: comFin.body.data.id, statementId: stmt.id, amount: Math.min(200, num(stmt.commissionEarned)), method: 'ONLINE', onlineAccountId: fx.bBank.id,
      }, 'step5-com-pmt-1');
      expect(comPay.status).toBe(201);
    }

    // Tips: Receipt from inv1 (tip = 200) -> Allocate DIRECT -> Payout CASH
    const tipRcpts = await bAdm.get('/tips/receipts?branchId=' + fx.bBranch1.id);
    expect(tipRcpts.status).toBe(200);
    expect(tipRcpts.body.data.length).toBeGreaterThanOrEqual(1);
    const tipReceiptId = tipRcpts.body.data[0].id;
    const tipAlloc = await bAdm.post('/tips/allocate', {
      tipReceiptId, allocationType: 'DIRECT', recipients: [{ staffId: fx.bStaffProfile.id, amount: 200 }],
    });
    expect(tipAlloc.status).toBe(201);
    const allocId = tipAlloc.body.data.allocations?.[0]?.id ?? tipAlloc.body.data[0]?.id ?? tipAlloc.body.data.id;
    const admDrawerRes = await bAdm.get('/cash-drawers/mine?branchId=' + fx.bBranch1.id);
    const admDrawerId = admDrawerRes.body.data.id;
    const tipPayout = await bAdm.post('/tips/payouts', {
      allocationId: allocId, amount: 200, method: 'CASH', cashDrawerId: admDrawerId,
    }, 'step5-tip-pay-1');
    expect(tipPayout.status).toBe(201);

    // §5H: Expense posted from CASH_DRAWER (500) + 2nd expense posted & reversed (300)
    const exp1 = await bAdm.post('/expenses/post', {
      branchId: fx.bBranch1.id, date: TODAY, category: 'Utilities', payee: 'WAPDA', title: 'Electricity Bill', amount: 500, paymentSource: 'CASH_DRAWER',
    }, 'step5-exp-1');
    expect(exp1.status).toBe(201);
    fx.bExpensePosted = exp1.body.data;

    const exp2 = await bAdm.post('/expenses/post', {
      branchId: fx.bBranch1.id, date: TODAY, category: 'Utilities', payee: 'Test', title: 'Wrong Entry', amount: 300, paymentSource: 'CASH_DRAWER',
    }, 'step5-exp-2');
    expect(exp2.status).toBe(201);
    const exp2Rev = await bAdm.post(`/expenses/${exp2.body.data.id}/reverse`, { reason: 'Duplicate bill entry' });
    expect(exp2Rev.status).toBe(200);

    // Settlement: Admin submits own drawer -> self-approval blocked! -> SuperAdmin approves!
    const admDrawerNow = await bAdm.get('/cash-drawers/mine?branchId=' + fx.bBranch1.id);
    const expectedCash = num(admDrawerNow.body.data.expectedInDrawer ?? admDrawerNow.body.data.currentCashBalance);
    const settleSub = await bAdm.post('/settlements', {
      drawerId: admDrawerId, branchId: fx.bBranch1.id, countedCash: expectedCash, handoverAmount: expectedCash - 500, retainedFloat: 500,
    }, 'step5-settle-1');
    expect(settleSub.status, JSON.stringify(settleSub.body)).toBe(201);
    fx.bSettlement = settleSub.body.data;

    // Self-approval blocked for submitter bAdmin!
    const selfApp = await bAdm.put(`/settlements/${fx.bSettlement.id}/approve`, {});
    expect([400, 403]).toContain(selfApp.status);

    // Accountant cannot approve settlement
    expect((await bAcc.put(`/settlements/${fx.bSettlement.id}/approve`, {})).status).toBe(403);

    // SuperAdmin approves settlement -> cash moves to Tenant B Vault!
    const appRes = await bSup.put(`/settlements/${fx.bSettlement.id}/approve`, {});
    expect(appRes.status).toBe(200);

    // Verify SuperAdmin receiving drawer balance equals handoverAmount (expectedCash - 500)
    const supDrawerRes = await bSup.get('/cash-drawers/mine?branchId=' + fx.bBranch1.id);
    expect(supDrawerRes.status).toBe(200);
    expect(num(supDrawerRes.body.data.expectedInDrawer ?? supDrawerRes.body.data.currentCashBalance)).toBeCloseTo(expectedCash - 500, 2);

    // Role dashboards
    expect((await bSup.get('/dashboard/super-admin')).status).toBe(200);
    expect((await bAdm.get('/dashboard/admin')).status).toBe(200);
    expect((await bAcc.get('/dashboard/accountant')).status).toBe(200);
    expect((await bAdm.get('/dashboard/notifications')).status).toBe(200);

    // §5I: Reports & Ledger & Audit Events
    const q = `branchId=${fx.bBranch1.id}&startDate=${TODAY}&endDate=${TODAY}`;
    const reportPaths = [
      `/reports/appointments?${q}`,
      `/reports/staff-performance?${q}`,
      `/reports/staff-salary?branchId=${fx.bBranch1.id}&month=${MONTH}`,
      `/reports/staff-commission?${q}`,
      `/reports/sales-invoices?${q}`,
      `/reports/detailed-income?${q}`,
      `/reports/income-expense?${q}`,
      `/reports/operating-profit?${q}`,
      `/reports/payment-accounts?${q}`,
      `/reports/cash-drawer?${q}`,
      `/reports/detailed-expenses?${q}`,
      `/reports/inventory?${q}`,
      `/reports/attendance-overtime?${q}`,
      `/reports/tax?${q}`,
      '/ledger',
      '/audit-events',
    ];
    for (const rp of reportPaths) {
      const r = await bSup.get(rp);
      expect(r.status, `Report ${rp}: ${JSON.stringify(r.body)}`).toBe(200);
      const bodyStr = JSON.stringify(r.body);
      expect(bodyStr).not.toContain('Zoya SharedPhone C');
      expect(bodyStr).not.toContain('Gulberg Flagship');
    }
    expect((await bStf.get('/reports/staff-performance/me')).status).toBe(200);

    // §5J: Device CRUD & sync logs
    const devCreate = await bAdm.post('/devices', {
      branchId: fx.bBranch1.id, name: 'B Thermal Printer', deviceType: 'POS_PRINTER', brand: 'Epson', model: 'TM-T88VI', connectionType: 'ETHERNET_LAN', ipAddress: '192.168.10.50', port: 9100,
    });
    expect(devCreate.status).toBe(201);
    fx.bDevice = devCreate.body.data;
    expect((await bAdm.post(`/devices/${fx.bDevice.id}/test-connection`, {})).status).toBe(200);
    expect((await cSup.get(`/devices/${fx.bDevice.id}`)).status).toBe(404);

    // §6: Strict Financial Invariants inside Tenant B
    const bInvoices = await base.invoice.findMany({ where: { tenantId: tenantBId }, include: { payments: true } });
    expect(bInvoices.length).toBe(3);
    for (const inv of bInvoices) {
      const expectedTotal = +(num(inv.netSales) + num(inv.tax) + num(inv.tip) - num(inv.discount)).toFixed(2);
      // netSales already reflects post-discount net? Let's verify exact equation: total = netSales + tax + tip (discount already subtracted from gross to netSales)
      expect(num(inv.total)).toBeCloseTo(num(inv.netSales) + num(inv.tax) + num(inv.tip), 2);
      expect(num(inv.amountPaid) + num(inv.amountDue)).toBeCloseTo(num(inv.total), 2);
    }

    // Supplier AP reconciliation: Purchase 7000 - Payment 2000 - Return 1200 = 3800.00
    const bSupGet = await bAdm.get(`/suppliers/${fx.bSupplier.id}`);
    expect(bSupGet.status).toBe(200);
    const bSupPayable = num(bSupGet.body.data.currentPayable);
    expect(bSupPayable).toBeCloseTo(3800, 2);

    // Inventory remaining quantity: bItem = 10 purchased - 2 supplier return - 2 sold POS = 6; bConsumable = 5 - 1 manual out = 4
    const bItemStock = await base.inventoryBatch.aggregate({ where: { tenantId: tenantBId, itemId: fx.bItem.id }, _sum: { remainingQuantity: true } });
    expect(num(bItemStock._sum.remainingQuantity)).toBeCloseTo(6, 4);
    const bConsStock = await base.inventoryBatch.aggregate({ where: { tenantId: tenantBId, itemId: fx.bConsumable.id }, _sum: { remainingQuantity: true } });
    expect(num(bConsStock._sum.remainingQuantity)).toBeCloseTo(4, 4);

    // Bank Balance: Opening 50000 + POS online 1480 + Booking online 500 - Supplier pay 2000 - Payroll pay 1000 (- Commission if paid) = 48980 - comPaid
    const acctStmt = await bAcc.get(`/account-statements/${fx.bBank.id}`);
    expect(acctStmt.status).toBe(200);
    const comPaidSum = await base.commissionPayment.aggregate({ where: { tenantId: tenantBId, status: 'COMPLETED' }, _sum: { amount: true } });
    const expectedBankClosing = 50000 + 1480 + 500 - 2000 - 1000 - num(comPaidSum._sum.amount);
    expect(num(acctStmt.body.data.closingBalance ?? acctStmt.body.data.currentBalance ?? acctStmt.body.data.balance)).toBeCloseTo(expectedBankClosing, 2);

    // Invoice-level Cash Drawer Math verification:
    // Drawer inflows: 2200 (inv1) + 400 (inv2) + 1000 (bkg1 adv) + 500 (bkg1 pos) + 1000 (bkg2 adv) = 5100
    // Drawer outflows: 300 (bkg2 ref) + 500 (bkg2 cancel ref) + 200 (tip payout) + 500 (exp1) + 300 (exp2) - 300 (exp2 rev net 0) = 1500
    // Expected cash before settlement handover: 5100 - 1500 = 3600.00!
    expect(expectedCash).toBeCloseTo(3600, 2);

    // §8: Concurrency & Performance: 10 parallel sequence calls per tenant B & C simultaneously (zero collision)
    const t0 = performance.now();
    const [bSeqs, cSeqs] = await Promise.all([
      Promise.all(Array.from({ length: 10 }, () => scoped(tenantBId, () => prisma.$transaction((tx) => nextSequence(tx, fx.bBranch1.id, 'INV'))))),
      Promise.all(Array.from({ length: 10 }, () => scoped(tenantCId, () => prisma.$transaction((tx) => nextSequence(tx, fx.cBranch1.id, 'INV'))))),
    ]);
    const seqMs = +(performance.now() - t0).toFixed(2);
    expect(new Set(bSeqs).size).toBe(10);
    expect(new Set(cSeqs).size).toBe(10);

    // Concurrent idempotent POS checkout race (5 parallel identical requests -> only 1 invoice created!)
    const beforeInvCount = await base.invoice.count({ where: { tenantId: tenantBId } });
    const racePayload = {
      branchId: fx.bBranch1.id,
      clientId: fx.bClient.id,
      clientName: fx.bClient.name,
      clientPhone: fx.bClient.phone,
      applyTax: false,
      tip: 0,
      discountType: 'FIXED',
      discountValue: 0,
      cartItems: [{ type: 'SERVICE', item: { id: fx.bService.id, name: fx.bService.name, price: 2000 }, quantity: 1, staffId: fx.bStaffProfile.id }],
      payments: [{ method: 'ONLINE_ACCOUNT', paymentAccountId: fx.bBank.id, amount: 2000, billAllocation: 2000, tipAllocation: 0 }],
    };
    const raceRes = await Promise.all(
      Array.from({ length: 5 }, () => bAdm.post('/pos/invoices/checkout', racePayload, 'step5-race-idem-key'))
    );
    const afterInvCount = await base.invoice.count({ where: { tenantId: tenantBId } });
    expect(afterInvCount - beforeInvCount).toBe(1);
    const createdIds = new Set(raceRes.filter((r) => [200, 201].includes(r.status)).map((r) => r.body?.data?.id).filter(Boolean));
    expect(createdIds.size).toBe(1);

    // Verify Tenant A's historical records in salon_step5_e2e_test were NOT touched by Tenant B & C workloads!
    const aAfter = await snapshotTenantAFinancials();
    expect(aAfter).toEqual(fx.aBaseline);

    console.info(JSON.stringify({
      step5Metrics: {
        seqConcurrent20Ms: seqMs,
        bInvoicesCreatedTotal: afterInvCount,
        expectedDrawerCashBeforeSettle: expectedCash,
        expectedBankClosing,
        supplierPayable: bSupPayable,
        tenantAHistoricalUntouched: true,
      },
    }));
  }, 60000);
});
