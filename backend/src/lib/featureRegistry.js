// Bundled at the backend package root for standalone VPS deployments.
import registry from '../../feature-registry.json' with { type: 'json' };

const entries = Object.entries(registry.features);
const boundary = (path, prefix) => path === prefix || path.startsWith(`${prefix}/`);

export const FEATURE_KEYS = new Set(entries.map(([key]) => key));
export const IMPLEMENTED_FEATURE_KEYS = new Set(entries.filter(([, value]) => value.implemented).map(([key]) => key));

export const featureForPath = (path = '') => {
  const normalized = `/${String(path).replace(/^\/+/, '').replace(/^api\/v\d+\/?/, '').toLowerCase()}`;
  for (const [key, value] of entries) {
    const prefix = value.paths.find((candidate) => boundary(normalized, candidate));
    if (prefix) return { key, implemented: value.implemented, prefix };
  }
  if (registry.tenantCommonExactPaths.includes(normalized) || registry.tenantExemptPaths.some((prefix) => boundary(normalized, prefix))) {
    return { key: null, exempt: true };
  }
  return { key: null, unknown: true };
};

export const isKnownFeatureKey = (key) => FEATURE_KEYS.has(key);
export const isImplementedFeatureKey = (key) => IMPLEMENTED_FEATURE_KEYS.has(key);
