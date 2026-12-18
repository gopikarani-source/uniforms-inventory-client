// Starts the server on a COPY of the data (never the real data/db.json), runs scripts/api-test.mjs, stops it.
//   node scripts/run-api-test.mjs           uses data/db-before-v3.json (or db.json) if present, else a fresh database
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uinv-api-'));
const src = ['db-before-v3.json', 'db.json'].map((f) => path.join(root, 'data', f)).find((f) => fs.existsSync(f));
if (src) fs.copyFileSync(src, path.join(tmp, 'db.json'));
console.log(`Data: ${src ? `copy of ${path.basename(src)}` : 'fresh database'} in ${tmp}`);
const PORT = process.env.TEST_PORT || '3099';

const server = spawn(process.execPath, ['server/index.js'], {
  cwd: root,
  env: { ...process.env, DATA_DIR: tmp, PORT, STORAGE: 'file', AUTH_MODE: 'local', MAIL_PROVIDER: 'outbox', LOG_FORMAT: 'text', JOB_KEY: 'test-job-key-1234567890' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
server.stdout.on('data', (d) => (log += d));
server.stderr.on('data', (d) => (log += d));

const base = `http://localhost:${PORT}`;
let up = false;
for (let i = 0; i < 60 && !up; i++) {
  await new Promise((r) => setTimeout(r, 500));
  up = await fetch(`${base}/api/health`).then((r) => r.ok).catch(() => false);
}
if (!up) {
  console.error('Server did not start:\n' + log);
  server.kill();
  process.exit(1);
}
const test = spawn(process.execPath, ['scripts/api-test.mjs', base], { cwd: root, stdio: 'inherit', env: { ...process.env, TEST_DATA_DIR: tmp } });
const code = await new Promise((r) => test.on('exit', r));
server.kill();
if (code) console.log('\nServer log (last 3000 chars):\n' + log.slice(-3000));
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(code);
