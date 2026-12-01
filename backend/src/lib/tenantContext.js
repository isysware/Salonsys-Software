import { AsyncLocalStorage } from 'node:async_hooks';

const tenantStorage = new AsyncLocalStorage();

/**
 * Run a callback inside a scoped tenant request context.
 * All nested awaits and Prisma queries read `getTenantContext()` automatically.
 */
export const runWithTenantContext = (ctx, fn) => tenantStorage.run(ctx, fn);

export const getTenantContext = () => tenantStorage.getStore() || null;

export const getCurrentTenantId = () => tenantStorage.getStore()?.tenantId || null;

/**
 * Temporarily bypass automatic Prisma tenant scoping ONLY for verified system/platform operations
 * (such as pre-auth public lookup or Step 2 backfill scripts). Never expose to user-controlled routes.
 */
export const runWithoutTenantScope = (fn) =>
  tenantStorage.run({ ...(tenantStorage.getStore() || {}), bypassTenantCheck: true }, fn);
