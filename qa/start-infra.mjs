/**
 * Start embedded Postgres (port 55432, db exir_test) + RedisMemoryServer.
 * Writes qa/.infra.json and keeps the process alive until SIGINT/SIGTERM.
 * Decision: system Postgres on :5432 needs an unknown password; embedded-postgres
 * gives us an isolated test cluster without Docker.
 */
import { mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import { RedisMemoryServer } from 'redis-memory-server';
import Redis from 'ioredis';
import pg from 'pg';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataDir = join(__dirname, '.pgdata');
const OUT = join(__dirname, '.infra.json');

const PG_PORT = Number(process.env.QA_PG_PORT || 55432);
const PG_USER = 'postgres';
const PG_PASS = 'exir_test_password';
const PG_DB = 'exir_test';

mkdirSync(dataDir, { recursive: true });

const pgServer = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: PG_USER,
  password: PG_PASS,
  port: PG_PORT,
  persistent: true,
  // Arabic product names require UTF8 (default Windows locale was WIN1252).
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
});

console.log('[infra] initialising embedded Postgres…');
try {
  await pgServer.initialise();
} catch (err) {
  // Already initialised on a previous run.
  console.log('[infra] initialise note:', err instanceof Error ? err.message : String(err));
}

console.log('[infra] starting Postgres on', PG_PORT);
await pgServer.start();

try {
  await pgServer.createDatabase(PG_DB);
  console.log('[infra] created database', PG_DB);
} catch (err) {
  console.log('[infra] createDatabase:', err instanceof Error ? err.message : String(err));
}

const databaseUrl = `postgresql://${PG_USER}:${encodeURIComponent(PG_PASS)}@127.0.0.1:${PG_PORT}/${PG_DB}`;

// Ensure pg_trgm
{
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  await client.query('CREATE EXTENSION IF NOT EXISTS pg_trgm');
  await client.end();
  console.log('[infra] pg_trgm ready');
}

console.log('[infra] starting RedisMemoryServer (Memurai on Windows)…');
const redisServer = await RedisMemoryServer.create();
const redisHost = await redisServer.getHost();
const redisPort = await redisServer.getPort();
const redisUrl = `redis://${redisHost}:${redisPort}`;

{
  const r = new Redis(redisUrl, { maxRetriesPerRequest: 1, lazyConnect: true });
  await r.connect();
  try {
    await r.config('SET', 'maxmemory-policy', 'noeviction');
  } catch (err) {
    console.warn('[infra] could not set maxmemory-policy:', err instanceof Error ? err.message : String(err));
  }
  const pong = await r.ping();
  const evalOk = await r.eval('return ARGV[1]', 0, 'ok');
  console.log('[infra] Redis PING=', pong, 'EVAL=', evalOk);
  await r.quit();
}

const info = {
  startedAt: new Date().toISOString(),
  choice: 'embedded-postgres + redis-memory-server (Memurai on Windows)',
  databaseUrl,
  directUrl: databaseUrl,
  redisUrl,
  pgPort: PG_PORT,
  redisHost,
  redisPort,
};
writeFileSync(OUT, JSON.stringify(info, null, 2));
console.log('[infra] wrote', OUT);
console.log(JSON.stringify(info, null, 2));
console.log('[infra] running — Ctrl+C to stop');

const shutdown = async () => {
  console.log('[infra] shutting down…');
  try {
    await redisServer.stop();
  } catch {
    /* ignore */
  }
  try {
    await pgServer.stop();
  } catch {
    /* ignore */
  }
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

// Keep alive
await new Promise(() => {});
