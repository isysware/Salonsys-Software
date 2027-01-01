// src/config/env.js
// Centralised environment variable access — fails fast in production on missing or weak secrets.

import 'dotenv/config';
import { parseCorsOrigins } from './cors.js';

const DEV_DEFAULT_ACCESS_SECRET = 'salonos_access_default_secret_2026';
const DEV_DEFAULT_REFRESH_SECRET = 'salonos_refresh_default_secret_2026';
const MIN_PRODUCTION_SECRET_LENGTH = 32;

const DISALLOWED_PRODUCTION_SECRETS = new Set([
  DEV_DEFAULT_ACCESS_SECRET,
  DEV_DEFAULT_REFRESH_SECRET,
  'your-super-secret-jwt-access-key',
  'your-super-secret-jwt-refresh-key',
  'replace-with-distinct-random-32plus-char-access-secret',
  'replace-with-distinct-random-32plus-char-refresh-secret',
  'changeme',
  'secret',
  'password',
  'jwt_secret',
]);

const validateSecret = (key, value, isProd, devFallback) => {
  const trimmed = typeof value === 'string' ? value.trim() : '';

  if (!isProd) {
    return trimmed || devFallback;
  }

  if (!trimmed) {
    throw new Error(`[Security Config Error] Missing required production environment variable: ${key}`);
  }
  if (trimmed.length < MIN_PRODUCTION_SECRET_LENGTH) {
    throw new Error(
      `[Security Config Error] ${key} must be at least ${MIN_PRODUCTION_SECRET_LENGTH} characters long in production.`
    );
  }
  if (DISALLOWED_PRODUCTION_SECRETS.has(trimmed.toLowerCase()) || DISALLOWED_PRODUCTION_SECRETS.has(trimmed)) {
    throw new Error(`[Security Config Error] ${key} cannot use a default or placeholder value in production.`);
  }
  return trimmed;
};

/**
 * Builds and validates environment configuration from a raw env map.
 * Exported as a pure function for deterministic configuration verification.
 */
export const buildEnvConfig = (raw = process.env) => {
  const nodeEnv = raw.NODE_ENV || 'development';
  const isProd = nodeEnv === 'production' || Boolean(raw.VERCEL);
  const isDev = !isProd;

  const databaseUrl = raw.DATABASE_URL ? String(raw.DATABASE_URL).trim() : '';
  if (!databaseUrl) {
    throw new Error('[Config Error] Missing required environment variable: DATABASE_URL');
  }

  const jwtAccessSecret = validateSecret(
    'JWT_ACCESS_SECRET',
    raw.JWT_ACCESS_SECRET,
    isProd,
    DEV_DEFAULT_ACCESS_SECRET
  );
  const jwtRefreshSecret = validateSecret(
    'JWT_REFRESH_SECRET',
    raw.JWT_REFRESH_SECRET,
    isProd,
    DEV_DEFAULT_REFRESH_SECRET
  );

  if (isProd && jwtAccessSecret === jwtRefreshSecret) {
    throw new Error('[Security Config Error] JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be distinct in production.');
  }

  const rawCorsOrigin = raw.CORS_ORIGIN ?? (isProd ? '' : 'http://localhost:3000,http://localhost:3002');
  const corsOrigins = parseCorsOrigins(rawCorsOrigin, { isProduction: isProd });

  const integrationEnabled = raw.OPERATIONAL_INTEGRATION_ENABLED === 'true';
  const integrationEnvironment = raw.INTEGRATION_ENVIRONMENT ? String(raw.INTEGRATION_ENVIRONMENT).trim().toUpperCase() : '';
  const integrationExpectedDatabase = raw.INTEGRATION_EXPECTED_DATABASE ? String(raw.INTEGRATION_EXPECTED_DATABASE).trim() : '';
  if (integrationEnabled && !['QA', 'DEVELOPMENT', 'PRODUCTION'].includes(integrationEnvironment)) {
    throw new Error('[Integration Config Error] INTEGRATION_ENVIRONMENT must be explicitly set when integration is enabled.');
  }
  if (integrationEnabled && !integrationExpectedDatabase) {
    throw new Error('[Integration Config Error] INTEGRATION_EXPECTED_DATABASE is required when integration is enabled.');
  }

  return {
    port:              parseInt(raw.PORT || '5000', 10),
    nodeEnv,
    isProd,
    isDev,

    databaseUrl,

    jwtAccessSecret,
    jwtRefreshSecret,
    jwtAccessExpires:  raw.JWT_ACCESS_EXPIRES  || '7d',
    jwtRefreshExpires: raw.JWT_REFRESH_EXPIRES || '30d',

    corsOrigin:        corsOrigins.join(','),
    corsOrigins,
    tz:                raw.TZ || 'Asia/Karachi',
    integrationEnabled,
    integrationEnvironment,
    integrationExpectedDatabase,
    integrationAllowedDestinationUrl: raw.INTEGRATION_ALLOWED_DESTINATION_URL ? String(raw.INTEGRATION_ALLOWED_DESTINATION_URL).trim() : '',
    integrationToken: raw.OPERATIONAL_INTEGRATION_TOKEN ? String(raw.OPERATIONAL_INTEGRATION_TOKEN).trim() : '',
    integrationContractVersion: raw.OPERATIONAL_INTEGRATION_CONTRACT_VERSION || '2026-12-11.v1',
    operationalBaseDomain: raw.OPERATIONAL_BASE_DOMAIN ? String(raw.OPERATIONAL_BASE_DOMAIN).trim().toLowerCase() : '',
    operationalApiHost: raw.OPERATIONAL_API_HOST ? String(raw.OPERATIONAL_API_HOST).trim().toLowerCase() : '',
  };
};

if (!process.env.DIRECT_URL && process.env.DATABASE_URL) {
  process.env.DIRECT_URL = process.env.DATABASE_URL;
}

export const env = buildEnvConfig(process.env);
