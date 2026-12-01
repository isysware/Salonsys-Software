import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { verifyStep2Integrity } from './verify-tenant-step2.js';

const url = new URL(process.env.DATABASE_URL);
if (!['localhost', '127.0.0.1'].includes(url.hostname) || process.env.NODE_ENV === 'production') throw new Error('Local development only');
const bin = 'C:/Program Files/PostgreSQL/18/bin/';
const backup = '../database_backups/salon_saas_db_pre_step3_20261201.dump';
const args = ['-h', url.hostname, '-p', url.port || '5432', '-U', decodeURIComponent(url.username)];
const options = { env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password) }, stdio: 'pipe' };
const prisma = new PrismaClient();
try {
  const before = await verifyStep2Integrity(prisma);
  writeFileSync('../database_backups/step3-before.json', JSON.stringify(before, null, 2));
  execFileSync(bin + 'pg_dump.exe', [...args, '-Fc', '-f', backup, url.pathname.slice(1)], options);
  execFileSync(bin + 'pg_restore.exe', ['--list', backup], options);
  const testName = 'salon_step3_isolation_20261201';
  await prisma.$executeRawUnsafe(`CREATE DATABASE "${testName}"`);
  execFileSync(bin + 'pg_restore.exe', [...args, '--exit-on-error', '--no-owner', '-d', testName, backup], options);
  url.pathname = '/' + testName;
  const restored = new PrismaClient({ datasources: { db: { url: url.toString() } } });
  try {
    const after = await verifyStep2Integrity(restored);
    if (JSON.stringify(before.financialTotals) !== JSON.stringify(after.financialTotals) || JSON.stringify(before.tableTotals) !== JSON.stringify(after.tableTotals)) throw new Error('Restore mismatch');
    console.log('Backup restored and verified: all 54 counts and 23 financial totals match. Isolated DB: ' + testName);
  } finally { await restored.$disconnect(); }
} finally { await prisma.$disconnect(); }
