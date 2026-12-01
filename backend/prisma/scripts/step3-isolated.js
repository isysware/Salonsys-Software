import 'dotenv/config';
import { execFileSync } from 'node:child_process';
const url = new URL(process.env.DATABASE_URL);
if (!['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('Local only');
url.pathname = '/salon_step3_isolation_20261201';
const env = { ...process.env, DATABASE_URL: url.toString(), DIRECT_URL: url.toString(), STEP3_ISOLATED: '1', NODE_ENV: 'test' };
execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { env, stdio: 'inherit' });
execFileSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', 'src/__tests__/tenantIsolation.test.js'], { env, stdio: 'inherit' });
