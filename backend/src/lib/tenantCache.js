const revisions = new Map();
export const tenantCacheRevision = id => revisions.get(id) || 0;
export const invalidateTenantCache = id => { if (id) revisions.set(id, tenantCacheRevision(id) + 1); };
