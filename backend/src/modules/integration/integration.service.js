import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcrypt';
import { basePrisma as prisma } from '../../config/prisma.js';
import { env } from '../../config/env.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = '2026-12-11.v1';
const subscriptionToTenant = (status) => ['SUSPENDED', 'EXPIRED', 'CANCELLED'].includes(status) ? 'SUSPENDED' : status === 'ACTIVE' ? 'ACTIVE' : 'TRIAL';
const jsonHash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const pageRegistry = JSON.parse(fs.readFileSync(path.join(backendRoot, 'page-entitlement-registry.json'), 'utf8'));
const PAGE_KEYS = new Set((pageRegistry.entries || []).map((entry) => entry.key));

function pageContract(payload) {
  const mode = payload.entitlementMode || 'LEGACY_MODULES';
  if (!['LEGACY_MODULES', 'PAGE_LEVEL'].includes(mode)) throw Object.assign(new Error('Invalid entitlement mode'), { statusCode: 400 });
  const keys = payload.pageEntitlementKeys;
  if (mode === 'PAGE_LEVEL' && !Array.isArray(keys)) throw Object.assign(new Error('Page-level payload requires pageEntitlementKeys'), { statusCode: 400 });
  if (keys !== undefined) {
    if (!Array.isArray(keys) || new Set(keys).size !== keys.length || keys.some((key) => !PAGE_KEYS.has(key))) {
      throw Object.assign(new Error('Invalid page entitlement keys'), { statusCode: 400 });
    }
  }
  return { mode, keys: Array.isArray(keys) ? keys : [] };
}

function validateEnvelope(body) {
  if (!body || body.contractVersion !== VERSION || !body.eventId || !body.idempotencyKey || !body.aggregateId || !body.eventType || !body.occurredAt || !body.payload) {
    const error = new Error('Invalid integration event envelope'); error.statusCode = 400; throw error;
  }
  return body;
}

const applyProvisioning = async (tx, envelope) => {
  const p = envelope.payload;
  const contract = pageContract(p);
  const status = p.subscriptionStatus === 'PENDING' ? 'TRIALING' : (p.subscriptionStatus || 'TRIALING');
  let tenant = await tx.tenant.findUnique({ where: { platformTenantId: p.platformTenantId || envelope.aggregateId } });
  if (!tenant) {
    tenant = await tx.tenant.create({ data: {
      name: p.name, slug: p.slug, platformTenantId: p.platformTenantId || envelope.aggregateId,
      status: subscriptionToTenant(status), contactName: p.owner?.name || null, contactEmail: p.owner?.email || null,
      timezone: p.timezone || 'Asia/Karachi', currency: p.currency || 'PKR', country: 'Pakistan', address: '', city: '', contactPhone: '',
    } });
  }
  let branch = await tx.branch.findFirst({ where: { tenantId: tenant.id, isActive: true }, orderBy: { createdAt: 'asc' } });
  const branchInput = p.branches?.[0];
  if (!branch) {
    branch = await tx.branch.create({ data: {
      tenantId: tenant.id, name: branchInput?.name || `${tenant.name} Main Branch`, code: branchInput?.branchCode || 'BR-001',
      address: '', city: branchInput?.city || '', phone: '', timezone: tenant.timezone, currency: tenant.currency,
    } });
  }
  let owner = p.owner?.email ? await tx.user.findUnique({ where: { email: p.owner.email } }) : null;
  if (owner && owner.tenantId !== tenant.id) { const error = new Error('Owner email belongs to another tenant'); error.statusCode = 409; throw error; }
  if (!owner && p.owner?.email) {
    owner = await tx.user.create({ data: {
      tenantId: tenant.id, branchId: branch.id, name: p.owner.name || 'Salon Owner', email: p.owner.email,
      // The provisioned salon owner is the tenant-scoped operational
      // super-admin. Operational authorization remains tenant-isolated, so
      // this grants branch-management capability without platform-wide access.
      role: 'SUPER_ADMIN', title: 'Salon Owner', passwordHash: await bcrypt.hash(randomBytes(32).toString('base64url'), 12), plainPassword: null,
    } });
  } else if (owner && (!owner.branchId || !owner.isActive)) {
    owner = await tx.user.update({ where: { id: owner.id }, data: { branchId: owner.branchId || branch.id, isActive: true } });
  }
  const quotas = p.quotas || {};
  const entitlement = await tx.tenantEntitlement.upsert({
    where: { tenantId: tenant.id },
    create: { tenantId: tenant.id, planCode: p.planCode || 'STARTER', planName: p.planCode || null, subscriptionStatus: status, maxBranches: quotas.maxBranches || 1, maxUsers: quotas.maxUsers || 5, maxStaff: quotas.maxStaff || 10, enabledFeatures: p.allowedModules || {}, entitlementMode: contract.mode, registryVersion: p.registryVersion || 0, pageEntitlementKeys: contract.keys, sourcePlanVersionId: p.planVersionId || null, subscriptionStartsAt: p.periodStart ? new Date(p.periodStart) : null, subscriptionEndsAt: p.periodEnd ? new Date(p.periodEnd) : null, platformSubscriptionId: p.subscriptionId || null, syncVersion: p.syncVersion || 1, lastSyncedAt: new Date() },
    update: { planCode: p.planCode || undefined, subscriptionStatus: status, maxBranches: quotas.maxBranches || undefined, maxUsers: quotas.maxUsers || undefined, maxStaff: quotas.maxStaff || undefined, enabledFeatures: p.allowedModules || undefined, entitlementMode: contract.mode, registryVersion: p.registryVersion || undefined, pageEntitlementKeys: contract.keys, sourcePlanVersionId: p.planVersionId || undefined, subscriptionStartsAt: p.periodStart ? new Date(p.periodStart) : undefined, subscriptionEndsAt: p.periodEnd ? new Date(p.periodEnd) : undefined, platformSubscriptionId: p.subscriptionId || undefined, syncVersion: p.syncVersion || { increment: 1 }, lastSyncedAt: new Date() },
  });
  await tx.tenant.update({ where: { id: tenant.id }, data: { status: subscriptionToTenant(status), isActive: !['SUSPENDED', 'EXPIRED', 'CANCELLED'].includes(status), suspendedAt: ['SUSPENDED', 'EXPIRED'].includes(status) ? new Date() : null } });
  return { accepted: true, externalTenantId: tenant.id, externalDefaultBranchId: branch.id, externalOwnerUserId: owner?.id, syncVersion: entitlement.syncVersion };
};

