// src/server.js
// Entry point — loads env, connects to DB, and starts HTTP server.

import 'dotenv/config';
import app    from './app.js';
import prisma, { basePrisma } from './config/prisma.js';
import { env } from './config/env.js';

const databaseName = (url) => {
  try { return new URL(url).pathname.replace(/^\//, '').split('?')[0] || null; } catch { return null; }
};

const assertIntegrationEnvironment = async () => {
  if (!env.integrationEnabled) return;
  const connected = await basePrisma.$queryRaw`SELECT current_database() AS database_name`;
  const actualDatabase = connected[0]?.database_name;
  if (actualDatabase !== env.integrationExpectedDatabase || databaseName(env.databaseUrl) !== env.integrationExpectedDatabase) {
    throw new Error('[Integration Config Error] Connected database does not match the configured integration environment.');
  }
  if (!env.integrationAllowedDestinationUrl || !env.integrationToken || !env.integrationContractVersion) {
    throw new Error('[Integration Config Error] Integration destination, token and contract must be explicitly configured.');
  }
  if (env.integrationEnvironment === 'QA') {
    if (env.integrationExpectedDatabase !== 'salon_saas_qa_batch2_20261214') throw new Error('[Integration Config Error] QA receiver requires the isolated Operational QA database.');
    const target = new URL(env.integrationAllowedDestinationUrl);
    if (!['127.0.0.1', 'localhost'].includes(target.hostname) || target.port !== '5001') throw new Error('[Integration Config Error] QA receiver must be paired with the isolated QA destination.');
  }
};

const start = async () => {
  try {
    // Verify DB connectivity before accepting traffic
    await prisma.$connect();
    await assertIntegrationEnvironment();
    console.log('✅  Database connected');

    app.listen(env.port, () => {
      console.log(`🚀  SalonOS API running on http://localhost:${env.port}/api/v1`);
      console.log(`📌  Environment: ${env.nodeEnv}`);
    });
  } catch (err) {
    console.error('❌  Failed to start server:', err.message);
    process.exit(1);
  }
};

// Graceful shutdown
process.on('SIGTERM', async () => {
  console.log('SIGTERM received — shutting down gracefully...');
  await prisma.$disconnect();
  process.exit(0);
});

process.on('SIGINT', async () => {
  await prisma.$disconnect();
  process.exit(0);
});

start();
