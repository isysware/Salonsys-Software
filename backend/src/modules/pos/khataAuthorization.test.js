import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../../middleware/authenticate.js', () => ({
  authenticate: (req, _res, next) => {
    req.user = { role: 'ADMIN', entitlement: { subscriptionStatus: 'ACTIVE', enabledFeatures: ['pos', 'clients'] } };
    next();
  },
}));
vi.mock('./pos.service.js', () => ({
  collectPayment: vi.fn(), reverseCollection: vi.fn(), clientOutstanding: vi.fn(),
}));
vi.mock('./pos.refund.js', () => ({ listRefunds: vi.fn(), refundInvoice: vi.fn() }));
import { invoiceRoutes } from './pos.routes.js';
import * as pos from './pos.service.js';

describe('Client Khata action boundary', () => {
  const app = express();
  app.use(express.json());
  app.use('/invoices', invoiceRoutes);
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ code: error.code }));

  it.each([
    ['get', '/invoices/outstanding'],
    ['post', '/invoices/example/payments'],
    ['post', '/invoices/example/payments/example/reverse'],
  ])('denies %s %s before validation or financial posting', async (method, path) => {
    const response = await request(app)[method](path).send({});
    expect(response.status).toBe(403);
    expect(response.body.code).toBe('MODULE_NOT_ENTITLED');
    expect(pos.collectPayment).not.toHaveBeenCalled();
    expect(pos.reverseCollection).not.toHaveBeenCalled();
    expect(pos.clientOutstanding).not.toHaveBeenCalled();
  });
});
