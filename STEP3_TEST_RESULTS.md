# Step 3 test results

Date: 2026-12-01. Tests with synthetic records ran only in `salon_step3_isolation_20261201`.

| Verification | Result |
|---|---|
| Restored fresh backup | PASS: 54 counts, 23 financial totals |
| `node prisma/scripts/step3-isolated.js` (backend) | PASS: 17 PostgreSQL/API tests |
| `npm.cmd run test:run` (backend) | PASS: 8 regression tests; 17 database tests intentionally skipped without isolated opt-in |
| `npx.cmd --no-install prisma validate` | PASS |
| `npx.cmd --no-install prisma migrate status` | PASS: 5 migrations, current |
| `npm.cmd run build` (backend) | PASS: 139 ESM source files syntax checked |
| `npm.cmd run build` (frontend) | PASS: 2091 modules; no frontend source edits |
| Live localhost API | PASS: health, branches, bookings, invoices, owner dashboard, clients, services, staff, audit-events all HTTP 200 |
| `node prisma/scripts/step3-reconcile.js` | PASS: 54 counts and 23 totals unchanged; zero null/orphan tenant references |

## PostgreSQL isolation tests

1. Operational queries without tenant context fail closed.
2. Direct/inherited queries, counts and sums are isolated.
3. Forged tenant headers and stale membership JWTs are rejected.
4. Owner API lists and arbitrary other-tenant IDs are isolated.
5. All 22 historical bookings remain reportable by their owner.
6. Cross-tenant update, upsert, bulk reassignment and delete are blocked.
7. Scalar foreign IDs and shared-branch connections are checked.
8. New writes populate tenantId; settings and sequences are separate.
9. Suspended tenants are rejected on requests and refresh.
10. Concurrent refresh rotation succeeds exactly once and retains tenant context.
11. Representative finance, report, search and dashboard APIs work without foreign records.
12. Direct database writes cannot bypass tenant reference constraints.
13. Child IDs are protected and legitimate nested creates work.
14. Branch-admin restriction and staff personal dashboard permissions remain.
15. Dashboard cache tenant separation and write invalidation work.
16. Concurrent idempotent posting executes once; changed payload is rejected.
17. Real isolated POS checkout posts a PKR 100 house-service invoice once, preserves its PKR 100 due, and rejects other-tenant access.

Existing Booking and Staff Dashboard regressions: 8 passed. The isolated fixtures are repeatable and do not use application DATABASE_URL/DIRECT_URL; the runner explicitly binds both.

## Reconciliation

Invoice total 80,340.00; net sales 66,500.00; tax 10,640.00; tips 3,200.00; paid 71,380.00; due 8,960.00; active invoice payments 70,380.00; booking totals 74,660.00; net booking payments 15,500.00; drawer net 231,380.00; account net 0.00; account opening balances 2,418,500.00; remaining stock and net stock movements 79.0000; supplier payable 63,500.00; payslip payable 137,250.0000; net commissions 12,600.00; collected tips 7,200.00. Remaining tracked refund/expense/completed-payout sums remain zero. Every metric has zero difference.

Full exact evidence is stored in `database_backups/step3-before.json` and `step3-after.json`. Financial calculation files are unchanged. A full end-to-end test for every financial workflow and frontend TypeScript lint were not run; no such coverage is claimed.
