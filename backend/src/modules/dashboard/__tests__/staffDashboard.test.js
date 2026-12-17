import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';

const { mockPrisma, mockLoadCollectionEvents } = vi.hoisted(() => ({
  mockPrisma: {
    user: { findUnique: vi.fn(), findMany: vi.fn() },
    staff: { findUnique: vi.fn() },
    tipAllocation: { aggregate: vi.fn() },
    overtimeRecord: { findMany: vi.fn() },
    attendanceRecord: { findUnique: vi.fn(), findMany: vi.fn() },
    invoiceLine: { findMany: vi.fn() },
    appointment: { findMany: vi.fn() },
    $queryRaw: vi.fn(),
  },
  mockLoadCollectionEvents: vi.fn(),
}));

vi.mock('../../../config/prisma.js', () => ({ default: mockPrisma }));
vi.mock('../../reports/collectionEvents.js', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, loadCollectionEvents: mockLoadCollectionEvents };
});

import { env } from '../../../config/env.js';
import app from '../../../app.js';

const signToken = (sub) => jwt.sign({ sub, tenantId: 'tenant-test' }, env.jwtAccessSecret, { expiresIn: '15m' });

const staffUser = {
  id: 'user-staff-1',
  name: 'Zara Stylist',
  email: 'zara@example.com',
  role: 'STAFF',
  tenantId: 'tenant-test',
  tenant: {
    id: 'tenant-test', slug: 'test', name: 'Test', status: 'ACTIVE', isActive: true,
    entitlement: { subscriptionStatus: 'ACTIVE', enabledFeatures: ['reports_basic', 'appointments', 'attendance', 'commission', 'tips'] },
  },
  isActive: true,
  branchId: 'branch-1',
  staffId: 'staff-1',
  branch: { tenantId: 'tenant-test', name: 'Gulberg Branch', isActive: true },
  staff: { tenantId: 'tenant-test', name: 'Zara Stylist', isActive: true, hasPortalAccess: true, branchId: 'branch-1' },
};

const staffRecord = {
  id: 'staff-1',
  branchId: 'branch-1',
  name: 'Zara Stylist',
  phone: '03001234567',
  roleTitle: 'Senior Stylist',
  commissionRate: 15,
  commissionType: 'PERCENTAGE',
  baseSalary: 35000,
  tenantId: 'tenant-test',
  tenant: { id: 'tenant-test', slug: 'test', name: 'Test', status: 'ACTIVE', isActive: true },
  isActive: true,
  hasPortalAccess: true,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  branch: {
    id: 'branch-1',
    name: 'Gulberg Branch',
    code: 'GLB',
    address: 'Lahore',
    phone: '0421234567',
    tenantId: 'tenant-test',
  tenant: { id: 'tenant-test', slug: 'test', name: 'Test', status: 'ACTIVE', isActive: true },
  isActive: true,
    taxEnabled: true,
    taxRate: 16,
    createdAt: new Date('2026-01-01T00:00:00Z'),
  },
};

