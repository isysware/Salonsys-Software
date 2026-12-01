# Salon SaaS Final Multi-Tenant Audit

**Audit date:** 2026-12-01  
**Scope:** Tenant isolation, authentication/session handling, hardcoded values, production readiness, and build/test verification.  
**Overall verdict:** **Tenant foundation is substantially implemented, but the system is not ready for an unqualified production sign-off.**

## Executive assessment

The project has a serious multi-tenant foundation: tenant context is carried by authenticated sessions, Prisma access is scoped through a tenant-aware client, cross-tenant references are checked, database migrations contain ownership constraints, and frontend cache/storage is partitioned by tenant and user.

The audit also found one confirmed logout defect and several production-readiness gaps. The most urgent issue is that logout can fail to revoke the refresh token because the public logout route does not establish tenant context. The UI currently hides this failure, so a user can appear logged out while the refresh cookie remains usable.

## Findings

### HIGH — Logout does not reliably revoke the refresh token

`POST /auth/logout` calls `authService.logout()` without authentication or tenant context. The logout service performs a Prisma query through the scoped client, which rejects the operation with `TENANT_REQUIRED` when a refresh cookie is present. A direct service check reproduced this error.

The frontend catches and ignores the API error, clears local state, and shows the user as logged out. On reload, the still-valid refresh cookie can restore the session.

**Evidence:** [auth.routes.js](<E:/Salon SAAS Final Software/backend/src/modules/auth/auth.routes.js:30>), [auth.service.js](<E:/Salon SAAS Final Software/backend/src/modules/auth/auth.service.js:304>), [httpAuthService.ts](<E:/Salon SAAS Final Software/frontend/src/services/http/httpAuthService.ts:150>).  
**Required fix:** Revoke the token inside a verified, tenant-safe context. A practical option is to look up the refresh-token record using a narrowly scoped system operation, verify its tenant, then revoke by token hash; logout should remain safe and idempotent for an absent/invalid cookie.

### HIGH — Automatic refresh does not explicitly preserve the active tenant

The API client refreshes the shared httpOnly cookie without passing the active tenant slug. The returned session is accepted without comparing it to the current session’s tenant. In a multi-tab or shared-browser scenario, a refresh response can belong to a different tenant than the tab’s current UI state.

**Evidence:** [apiClient.ts](<E:/Salon SAAS Final Software/frontend/src/services/http/apiClient.ts:148>).  
**Required fix:** Track the active tenant slug with the in-memory session, send it as `X-Tenant-Slug` during refresh, and reject/clear the session if the returned tenant does not match the active tenant.

### HIGH — Password change does not invalidate already issued access JWTs

Changing a password revokes refresh tokens, but existing access tokens remain valid until their expiry. The configured default access-token lifetime is seven days. A stolen access token therefore remains usable after a password change.

**Evidence:** [auth.service.js](<E:/Salon SAAS Final Software/backend/src/modules/auth/auth.service.js:316>), [env.js](<E:/Salon SAAS Final Software/backend/src/config/env.js:89>).  
**Required fix:** Add a per-user session/version or `tokensInvalidBefore` value and validate it on each authenticated request, or shorten access-token lifetime and enforce a server-side revocation/version check.

### MEDIUM — Entitlement limits are exposed but not enforced consistently

`maxBranches`, `maxUsers`, `maxStaff`, and feature flags are loaded into the session and frontend, but the audit did not find corresponding backend quota enforcement on create operations. Subscription end/trial dates are also returned but are not part of the common session-blocking rules unless another process changes the status.

**Evidence:** [auth.service.js](<E:/Salon SAAS Final Software/backend/src/modules/auth/auth.service.js:60>), [auth.mapper.js](<E:/Salon SAAS Final Software/backend/src/modules/auth/auth.mapper.js:25>).  
**Required fix:** Enforce quotas and feature gates server-side before branch/user/staff/module writes, and make date-based subscription expiry part of session eligibility.

### MEDIUM — Currency and timezone are hardcoded in operational code

Tenant schema fields support `currency` and `timezone`, but date helpers are fixed to `Asia/Karachi` and `+05:00`, while many screens and messages render `PKR` directly. This is acceptable only if the product is intentionally Pakistan-only; it is not generic multi-currency/timezone SaaS behavior.

**Evidence:** [dates.js](<E:/Salon SAAS Final Software/backend/src/lib/dates.js:7>), [schema.prisma](<E:/Salon SAAS Final Software/backend/prisma/schema.prisma:374>).  
**Required fix:** Resolve timezone/currency from the current tenant/branch context for dates, reports, receipts, payroll and UI formatting. If Pakistan-only is a deliberate product constraint, document and enforce that constraint instead of presenting configurable fields as fully supported.

### MEDIUM — Hostname parsing can misidentify deployment hosts as tenant slugs

The frontend treats the first label of any three-or-more-part hostname as a tenant slug. A host such as `myapp.vercel.app` can therefore be interpreted as tenant `myapp`, even when it is a deployment host rather than a tenant domain.

**Evidence:** [tenant.ts](<E:/Salon SAAS Final Software/frontend/src/lib/tenant.ts:30>).  
**Required fix:** Use an explicit configured application domain suffix/allowlist before accepting a subdomain as tenant identity.

### LOW / SCOPE — Device integration still contains simulation paths

USB and serial device checks include simulated responses. Physical biometric/thermal hardware integration remains incomplete until the required vendor SDK/protocol is connected.

**Evidence:** [device.service.js](<E:/Salon SAAS Final Software/backend/src/modules/devices/device.service.js:378>).  
**Required fix:** Mark simulated device operations as unavailable in production and complete the hardware adapter before claiming hardware readiness.

### LOW — Authentication rate limiting is not configured at the application layer

No login, refresh, or password-recovery rate limiter was found in the route stack. This should be supplied by the application or a verified WAF/reverse-proxy policy before launch.

## Verified strengths

- Tenant-aware Prisma access fails closed when no authenticated tenant context exists.
- Tenant-owned and inherited child models have explicit scope mappings.
- Scalar foreign-key references are ownership-checked before writes.
- JWTs carry tenant identity, and authenticated requests reject conflicting tenant headers/query/body values.
- Database migrations include tenant ownership and cross-tenant reference constraints.
- Frontend tenant URL tamper checks, storage partitioning, and API-cache partitioning are covered by tests.
- No fixed tenant UUID or obvious `branch-1` operational default was found in the searched source paths.

## Verification results

| Check | Result |
|---|---|
| Backend ESM syntax build | Pass — 141 files checked |
| Frontend production build | Pass — Vite build completed |
| Frontend TypeScript check | Pass |
| Frontend tenant tests | Pass — 5/5 |
| Backend default test run | 14 passed, 23 skipped |
| Database-backed tenant isolation/E2E suites | Not fully re-run in this audit; suites require isolated PostgreSQL targets and are skipped by default |
| Interactive browser walkthrough | Not performed |

## Release recommendation

Do not issue a clean production-ready sign-off yet. Fix the logout/revocation defect first, then verify refresh behavior across two tenants and two browser tabs. After that, run the isolated PostgreSQL tenant suites against a disposable database, verify quota/expiry enforcement, and complete a browser walkthrough of login, dashboard, bookings, POS, settlements, and staff portals.

This report records the audit findings only; no source-code changes were made as part of creating this report.
