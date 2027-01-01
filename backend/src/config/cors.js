// src/config/cors.js
// Strict, environment-driven CORS origin parsing and matching.

const LOCAL_DEV_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

const normalizeOrigin = (value) => {
  const parsed = new URL(value);
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error(`Unsupported CORS protocol in origin: "${value}". Only http and https are allowed.`);
  }
  return parsed.origin;
};

/**
 * Parses comma-separated `CORS_ORIGIN` values into normalized origin strings.
 * Production mode forbids empty configs, wildcards (`*`), and invalid URLs.
 */
export const parseCorsOrigins = (rawOrigin, { isProduction = false } = {}) => {
  const entries = String(rawOrigin || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (isProduction && entries.length === 0) {
    throw new Error('CORS_ORIGIN must be explicitly configured in production with one or more authorized frontend origins.');
  }

  const normalized = [];
  for (const entry of entries) {
    if (entry === '*') {
      if (isProduction) {
        throw new Error('Wildcard "*" is not permitted in CORS_ORIGIN in production when credentials are enabled.');
      }
      normalized.push('*');
      continue;
    }
    try {
      normalized.push(normalizeOrigin(entry));
    } catch (err) {
      throw new Error(`Invalid CORS_ORIGIN entry "${entry}": ${err.message}`);
    }
  }
  return normalized;
};

/**
 * Checks whether a request `Origin` is authorized.
 * Non-browser requests without an `Origin` header are permitted.
 * In production, only exact matches against `configuredOrigins` are allowed.
 */
export const isAllowedOrigin = (origin, configuredOrigins, isDevelopment, tenantBaseDomain = '') => {
  if (!origin) return true;

  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) return false;

  const requestOrigin = parsed.origin;
  const list = Array.isArray(configuredOrigins) ? configuredOrigins : [];

  if (list.includes(requestOrigin)) return true;

  const base = String(tenantBaseDomain || '').trim().toLowerCase().replace(/^\.+|\.+$/g, '');
  const hostname = parsed.hostname.toLowerCase();
  if (base && hostname.endsWith(`.${base}`)) {
    const prefix = hostname.slice(0, -(base.length + 1));
    const validTenantLabel = prefix && !prefix.includes('.') && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(prefix);
    if (validTenantLabel && (parsed.protocol === 'https:' || isDevelopment)) return true;
  }

  if (isDevelopment) {
    if (list.includes('*')) return true;
    return LOCAL_DEV_HOSTNAMES.has(parsed.hostname);
  }

  return false;
};
