// src/middleware/idempotency.js
// Prevents duplicate money/stock writes on network retries.
// Keys are scoped strictly by tenantId + userId so tenants and users can never collide or replay across boundaries.

import prisma      from '../config/prisma.js';
import { AppError } from '../lib/AppError.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import { paymentRequestHash } from '../lib/paymentPosting.js';
import { requireTenantId } from '../lib/scope.js';

export const idempotency = asyncHandler(async (req, res, next) => {
  const rawKey = req.headers['idempotency-key'] || req.body?.idempotencyKey;
  if (!rawKey) {
    throw new AppError(400, 'MISSING_IDEMPOTENCY_KEY', 'Idempotency-Key header is required for this operation');
  }
  const tenantId = requireTenantId(req.user);
  const key = `${tenantId}:${req.user.id}:${rawKey}`;
  req.idempotencyKey = String(rawKey);
  req.paymentRequestHash = paymentRequestHash(req.body);

  const existing = await prisma.idempotencyKey.findUnique({ where: { key } });
  if (existing) {
    if (existing.tenantId && existing.tenantId !== tenantId) {
      throw new AppError(403, 'TENANT_FORBIDDEN', 'Idempotency key belongs to another salon.');
    }
    if (existing.route !== `${req.method} ${req.originalUrl}`) throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used for a different operation.');
    if (existing.requestHash && existing.requestHash !== req.paymentRequestHash) throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different payment details.');
    res.setHeader('Idempotent-Replay', 'true');
    return res.status(existing.statusCode).json(JSON.parse(existing.responseJson));
  }

  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (!req.atomicPaymentPosting && res.statusCode >= 200 && res.statusCode < 300) {
      prisma.idempotencyKey
        .upsert({
          where: { key },
          create: {
            key,
            tenantId,
            userId:       req.user.id,
            route:        `${req.method} ${req.originalUrl}`,
            statusCode:   res.statusCode,
            responseJson: JSON.stringify(body),
          },
          update: {},
        })
        .catch(() => {
          // Race: safe to ignore.
        });
    }
    return originalJson(body);
  };

  next();
});
