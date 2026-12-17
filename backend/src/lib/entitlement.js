import { forbidden } from './AppError.js';
import { isImplementedFeatureKey, isKnownFeatureKey } from './featureRegistry.js';

const BLOCKED_STATUSES = new Set(['SUSPENDED', 'EXPIRED', 'CANCELLED']);
export const assertSubscriptionMutationAllowed = (entitlement) => {
  assertEntitlementPresent(entitlement);
  if (BLOCKED_STATUSES.has(entitlement.subscriptionStatus)) {
    throw forbidden('SUBSCRIPTION_INACTIVE', `Operational changes are unavailable while the subscription is ${entitlement.subscriptionStatus.toLowerCase()}.`);
  }
};

export const assertEntitlementPresent = (entitlement) => {
  if (!entitlement || typeof entitlement !== 'object') {
    throw forbidden('ENTITLEMENT_REQUIRED', 'This salon does not have a valid plan entitlement.');
  }
  if (!['TRIALING', 'ACTIVE', 'GRACE_PERIOD', 'PAST_DUE', 'SUSPENDED', 'CANCELLED', 'EXPIRED'].includes(entitlement.subscriptionStatus)) {
    throw forbidden('ENTITLEMENT_INVALID', 'This salon plan entitlement is invalid or stale.');
  }
  const features = entitlement.enabledFeatures;
  if (!Array.isArray(features) && (!features || typeof features !== 'object' || Object.keys(features).length === 0)) {
    throw forbidden('ENTITLEMENT_INVALID', 'This salon plan entitlement is invalid or stale.');
  }
  if (Array.isArray(features) && features.some((key) => !isKnownFeatureKey(key))) {
    throw forbidden('ENTITLEMENT_INVALID', 'This salon plan entitlement contains an unsupported feature.');
  }
  if (!Array.isArray(features) && Object.entries(features).some(([key, value]) => !isKnownFeatureKey(key) || typeof value !== 'boolean')) {
    throw forbidden('ENTITLEMENT_INVALID', 'This salon plan entitlement contains an unsupported feature.');
  }
};

export const assertFeatureEnabled = (entitlement, featureKey) => {
  assertEntitlementPresent(entitlement);
  if (!featureKey || !isKnownFeatureKey(featureKey) || !isImplementedFeatureKey(featureKey)) {
    throw forbidden('FEATURE_MAPPING_MISSING', 'This operational capability has no active entitlement mapping.');
  }
  const features = entitlement.enabledFeatures;
  const enabled = Array.isArray(features)
    ? features.includes(featureKey)
    : Object.prototype.hasOwnProperty.call(features, featureKey) && features[featureKey] === true;
  if (!enabled) throw forbidden('MODULE_NOT_ENTITLED', `The ${featureKey} module is not included in this salon plan.`);
};
export const assertQuotaAvailable = (count, limit, code, label) => {
  if (!Number.isFinite(limit) || limit < 0) throw forbidden('ENTITLEMENT_QUOTA_UNAVAILABLE', `${label} quota is unavailable for this salon plan.`);
  if (Number.isFinite(limit) && count >= limit) throw forbidden(code, `${label} quota reached. Upgrade the salon plan to add more.`);
};
