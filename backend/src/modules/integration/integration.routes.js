import { Router } from 'express';
import { timingSafeEqual, createHmac } from 'node:crypto';
import { env } from '../../config/env.js';
import { receiveIntegrationEvent, VERSION } from './integration.service.js';
import { createOwnerActivationToken } from '../auth/auth.service.js';
const router = Router();
router.post('/v1/events', async (req, res) => {
  try {
    if (!env.integrationToken || env.integrationContractVersion !== VERSION) return res.status(503).json({ accepted: false, error: 'Integration receiver is not configured.' });
    if (req.get('x-salonsys-contract-version') !== VERSION || req.get('authorization') !== `Bearer ${env.integrationToken}`) return res.status(401).json({ accepted: false, error: 'Unauthorized integration request.' });
    const received = Buffer.from(req.get('x-salonsys-event-signature') || '', 'hex');
    const expected = createHmac('sha256', env.integrationToken).update(req.rawBody || Buffer.from(JSON.stringify(req.body))).digest();
    if (received.length !== expected.length || !timingSafeEqual(received, expected)) return res.status(401).json({ accepted: false, error: 'Invalid integration signature.' });
    const result = await receiveIntegrationEvent(req.body);
    return res.status(202).json(result);
  } catch (error) {
    return res.status(error.statusCode || 500).json({ accepted: false, error: error.message || 'Integration event failed.' });
  }
});
router.post('/v1/owner-activation', async (req, res) => {
  try {
    if (!env.integrationToken || req.get('x-salonsys-contract-version') !== VERSION || req.get('authorization') !== `Bearer ${env.integrationToken}`) return res.status(401).json({ accepted: false, error: 'Unauthorized integration request.' });
    const received = Buffer.from(req.get('x-salonsys-event-signature') || '', 'hex');
    const expected = createHmac('sha256', env.integrationToken).update(req.rawBody || Buffer.from(JSON.stringify(req.body))).digest();
    if (received.length !== expected.length || !timingSafeEqual(received, expected)) return res.status(401).json({ accepted: false, error: 'Invalid integration signature.' });
    const { tenantId, ownerUserId } = req.body || {};
    if (!tenantId || !ownerUserId) return res.status(400).json({ accepted: false, error: 'tenantId and ownerUserId are required.' });
    const handoff = await createOwnerActivationToken({ tenantId, userId: ownerUserId });
    return res.status(200).json({ accepted: true, ...handoff });
  } catch (error) { return res.status(error.status || error.statusCode || 500).json({ accepted: false, error: error.message || 'Owner activation failed.' }); }
});
export default router;
