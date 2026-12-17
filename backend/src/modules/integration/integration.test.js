import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  integrationEventReceipt: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
  tenant: { findUnique: vi.fn(), update: vi.fn() },
  tenantEntitlement: { findUnique: vi.fn(), update: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock('../../config/prisma.js', () => ({ basePrisma: db }));
vi.mock('../../config/env.js', () => ({ env: {} }));
import { receiveIntegrationEvent } from './integration.service.js';

const event = {
  contractVersion: '2026-12-11.v1', eventId: 'qa-event', idempotencyKey: 'qa-event',
  aggregateId: 'qa-tenant', eventType: 'plan_entitlements.updated', occurredAt: '2026-12-17T00:00:00Z',
  payload: { allowedModules: ['clients'], quotas: { maxBranches: 2, maxStaff: 3 } },
};
describe('entitlement synchronization', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    db.$transaction.mockImplementation(fn => fn(db));
    db.tenant.findUnique.mockResolvedValue({ id: 'qa-operational' });
    db.tenantEntitlement.findUnique.mockResolvedValue({ subscriptionStatus: 'SUSPENDED', syncVersion: 1 });
    db.tenantEntitlement.update.mockResolvedValue({ syncVersion: 2 });
  });
  it('preserves suspended state on a module-only update and applies quotas', async () => {
    await receiveIntegrationEvent(event);
    expect(db.tenantEntitlement.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ subscriptionStatus: 'SUSPENDED', maxBranches: 2, maxStaff: 3, enabledFeatures: ['clients'] }),
    }));
    expect(db.tenant.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ isActive: false }) }));
  });
  it('returns a prior delivery on replay even after a newer event exists', async () => {
    db.integrationEventReceipt.findUnique.mockResolvedValue({ responseJson: { accepted: true } });
    expect(await receiveIntegrationEvent(event)).toEqual({ accepted: true });
    expect(db.integrationEventReceipt.findFirst).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it.each([['SUSPENDED', 'SUSPENDED', false], ['ACTIVE', 'ACTIVE', true], ['EXPIRED', 'EXPIRED', false], ['GRACE', 'GRACE_PERIOD', true]])(
    'honors SaaS effective status %s', async (input, expected, active) => {
      await receiveIntegrationEvent({ ...event, payload: { ...event.payload, effectiveSubscriptionStatus: input } });
      expect(db.tenantEntitlement.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ subscriptionStatus: expected }) }));
      expect(db.tenant.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ isActive: active }) }));
    }
  );
  it('rejects a new stale event without writing', async () => {
    db.integrationEventReceipt.findFirst.mockResolvedValue({ occurredAt: new Date('2026-12-18') });
    await expect(receiveIntegrationEvent(event)).rejects.toMatchObject({ statusCode: 409 });
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
