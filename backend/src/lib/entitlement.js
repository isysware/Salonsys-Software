import { forbidden } from './AppError.js';

const BLOCKED_STATUSES = new Set(['SUSPENDED', 'EXPIRED', 'CANCELLED']);
export const assertSubscriptionMutationAllowed = (entitlement) => {
  if (entitlement && BLOCKED_STATUSES.has(entitlement.subscriptionStatus)) {
    throw forbidden('SUBSCRIPTION_INACTIVE', `Operational changes are unavailable while the subscription is ${entitlement.subscriptionStatus.toLowerCase()}.`);
  }
};
export const assertFeatureEnabled = (entitlement, featureKey) => {
  if (!entitlement || !featureKey) return;
  const features = entitlement.enabledFeatures;
  if (Array.isArray(features) && !features.includes(featureKey)) throw forbidden('MODULE_NOT_ENTITLED', `The ${featureKey} module is not included in this salon plan.`);
  if (features && !Array.isArray(features) && features[featureKey] === false) throw forbidden('MODULE_NOT_ENTITLED', `The ${featureKey} module is not included in this salon plan.`);
};
export const assertQuotaAvailable = (count, limit, code, label) => {
  if (Number.isFinite(limit) && count >= limit) throw forbidden(code, `${label} quota reached. Upgrade the salon plan to add more.`);
};