const applyLifecycle = async (tx, envelope) => {
  const p = envelope.payload;
  const tenant = await tx.tenant.findUnique({ where: { platformTenantId: p.platformTenantId || envelope.aggregateId } });
  if (!tenant) { const error = new Error('Tenant mapping not found'); error.statusCode = 404; throw error; }
  const ent = await tx.tenantEntitlement.findUnique({ where: { tenantId: tenant.id } });
  // Lifecycle events may intentionally omit entitlement fields. Preserve the
  // last accepted contract instead of silently downgrading PAGE_LEVEL tenants
  // to LEGACY_MODULES with an empty page-key set.
  const contract = pageContract({
    ...p,
    entitlementMode: p.entitlementMode ?? ent?.entitlementMode,
    pageEntitlementKeys: p.pageEntitlementKeys ?? ent?.pageEntitlementKeys,
  });
  const rawStatus = p.subscriptionStatus || p.effectiveSubscriptionStatus || p.status || ent?.subscriptionStatus;
  const status = rawStatus === 'PENDING' ? 'TRIALING' : rawStatus === 'GRACE' ? 'GRACE_PERIOD' : rawStatus;
  const incomingVersion = Number(p.syncVersion || 0);
  if (envelope.eventType !== 'plan_entitlements.updated' && incomingVersion && incomingVersion <= ent.syncVersion) return { accepted: true, externalTenantId: tenant.id, syncVersion: ent.syncVersion, stale: true };
  const updated = await tx.tenantEntitlement.update({ where: { tenantId: tenant.id }, data: { subscriptionStatus: status, ...(p.planCode ? { planCode: p.planCode } : {}), ...(p.planName ? { planName: p.planName } : {}), ...(p.subscriptionStartsAt ? { subscriptionStartsAt: new Date(p.subscriptionStartsAt) } : {}), ...(p.subscriptionEndsAt ? { subscriptionEndsAt: new Date(p.subscriptionEndsAt) } : {}), ...(p.allowedModules ? { enabledFeatures: p.allowedModules } : {}), entitlementMode: contract.mode, registryVersion: p.registryVersion || undefined, pageEntitlementKeys: contract.keys, sourcePlanVersionId: p.planVersionId || undefined, ...(p.quotas?.maxBranches ? { maxBranches: p.quotas.maxBranches } : {}), ...(p.quotas?.maxUsers ? { maxUsers: p.quotas.maxUsers } : {}), ...(p.quotas?.maxStaff ? { maxStaff: p.quotas.maxStaff } : {}), syncVersion: incomingVersion > (ent?.syncVersion || 0) ? incomingVersion : { increment: 1 }, lastSyncedAt: new Date() } });
  await tx.tenant.update({ where: { id: tenant.id }, data: { status: subscriptionToTenant(status), isActive: !['SUSPENDED', 'EXPIRED', 'CANCELLED'].includes(status), suspendedAt: ['SUSPENDED', 'EXPIRED'].includes(status) ? new Date() : null } });
  return { accepted: true, externalTenantId: tenant.id, syncVersion: Math.max(updated.syncVersion, ent?.syncVersion || 0) };
};

export async function receiveIntegrationEvent(envelope) {
  validateEnvelope(envelope);
  const occurredAt = new Date(envelope.occurredAt);
  if (Number.isNaN(occurredAt.valueOf())) { const error = new Error('Invalid occurredAt'); error.statusCode = 400; throw error; }
  const existing = await prisma.integrationEventReceipt.findUnique({ where: { eventId: envelope.eventId } });
  if (existing) return existing.responseJson;
  const prior = await prisma.integrationEventReceipt.findFirst({ where: { aggregateId: envelope.aggregateId }, orderBy: { occurredAt: 'desc' } });
  if (prior && occurredAt < prior.occurredAt) { const error = new Error('Stale integration event'); error.statusCode = 409; throw error; }
  const result = await prisma.$transaction(async (tx) => {
    const response = envelope.eventType === 'tenant.provisioned' ? await applyProvisioning(tx, envelope) : await applyLifecycle(tx, envelope);
    await tx.integrationEventReceipt.create({ data: { eventId: envelope.eventId, idempotencyKey: envelope.idempotencyKey, aggregateId: envelope.aggregateId, eventType: envelope.eventType, contractVersion: envelope.contractVersion, payloadHash: jsonHash(envelope.payload), occurredAt, responseJson: response } });
    return response;
  });
  return result;
}

export { VERSION, env };