describe('GET /api/v1/dashboard/staff regression suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.user.findUnique.mockResolvedValue(staffUser);
    mockPrisma.user.findMany.mockResolvedValue([]);
    mockPrisma.staff.findUnique.mockResolvedValue(staffRecord);
  });

  it('returns 200 with mapped upcoming appointments, earnings, attendance, and commissions', async () => {
    const today = new Date().toISOString().slice(0, 10);
    mockLoadCollectionEvents.mockResolvedValue([
      {
        line: { type: 'SERVICE' },
        commissions: [{ staffId: 'staff-1', lineId: 'line-1', amount: 1500 }],
        staffAllocations: [{ staffId: 'staff-1', net: 10000 }],
      },
    ]);
    mockPrisma.tipAllocation.aggregate.mockResolvedValue({ _sum: { amount: 800 } });
    mockPrisma.overtimeRecord.findMany.mockResolvedValue([{ approvedMinutes: 90, amount: 1200 }]);
    mockPrisma.attendanceRecord.findUnique.mockResolvedValue({ checkIn: '09:30', status: 'PRESENT' });
    mockPrisma.attendanceRecord.findMany.mockResolvedValue([
      { scheduledHours: 8, workedHours: 8.5 },
      { scheduledHours: 8, workedHours: 8 },
    ]);
    mockPrisma.invoiceLine.findMany.mockResolvedValue([
      { id: 'line-1', name: 'Bridal Makeup', netSales: 10000, invoice: { date: new Date(`${today}T00:00:00Z`), clientName: 'Ayesha' } },
    ]);
    mockPrisma.appointment.findMany.mockResolvedValue([
      {
        id: 'appt-1',
        appointmentNumber: 'APT-001',
        clientName: 'Sana',
        date: new Date(`${today}T00:00:00Z`),
        startTime: '14:00',
        price: 5000,
      },
    ]);

    const res = await request(app)
      .get('/api/v1/dashboard/staff')
      .set('Authorization', `Bearer ${signToken('user-staff-1')}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      monthlyServicesCompletedCount: 1,
      monthlyServiceSalesTotal: 10000,
      earnedCommissionTotal: 1500,
      personalTipsTotal: 800,
      attendanceSummary: {
        todayCheckIn: '09:30',
        scheduledHoursWeek: 16,
        workedHoursWeek: 16.5,
        approvedOvertimeMinutesMonth: 90,
        status: 'PRESENT',
      },
      monthlyEarningsSummary: {
        baseSalary: 35000,
        earnedCommission: 1500,
        directTips: 800,
        approvedOvertimePay: 1200,
        estimatedGrossPayout: 38500,
      },
    });
    expect(res.body.data.pendingActions).toHaveLength(1);
    expect(res.body.data.pendingActions[0]).toMatchObject({
      id: 'appointment-appt-1',
      bookingNumber: 'APT-001',
    });
    expect(res.body.data.recentCompletedServices).toHaveLength(1);
    expect(res.body.data.recentCompletedServices[0].commissionEarned).toBe(1500);
  });

  it('handles empty database metrics cleanly without crashing', async () => {
    mockLoadCollectionEvents.mockResolvedValue([]);
    mockPrisma.tipAllocation.aggregate.mockResolvedValue({ _sum: { amount: null } });
    mockPrisma.overtimeRecord.findMany.mockResolvedValue([]);
    mockPrisma.attendanceRecord.findUnique.mockResolvedValue(null);
    mockPrisma.attendanceRecord.findMany.mockResolvedValue([]);
    mockPrisma.invoiceLine.findMany.mockResolvedValue([]);
    mockPrisma.appointment.findMany.mockResolvedValue([]);

    const res = await request(app)
      .get('/api/v1/dashboard/staff')
      .set('Authorization', `Bearer ${signToken('user-staff-1')}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      monthlyServicesCompletedCount: 0,
      monthlyServiceSalesTotal: 0,
      earnedCommissionTotal: 0,
      personalTipsTotal: 0,
      pendingActions: [],
      recentCompletedServices: [],
      attendanceSummary: {
        todayCheckIn: 'Not recorded',
        scheduledHoursWeek: 0,
        workedHoursWeek: 0,
        approvedOvertimeMinutesMonth: 0,
        status: 'Not recorded',
      },
      monthlyEarningsSummary: {
        baseSalary: 35000,
        earnedCommission: 0,
        directTips: 0,
        approvedOvertimePay: 0,
        estimatedGrossPayout: 35000,
      },
    });
  });

  it('rejects non-STAFF users with 403', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...staffUser,
      id: 'user-admin-1',
      role: 'ADMIN',
      staffId: null,
      staff: null,
    });

    const res = await request(app)
      .get('/api/v1/dashboard/staff')
      .set('Authorization', `Bearer ${signToken('user-admin-1')}`);

    expect(res.status).toBe(403);
  });
});
