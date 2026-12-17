import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { paymentRequestHash } from '../../../lib/paymentPosting.js';

const { mockPrisma, mockTx } = vi.hoisted(() => {
  const tx = {
    $executeRaw: vi.fn(),
    idempotencyKey: { findUnique: vi.fn(), create: vi.fn() },
    booking: { findUnique: vi.fn(), update: vi.fn() },
    bookingPayment: { create: vi.fn() },
    bookingHistory: { create: vi.fn() },
    auditLog: { create: vi.fn() },
    branch: { findUnique: vi.fn() },
    cashDrawer: { findFirst: vi.fn(), create: vi.fn() },
  };
  const prisma = {
    user: { findUnique: vi.fn() },
    booking: { findMany: vi.fn(), findUnique: vi.fn() },
    bookingPayment: { findMany: vi.fn() },
    idempotencyKey: { findUnique: vi.fn(), upsert: vi.fn() },
    $transaction: vi.fn(async (cb) => cb(tx)),
  };
  return { mockPrisma: prisma, mockTx: tx };
});

vi.mock('../../../config/prisma.js', () => ({ default: mockPrisma }));

import { env } from '../../../config/env.js';
import app from '../../../app.js';

const signToken = (sub) => jwt.sign({ sub, tenantId: 'tenant-test' }, env.jwtAccessSecret, { expiresIn: '15m' });

const adminBranch1 = {
  id: 'user-admin-1',
  name: 'Gulberg Admin',
  email: 'admin@example.com',
  role: 'ADMIN',
  tenantId: 'tenant-test',
  tenant: {
    id: 'tenant-test', slug: 'test', name: 'Test', status: 'ACTIVE', isActive: true,
    entitlement: { subscriptionStatus: 'ACTIVE', enabledFeatures: ['bookings', 'pos', 'clients', 'client_khata', 'reports_basic'] },
  },
  isActive: true,
  branchId: 'branch-1',
  staffId: null,
  branch: { tenantId: 'tenant-test', name: 'Gulberg Branch', isActive: true },
  staff: null,
};

const sampleBookingRow = (overrides = {}) => ({
  id: 'bkg-1',
  bookingNumber: 'GLB-BKG-0001',
  revision: 1,
  branchId: 'branch-1',
  clientId: 'client-1',
  clientName: 'Ayesha Khan',
  clientPhone: '03001234567',
  type: 'BRIDAL',
  eventDate: new Date('2026-12-20T00:00:00Z'),
  serviceTime: '14:00',
  endTime: '16:00',
  durationMinutes: 120,
  assignedStaffId: 'staff-1',
  assignedStaffName: 'Zara',
  status: 'CONFIRMED',
  subtotal: 50000,
  discountType: 'FIXED',
  discount: 0,
  discountValue: 0,
  taxAmount: 0,
  totalAmount: 50000,
  cancellationCharge: 0,
  items: [
    {
      id: 'item-1',
      lineInstanceId: 'line-1',
      sortOrder: 0,
      type: 'SERVICE',
      itemId: 'svc-1',
      code: 'BRD-01',
      name: 'Signature Bridal',
      quantity: 1,
      unitPrice: 50000,
      taxRate: 0,
      taxTreatment: 'EXEMPT',
      durationMinutes: 120,
      staffId: 'staff-1',
      staffName: 'Zara',
      startTime: '14:00',
      endTime: '16:00',
      components: [],
    },
  ],
  payments: [],
  history: [],
  invoice: null,
  ...overrides,
});

