/**
 * Launch Nest from backend/dist using backend/.env.test + qa/.infra.json overrides.
 * Aborts if DB host is not loopback.
 */
import { readFileSync, createWriteStream, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const backendDir = join(root, 'backend');
const envFile = join(backendDir, '.env.test');
const infraFile = join(__dirname, '.infra.json');

function assertLoopback(label, value) {
  const u = new URL(value);
  if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') {
    throw new Error(`REFUSING ${label}: non-loopback host ${u.hostname}`);
  }
}

const env = { ...process.env };
for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
  if (!line || line.startsWith('#')) continue;
  const i = line.indexOf('=');
  if (i < 0) continue;
  env[line.slice(0, i)] = line.slice(i + 1);
}

if (existsSync(infraFile)) {
  const infra = JSON.parse(readFileSync(infraFile, 'utf8'));
  assertLoopback('DATABASE_URL', infra.databaseUrl);
  assertLoopback('REDIS_URL', infra.redisUrl);
  env.DATABASE_URL = infra.databaseUrl;
  env.DIRECT_URL = infra.directUrl || infra.databaseUrl;
  env.TEST_DATABASE_URL = infra.databaseUrl;
  env.REDIS_URL = infra.redisUrl;
}

assertLoopback('DATABASE_URL', env.DATABASE_URL);
const port = String(process.env.PORT || '3000');
if (port === '3001') {
  throw new Error('REFUSING PORT=3001 (foreign Nest / remote DB risk)');
}
env.PORT = port;
env.APP_URL = env.APP_URL?.replace(/:\d+$/, `:${port}`) || `http://127.0.0.1:${port}`;

// Keep revalidate + browser SSE CORS on harness ports (3011 storefront / 4201 admin).
if (!String(env.STOREFRONT_URL || '').includes(':3011')) {
  env.STOREFRONT_URL = 'http://127.0.0.1:3011';
}
const corsNeeded = [
  'http://127.0.0.1:3011',
  'http://localhost:3011',
  'http://127.0.0.1:4201',
  'http://localhost:4201',
];
const corsSet = new Set(
  String(env.CORS_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);
for (const o of corsNeeded) corsSet.add(o);
env.CORS_ORIGINS = [...corsSet].join(',');

const child = spawn(process.execPath, ['dist/main'], {
  cwd: backendDir,
  env,
  stdio: ['ignore', 'pipe', 'pipe'],
});

const out = createWriteStream(join(__dirname, 'evidence', `backend-${port}.log`), { flags: 'a' });
child.stdout.pipe(out);
child.stderr.pipe(out);
child.stdout.on('data', (d) => process.stdout.write(d));
child.stderr.on('data', (d) => process.stderr.write(d));
console.log('spawned', child.pid, `PORT=${port}`);
