import { assertFeatureEnabled } from '../lib/entitlement.js';

/** Action-level entitlement gate for capabilities sharing a route namespace. */
export const requireFeature = (featureKey) => (req, _res, next) => {
  assertFeatureEnabled(req.user?.entitlement, featureKey);
  next();
};