describe('/api/v1/bookings integration & regression tests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.user.findUnique.mockResolvedValue(adminBranch1);
  });

  it('requires authentication on /api/v1/bookings', async () => {
    const res = await request(app).get('/api/v1/bookings');
    expect(res.status).toBe(401);
  });

  it('lists branch-scoped bookings from mounted /api/v1/bookings route', async () => {
    mockPrisma.booking.findMany.mockResolvedValue([sampleBookingRow()]);

    const res = await request(app)
      .get('/api/v1/bookings')
      .set('Authorization', `Bearer ${signToken('user-admin-1')}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({
      id: 'bkg-1',
      bookingNumber: 'GLB-BKG-0001',
      totalAmount: 50000,
      advancePaid: 0,
      remainingBalance: 50000,
      paymentStatus: 'UNPAID',
    });
    expect(mockPrisma.booking.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ branchId: 'branch-1' }),
      }),
    );
  });

  it('blocks cross-branch booking read and POS handoff for branch-scoped ADMIN', async () => {
    mockPrisma.booking.findUnique.mockResolvedValue(sampleBookingRow({ id: 'bkg-other', branchId: 'branch-2' }));

    const getRes = await request(app)
      .get('/api/v1/bookings/bkg-other')
      .set('Authorization', `Bearer ${signToken('user-admin-1')}`);
    expect(getRes.status).toBe(403);

    const handoffRes = await request(app)
      .get('/api/v1/bookings/bkg-other/pos-handoff')
      .set('Authorization', `Bearer ${signToken('user-admin-1')}`);
    expect(handoffRes.status).toBe(403);
  });

  it('rejects booking payment without Idempotency-Key and replays idempotent payment without duplicate DB posting', async () => {
    const missingKeyRes = await request(app)
      .post('/api/v1/bookings/bkg-1/payments')
      .set('Authorization', `Bearer ${signToken('user-admin-1')}`)
      .send({ amount: 10000, method: 'CASH' });
    expect(missingKeyRes.status).toBe(400);
    expect(missingKeyRes.body.error.code).toBe('MISSING_IDEMPOTENCY_KEY');

    const payload = { amount: 10000, method: 'CASH' };
    const cachedDto = { id: 'bkg-1', bookingNumber: 'GLB-BKG-0001', advancePaid: 10000, remainingBalance: 40000 };
    mockPrisma.idempotencyKey.findUnique.mockResolvedValue({
      key: 'user-admin-1:dup-key-1',
      route: 'POST /api/v1/bookings/bkg-1/payments',
      requestHash: paymentRequestHash(payload),
      statusCode: 201,
      responseJson: JSON.stringify({ data: cachedDto }),
    });

    const replayRes = await request(app)
      .post('/api/v1/bookings/bkg-1/payments')
      .set('Authorization', `Bearer ${signToken('user-admin-1')}`)
      .set('Idempotency-Key', 'dup-key-1')
      .send(payload);

    expect(replayRes.status).toBe(201);
    expect(replayRes.headers['idempotent-replay']).toBe('true');
    expect(replayRes.body.data.advancePaid).toBe(10000);
    expect(mockTx.bookingPayment.create).not.toHaveBeenCalled();
  });

  it('prevents duplicate POS handoff and post-invoice financial posting on already-invoiced or closed bookings', async () => {
    const invoicedBooking = sampleBookingRow({
      status: 'COMPLETED',
      invoice: {
        id: 'inv-1',
        invoiceNumber: 'GLB-INV-0001',
        subtotal: 50000,
        discount: 0,
        tax: 0,
        total: 50000,
        tip: 0,
        amountPaid: 50000,
        amountDue: 0,
        advanceAdjusted: 10000,
        status: 'PAID',
        payments: [],
        refunds: [],
      },
    });
    mockPrisma.booking.findUnique.mockResolvedValue(invoicedBooking);
    mockTx.booking.findUnique.mockResolvedValue(invoicedBooking);
    mockTx.branch.findUnique.mockResolvedValue({ id: 'branch-1', name: 'Gulberg Branch', code: 'GLB', isActive: true });
    mockPrisma.idempotencyKey.findUnique.mockResolvedValue(null);
    mockTx.idempotencyKey.findUnique.mockResolvedValue(null);

    const handoffRes = await request(app)
      .get('/api/v1/bookings/bkg-1/pos-handoff')
      .set('Authorization', `Bearer ${signToken('user-admin-1')}`);
    expect(handoffRes.status).toBe(409);
    expect(handoffRes.body.error.code).toBe('BOOKING_CLOSED');

    const payClosedRes = await request(app)
      .post('/api/v1/bookings/bkg-1/payments')
      .set('Authorization', `Bearer ${signToken('user-admin-1')}`)
      .set('Idempotency-Key', 'pay-after-invoice')
      .send({ amount: 5000, method: 'CASH' });
    expect(payClosedRes.status).toBe(409);
    expect(payClosedRes.body.error.code).toBe('BOOKING_CLOSED');
    expect(mockTx.bookingPayment.create).not.toHaveBeenCalled();

    const posRes = await request(app)
      .post('/api/v1/pos/invoices/checkout')
      .set('Authorization', `Bearer ${signToken('user-admin-1')}`)
      .set('Idempotency-Key', 'dup-pos-checkout')
      .send({
        bookingId: 'bkg-1',
        bookingRevision: 1,
        branchId: 'branch-1',
        clientName: 'Ayesha Khan',
        clientPhone: '03001234567',
        discountType: 'FIXED',
        discountValue: 0,
        tip: 0,
        applyTax: true,
        cartItems: [{ type: 'SERVICE', item: { id: 'svc-1', name: 'Signature Bridal', price: 50000 }, quantity: 1 }],
        payments: [],
      });
    expect(posRes.status).toBe(409);
    expect(posRes.body.error.code).toBe('BOOKING_CLOSED');
  });
});
