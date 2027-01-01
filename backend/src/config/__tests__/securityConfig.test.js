import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { buildEnvConfig } from '../env.js';
import { isAllowedOrigin, parseCorsOrigins } from '../cors.js';

const VALID_DB = 'postgresql://user:pass@localhost:5432/salon_saas_db';
const ACCESS_32 = 'A'.repeat(32) + '123456';
const REFRESH_32 = 'B'.repeat(32) + '789012';

describe('Production JWT & CORS configuration', () => {
  it('fails startup in production when JWT secrets are missing, short, placeholder, or identical', () => {
    const baseProd = {
      NODE_ENV: 'production',
      DATABASE_URL: VALID_DB,
      CORS_ORIGIN: 'https://salon.example.com',
    };

    expect(() => buildEnvConfig({ ...baseProd })).toThrow(/JWT_ACCESS_SECRET/);
    expect(() =>
      buildEnvConfig({ ...baseProd, JWT_ACCESS_SECRET: 'too-short', JWT_REFRESH_SECRET: REFRESH_32 })
    ).toThrow(/at least 32/);
    expect(() =>
      buildEnvConfig({
        ...baseProd,
        JWT_ACCESS_SECRET: 'replace-with-distinct-random-32plus-char-access-secret',
        JWT_REFRESH_SECRET: REFRESH_32,
      })
    ).toThrow(/default or placeholder/);
    expect(() =>
      buildEnvConfig({ ...baseProd, JWT_ACCESS_SECRET: ACCESS_32, JWT_REFRESH_SECRET: ACCESS_32 })
    ).toThrow(/must be distinct/);
  });

  it('fails startup in production when CORS_ORIGIN is missing, wildcard, or invalid URL', () => {
    const baseJwt = {
      NODE_ENV: 'production',
      DATABASE_URL: VALID_DB,
      JWT_ACCESS_SECRET: ACCESS_32,
      JWT_REFRESH_SECRET: REFRESH_32,
    };

    expect(() => buildEnvConfig({ ...baseJwt })).toThrow(/CORS_ORIGIN/);
    expect(() => buildEnvConfig({ ...baseJwt, CORS_ORIGIN: '*' })).toThrow(/Wildcard "\*"/);
    expect(() => buildEnvConfig({ ...baseJwt, CORS_ORIGIN: 'not-a-valid-url' })).toThrow(/Invalid CORS_ORIGIN/);
  });

  it('accepts strong distinct secrets and explicit origin list in production', () => {
    const cfg = buildEnvConfig({
      NODE_ENV: 'production',
      DATABASE_URL: VALID_DB,
      JWT_ACCESS_SECRET: ACCESS_32,
      JWT_REFRESH_SECRET: REFRESH_32,
      CORS_ORIGIN: 'https://app.example.com/, https://admin.example.com',
    });

    expect(cfg.isProd).toBe(true);
    expect(cfg.isDev).toBe(false);
    expect(cfg.corsOrigins).toEqual(['https://app.example.com', 'https://admin.example.com']);
  });

  it('preserves local development defaults when NODE_ENV is development', () => {
    const cfg = buildEnvConfig({ NODE_ENV: 'development', DATABASE_URL: VALID_DB });
    expect(cfg.isDev).toBe(true);
    expect(cfg.jwtAccessSecret).toBeTruthy();
    expect(cfg.jwtRefreshSecret).toBeTruthy();
    expect(cfg.corsOrigins).toContain('http://localhost:3002');
  });

  it('enforces explicit CORS origin matching in production without hardcoded vendor/tunnel wildcards', () => {
    const origins = parseCorsOrigins('https://app.example.com,https://portal.example.com', { isProduction: true });

    expect(isAllowedOrigin('https://app.example.com', origins, false)).toBe(true);
    expect(isAllowedOrigin('https://portal.example.com', origins, false)).toBe(true);
    expect(isAllowedOrigin(undefined, origins, false)).toBe(true);

    expect(isAllowedOrigin('https://evil.example.com', origins, false)).toBe(false);
    expect(isAllowedOrigin('https://demo.vercel.app', origins, false)).toBe(false);
    expect(isAllowedOrigin('https://tunnel.trycloudflare.com', origins, false)).toBe(false);
    expect(isAllowedOrigin('http://localhost:3002', origins, false)).toBe(false);

    // Local development permits loopback localhost origins alongside configured origins
    expect(isAllowedOrigin('http://localhost:3002', ['http://localhost:3000'], true)).toBe(true);
    expect(isAllowedOrigin('https://evil.example.com', ['http://localhost:3002'], true)).toBe(false);
  });

  it('allows only HTTPS single-label tenant subdomains under the operational base domain', () => {
    const origins = parseCorsOrigins('https://demo.isywarecloud.com', { isProduction: true });
    expect(isAllowedOrigin('https://warsi-salon.isywarecloud.com', origins, false, 'isywarecloud.com')).toBe(true);
    expect(isAllowedOrigin('https://nested.warsi-salon.isywarecloud.com', origins, false, 'isywarecloud.com')).toBe(false);
    expect(isAllowedOrigin('http://warsi-salon.isywarecloud.com', origins, false, 'isywarecloud.com')).toBe(false);
    expect(isAllowedOrigin('https://evil.example.com', origins, false, 'isywarecloud.com')).toBe(false);
  });

  it('verifies Express CORS headers honor configured origin and omit disallowed origin headers', async () => {
    const { default: app } = await import('../../app.js');
    const allowedOrigin = process.env.CORS_ORIGIN?.split(',')[0]?.trim() || 'http://localhost:3002';

    const okRes = await request(app).get('/api/v1/health').set('Origin', allowedOrigin);
    expect(okRes.status).toBe(200);
    expect(okRes.headers['access-control-allow-origin']).toBe(allowedOrigin);
    expect(okRes.headers['access-control-allow-credentials']).toBe('true');

    const badRes = await request(app).get('/api/v1/health').set('Origin', 'https://unauthorized.attacker.test');
    expect(badRes.headers['access-control-allow-origin']).toBeUndefined();
  }, 15_000);
});
