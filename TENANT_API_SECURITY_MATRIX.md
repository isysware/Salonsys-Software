# Tenant API security matrix

All operational routers retain authentication and existing role authorization. The common database boundary requires tenant context; SQL ownership constraints independently protect writes. A tenant owner's ALL selection includes only their own tenant.

| Module | Tenant boundary / additional protection | Verification |
|---|---|---|
| Authentication | Authoritative user membership, JWT tenant, status, host/slug, atomic refresh rotation | PostgreSQL/API tests |
| Branches and users | Tenant-owned lookups, branch/role helpers, immutable ownership | Owner IDOR and branch-admin tests; live branches |
| Staff and HR | Tenant/branch reads and reference checks; inherited compensation records | Staff dashboard regression/API; shared DB guard |
| Customers/CRM | Tenant/branch queries and unique branch phone rules | API list; rejected foreign branch create |
| Appointments | Tenant context, child ownership, existing staff/branch scheduling checks | API list; common child/reference guards |
| Bridal/groom bookings | Tenant queries, child ownership, scoped locks, existing duplicate handoff checks | Historical reporting plus booking regressions |
| POS/invoices/payments/refunds/dues | Tenant-filtered queries and locks; referenced accounts/drawers; transactional idempotency | Real isolated checkout and retry; foreign invoice denied |
| Services/packages | Tenant/branch ownership, category/service/tax references, nested child validation | API services; real nested package create |
| Inventory/suppliers/stock | Tenant-specific masters, branch availability, supplier/batch ownership, scoped stock locks | Detail IDOR; master write guards |
| Cash/bank accounts/settlements | Tenant-filtered ledgers/aggregates/row locks, drawer/account references | Shared enforcement; totals reconciliation |
| Expenses | Tenant reads/writes/locks, account/drawer references | Shared enforcement; totals reconciliation |
| Attendance/leave/payroll | Tenant reads/writes, staff/run/payslip ownership, scoped locks | Shared enforcement; payroll totals reconciliation |
| Commissions/tips | Tenant queries, inherited statement ownership, receipt/allocation references and locks | Shared enforcement; commission/tip totals reconciliation |
| Reports/general ledger/exports | Tenant-filtered source queries, counts and aggregates; existing report roles | Sales report API; no foreign data; frontend export consumes scoped API data |
| Dashboard/notifications | Scoped source queries, tenant cache identity and invalidation | Owner/staff APIs, cache separation test |
| Settings/tax/payment sharing | Composite settings identity; tenant-owned branch connections; independent join-table triggers | Separate settings and rejected foreign shared branch tests |
| Sequences/idempotency | Tenant-scoped allocation and keys, original transaction boundaries | Sequence and concurrent posting tests |
| Audit | Mandatory tenant attribution; generic unexpected-error responses | Live API and zero-null reconciliation |
| Devices | Tenant/branch data and device-log parent ownership | Common query/reference enforcement; hardware not exercised |

Rows marked shared enforcement were checked through the common database boundary, schema constraints and reconciliation, not a separate full mutation scenario for every endpoint. Unsupported new nested mutation operations are rejected until explicitly implemented. Reset Test Data was not called.
