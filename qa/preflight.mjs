/**
 * QA preflight: Postgres (name contains test) + pg_trgm + Redis PING/EVAL + noeviction.
 * Reads qa/.infra.json if present, else TEST_DATABASE_URL / REDIS_URL.
 */
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import Redis from 'ioredis';

const __dirname = dirname(fileURLToPath(import.meta.url));
const infraPath = join(__dirname, '.infra.json');
const evidenceDir = join(__dirname, 'evidence');
mkdirSync(evidenceDir, { recursive: true });

function loadUrls() {
  if (existsSync(infraPath)) {
    const j = JSON.parse(readFileSync(infraPath, 'utf8'));
    return {
      databaseUrl: j.databaseUrl || j.TEST_DATABASE_URL,
      redisUrl: j.redisUrl || j.REDIS_URL,
      source: 'qa/.infra.json',
      choice: j.choice,
    };
  }
  return {
    databaseUrl: process.env.TEST_DATABASE_URL || process.env.DATABASE_URL,
    redisUrl: process.env.REDIS_URL,
    source: 'process.env',
    choice: 'env',
  };
}

const { databaseUrl, redisUrl, source, choice } = loadUrls();
const results = [];

function ok(name, detail) {
  results.push({ name, status: 'PASS', detail });
  console.log(`PASS  ${name}: ${detail}`);
}
function fail(name, detail) {
  results.push({ name, status: 'FAIL', detail });
  console.error(`FAIL  ${name}: ${detail}`);
}

if (!databaseUrl) {
  fail('postgres.url', 'No DATABASE_URL / TEST_DATABASE_URL / .infra.json');
} else {
  let dbName = '';
  try {
    dbName = new URL(databaseUrl).pathname.replace(/^\//, '').split('?')[0];
  } catch {
    fail('postgres.parse', 'Unparseable DATABASE_URL');
  }
  if (dbName && !dbName.toLowerCase().includes('test')) {
    fail('postgres.name', `DB name "${dbName}" must contain "test"`);
  } else if (dbName) {
    ok('postgres.name', dbName);
  }

  const client = new pg.Client({ connectionString: databaseUrl });
  try {
    await client.connect();
    const v = await client.query('SELECT version()');
    ok('postgres.reachable', String(v.rows[0].version).slice(0, 60));
    await client.query('CREATE EXTENSION IF NOT EXISTS pg_trgm');
    const ext = await client.query(
      "SELECT extname FROM pg_extension WHERE extname = 'pg_trgm'",
    );
    if (ext.rowCount === 1) ok('postgres.pg_trgm', 'installed');
    else fail('postgres.pg_trgm', 'missing after CREATE EXTENSION');

    await client.query('DROP TABLE IF EXISTS qa_preflight_probe');
    await client.query('CREATE TABLE qa_preflight_probe (id int PRIMARY KEY)');
    await client.query('INSERT INTO qa_preflight_probe VALUES (1)');
    await client.query('DROP TABLE qa_preflight_probe');
    ok('postgres.schema_rw', 'create/insert/drop ok');
    await client.end();
  } catch (err) {
    fail('postgres.connect', err instanceof Error ? err.message : String(err));
    try {
      await client.end();
    } catch {
      /* ignore */
    }
  }
}

if (!redisUrl) {
  fail('redis.url', 'No REDIS_URL / .infra.json');
} else {
  const r = new Redis(redisUrl, { maxRetriesPerRequest: 1, lazyConnect: true, connectTimeout: 5000 });
  try {
    await r.connect();
    const pong = await r.ping();
    if (pong === 'PONG') ok('redis.ping', pong);
    else fail('redis.ping', pong);
    const ev = await r.eval('return redis.call("PING")', 0);
    ok('redis.eval', String(ev));
    let policy = await r.config('GET', 'maxmemory-policy');
    const policyVal = Array.isArray(policy) ? policy[1] : policy;
    if (String(policyVal) !== 'noeviction') {
      try {
        await r.config('SET', 'maxmemory-policy', 'noeviction');
        policy = await r.config('GET', 'maxmemory-policy');
      } catch (err) {
        fail('redis.noeviction', `cannot set: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    const after = Array.isArray(policy) ? policy[1] : policy;
    if (String(after) === 'noeviction') ok('redis.noeviction', after);
    else fail('redis.noeviction', String(after));
    await r.quit();
  } catch (err) {
    fail('redis.connect', err instanceof Error ? err.message : String(err));
  }
}

const summary = {
  at: new Date().toISOString(),
  source,
  choice,
  results,
  pass: results.every((r) => r.status === 'PASS'),
};
writeFileSync(join(evidenceDir, 'preflight.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
process.exit(summary.pass ? 0 : 1);
