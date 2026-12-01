// This backend runs native ESM; verify every source file rather than transpiling it.
import { readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const files = readdirSync('src', { recursive: true }).filter(p => p.endsWith('.js'));
for (const path of files) execFileSync(process.execPath, ['--check', 'src/' + path], { stdio: 'pipe' });
console.log(`Backend ESM syntax verified: ${files.length} files.`);
