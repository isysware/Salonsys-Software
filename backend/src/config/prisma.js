// Operational access fails closed outside authenticated context.
import { PrismaClient } from '@prisma/client';
import { env } from './env.js';
import { scopedClient } from '../lib/tenantPrisma.js';
export { TENANT_OWNED_MODELS, PARENT_TENANT_RELATIONS } from '../lib/tenantModels.js';
const base = new PrismaClient({ log: env.isDev ? ['error', 'warn'] : ['error'] });
export default scopedClient(base);
