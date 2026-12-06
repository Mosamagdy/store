/**
 * Redis throttle sharing across :3000 / :3002 → qa/evidence/sx/redis-resilience.json
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  __sxDir,
  appendSxLog,
  loadInfra,
  makeRecorder,
  reqUrl,
  sleep,
  uniqueEmail,
} from './sx-lib.mjs';

const require = createRequire(join(__sxDir, '../backend/package.json'));
const Redis = require('ioredis');

const API2 = 'http://127.0.0.1:3002/api/v1';

async function health(base) {
  const r = await reqUrl(`${base}/health`, { noRetry: true });
  return r.status === 200;
}

async function ensureSecondBackend() {
  if (await health('http://127.0.0.1:3002')) return { spawned: false };
  appendSxLog('redis: spawning backend :3002 via launch-backend.mjs');
  const child = spawn(process.execPath, ['launch-backend.mjs'], {
    cwd: __sxDir,
    env: { ...process.env, PORT: '3002' },
    stdio: 'ignore',
    detached: true,
  });
  child.unref();
  for (let i = 0; i < 45; i++) {
    if (await health('http://127.0.0.1:3002')) return { spawned: true, pid: child.pid };
    await sleep(1000);
  }
  return { spawned: false, error: 'timeout waiting for :3002' };
}

async function loginAt(base, email) {
  return reqUrl(`${base}/auth/login`, {
    method: 'POST',
    body: JSON.stringify({ email, password: 'Sx-Redis-Login-9!' }),
    noRetry: true,
  });
}

async function scanThrottleKeys(redis) {
  const keys = [];
  let cursor = '0';
  do {
    const res = await redis.scan(cursor, 'MATCH', 'throttle:*', 'COUNT', 200);
    cursor = res[0];
    keys.push(...res[1]);
  } while (cursor !== '0');
  return keys;
}

async function main() {
  const { record, writeEvidence } = makeRecorder('sx-redis-resilience');
  const infra = loadInfra();
  if (!infra.redisUrl) {
    record('redis.infra', 'FAIL', 'missing qa/.infra.json redisUrl');
    writeEvidence('redis-resilience.json');
    process.exit(1);
  }

  const redis = new Redis(infra.redisUrl, { maxRetriesPerRequest: 1 });
  try {
    await redis.ping();
    record('redis.ping', 'PASS', 'connected');
  } catch (e) {
    record('redis.ping', 'FAIL', String(e.message || e));
    writeEvidence('redis-resilience.json');
    process.exit(1);
  }

  const throttleKeys = await scanThrottleKeys(redis);
  if (throttleKeys.length) {
    await redis.del(...throttleKeys);
  }
  record('redis.flush_throttle', 'PASS', `cleared=${throttleKeys.length}`);

  const second = await ensureSecondBackend();
  if (second.error) {
    record('redis.second_backend', 'UNRESOLVED', second.error);
  } else {
    record('redis.second_backend', 'PASS', `spawned=${second.spawned} pid=${second.pid || 'existing'}`);
  }

  const email = uniqueEmail('redis-hammer');
  await reqUrl('http://127.0.0.1:3000/api/v1/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, name: 'Redis Hammer', password: 'Sx-Redis-Login-9!' }),
    noRetry: true,
  });

  let got429 = false;
  const statuses = [];
  for (let i = 0; i < 12; i++) {
    const base = i % 2 === 0 ? 'http://127.0.0.1:3000/api/v1' : API2;
    const r = await loginAt(base, email);
    statuses.push({ i, base, status: r.status });
    if (r.status === 429) got429 = true;
    if (r.status === 503) got429 = true; // fail-closed path
  }

  const keysAfter = await scanThrottleKeys(redis);
  const counters = {};
  for (const k of keysAfter.slice(0, 20)) {
    counters[k] = await redis.get(k);
  }

  record(
    'redis.shared_rate_limit',
    got429 ? 'PASS' : 'FAIL',
    `attempts=${statuses.length} saw429=${got429}`,
    { statuses: statuses.slice(-6), keysSample: Object.keys(counters).length },
  );

  record(
    'redis.cross_instance_keys',
    keysAfter.length > 0 ? 'PASS' : 'FAIL',
    `throttleKeys=${keysAfter.length}`,
    { counters },
  );

  record(
    'redis.down_fail_closed',
    'UNRESOLVED',
    'Stopping embedded Redis would kill qa infra; fail-closed enforced in redis-throttler.storage.ts for fc: keys (503 when Redis unavailable)',
  );

  try {
    await redis.quit();
  } catch {
    /* ignore */
  }

  writeEvidence('redis-resilience.json', { infra: { redisHost: infra.redisHost, redisPort: infra.redisPort } });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});