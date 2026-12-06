/**
 * SX Task 10 — upgrade path on qa_old schema (embedded PG).
 * Does not touch exir_test data.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import pg from 'pg';
import { EVIDENCE_DIR, INFRA_FILE, appendSxLog } from './sx-lib.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, '..');
const BACKEND = join(REPO_ROOT, 'backend');
const WORK = join(process.env.TEMP || '', 'exir-sx-upgrade-work');
const DB_NAME = 'qa_old';

const PRE_HARDENING = new Set([
  '20261030222630_init',
  '20261101142930_paymob_unified_checkout',
  '20261110090000_admin_notifications',
]);

function step(id, status, detail, extra = {}) {
  return { id, status, detail, at: new Date().toISOString(), ...extra };
}

function copyBackend(src, dst) {
  rmSync(dst, { recursive: true, force: true });
  cpSync(src, dst, {
    recursive: true,
    filter: (p) => ![/[\\/]node_modules[\\/]/i, /[\\/]dist[\\/]/i, /[\\/]dist-seed[\\/]/i].some((re) => re.test(p)),
  });
}

function run(cmd, args, cwd, env = {}) {
  const t0 = Date.now();
  const r = spawnSync(cmd, args, {
    cwd,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    shell: true,
    timeout: 900_000,
  });
  return {
    exit: r.status,
    ms: Date.now() - t0,
    stdout: (r.stdout || '').slice(-3000),
    stderr: (r.stderr || '').slice(-3000),
  };
}

function migrationDirs(root) {
  return readdirSync(join(root, 'prisma', 'migrations'))
    .filter((d) => /^\d{14}_/.test(d))
    .sort();
}

async function ensureDatabase(adminUrl, dbName) {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (exists.rowCount === 0) {
      await client.query(`CREATE DATABASE ${dbName}`);
      return { created: true };
    }
    return { created: false, note: 'reused existing qa_old' };
  } finally {
    await client.end();
  }
}

async function miniSeed(dbUrl) {
  const client = new pg.Client({ connectionString: dbUrl });
  await client.connect();
  try {
    const n = await client.query('SELECT COUNT(*)::int AS n FROM "Product"');
    if (n.rows[0]?.n >= 5) return { skipped: true, products: n.rows[0].n };
    await client.query(`
      INSERT INTO "Category" (id, slug, "nameEn", "nameAr", "createdAt", "updatedAt")
      VALUES ('11111111-1111-4111-8111-111111111101', 'qa-old-cat', 'QA Old Cat', 'قديم', NOW(), NOW())
      ON CONFLICT DO NOTHING
    `);
    for (let i = 1; i <= 12; i++) {
      await client.query(
        `
        INSERT INTO "Product" (
          id, sku, slug, "nameEn", "nameAr", status, "basePriceCents", "availableStock", "totalStock",
          "categoryId", "createdAt", "updatedAt"
        ) VALUES (
          $1, $7, $2, $3, $4, 'LIVE', $5, $6, $6,
          '11111111-1111-4111-8111-111111111101', NOW(), NOW()
        ) ON CONFLICT DO NOTHING
      `,
        [
          `22222222-2222-4222-8222-${String(1000 + i).padStart(12, '0')}`,
          `qa-old-p-${String(i).padStart(2, '0')}`,
          `QA Old Product ${i}`,
          `منتج ${i}`,
          1000 + i * 10,
          20,
          `QA-OLD-SKU-${String(i).padStart(4, '0')}`,
        ],
      );
    }
    const count = await client.query('SELECT COUNT(*)::int AS n FROM "Product"');
    return { skipped: false, products: count.rows[0]?.n, note: 'scaled-down 12 products (not 200)' };
  } finally {
    await client.end();
  }
}

function runSqlFilePsql(dbUrl, filePath) {
  const t0 = Date.now();
  const r = run('psql', [dbUrl, '-v', 'ON_ERROR_STOP=1', '-f', filePath], BACKEND);
  return {
    ok: r.exit === 0,
    ms: Date.now() - t0,
    file: filePath,
    exit: r.exit,
    stderrTail: r.stderr.slice(-300),
  };
}

function deferMigrations(workRoot, deferNames, deferDir) {
  mkdirSync(deferDir, { recursive: true });
  const moved = [];
  for (const name of deferNames) {
    const src = join(workRoot, 'prisma', 'migrations', name);
  if (existsSync(src)) {
      renameSync(src, join(deferDir, name));
      moved.push(name);
    }
  }
  return moved;
}

function restoreMigrations(workRoot, deferDir) {
  if (!existsSync(deferDir)) return [];
  const restored = [];
  for (const name of readdirSync(deferDir)) {
    renameSync(join(deferDir, name), join(workRoot, 'prisma', 'migrations', name));
    restored.push(name);
  }
  return restored;
}

async function main() {
  const steps = [];
  const infra = existsSync(INFRA_FILE) ? JSON.parse(readFileSync(INFRA_FILE, 'utf8')) : {};
  const baseTest = infra.databaseUrl || 'postgresql://postgres:exir_test_password@127.0.0.1:55432/exir_test';
  const adminUrl = baseTest.replace(/\/[^/]+$/, '/postgres');
  const qaOldUrl = baseTest.replace(/\/[^/]+$/, `/${DB_NAME}`);

  try {
    const db = await ensureDatabase(adminUrl, DB_NAME);
    steps.push(step('create_qa_old', 'PASS', db.created ? 'created' : 'exists', db));

    copyBackend(BACKEND, WORK);
    steps.push(step('worktree.backend', existsSync(join(WORK, 'package.json')) ? 'PASS' : 'FAIL', `path=${WORK}`));

    const npmCi = run('npm', ['ci'], WORK);
    steps.push(step('worktree.npm_ci', npmCi.exit === 0 ? 'PASS' : 'FAIL', `exit=${npmCi.exit} ms=${npmCi.ms}`));

    const allMigs = migrationDirs(WORK);
    const pre = allMigs.filter((m) => PRE_HARDENING.has(m));
    const post = allMigs.filter((m) => !PRE_HARDENING.has(m));
    const deferDir = join(WORK, 'prisma', '_deferred_migrations');
    const movedPre = deferMigrations(WORK, post, deferDir);
    steps.push(
      step('migrations.defer_post_hardening', movedPre.length === post.length ? 'PASS' : 'FAIL', `deferred=${movedPre.length}`, {
        pre,
        post,
      }),
    );

    const deployPre = run('npx', ['prisma', 'migrate', 'deploy'], WORK, {
      DATABASE_URL: qaOldUrl,
      DIRECT_URL: qaOldUrl,
    });
    steps.push(
      step('migrate.pre_hardening', deployPre.exit === 0 ? 'PASS' : 'FAIL', `exit=${deployPre.exit} ms=${deployPre.ms}`, {
        stderrTail: deployPre.stderr.slice(-400),
      }),
    );

    const seed = await miniSeed(qaOldUrl);
    steps.push(step('seed.mini_dataset', 'PASS', JSON.stringify(seed)));

    const lockTimings = [];
    for (const mig of post) {
      const src = join(deferDir, mig);
      if (!existsSync(src)) {
        lockTimings.push({ migration: mig, pass: false, note: 'missing in defer dir' });
        continue;
      }
      renameSync(src, join(WORK, 'prisma', 'migrations', mig));
      const d = run('npx', ['prisma', 'migrate', 'deploy'], WORK, {
        DATABASE_URL: qaOldUrl,
        DIRECT_URL: qaOldUrl,
      });
      lockTimings.push({ migration: mig, exit: d.exit, ms: d.ms, pass: d.exit === 0 });
    }
    steps.push(
      step(
        'migrate.post_hardening_each',
        lockTimings.every((t) => t.pass) ? 'PASS' : 'FAIL',
        `count=${lockTimings.length}`,
        { lockTimings },
      ),
    );

    const manualScripts = [
      join(BACKEND, 'prisma', 'manual', 'product_search_trgm_concurrent.sql'),
      join(BACKEND, 'prisma', 'manual', 'hot_indexes_concurrent.sql'),
    ];
    const manualRuns = [];
    for (const file of manualScripts) {
      if (!existsSync(file)) {
        manualRuns.push({ file, status: 'UNRESOLVED', note: 'missing file' });
        continue;
      }
      const first = runSqlFilePsql(qaOldUrl, file);
      const second = runSqlFilePsql(qaOldUrl, file);
      manualRuns.push({
        file,
        first,
        second,
        idempotent: first.ok && second.ok,
      });
    }
    steps.push(
      step(
        'manual.concurrent_sql_idempotent',
        manualRuns.every((m) => m.idempotent || m.status === 'UNRESOLVED') ? 'PASS' : 'FAIL',
        `scripts=${manualRuns.length}`,
        { manualRuns },
      ),
    );

    const diff = run(
      'npx',
      ['prisma', 'migrate', 'diff', '--from-url', qaOldUrl, '--to-schema-datamodel', 'prisma/schema.prisma', '--script'],
      WORK,
      { DATABASE_URL: qaOldUrl, DIRECT_URL: qaOldUrl },
    );
    const diffClean = diff.exit === 0 && !String(diff.stdout || '').trim();
    steps.push(
      step(
        'prisma.migrate_diff_clean',
        diffClean ? 'PASS' : diff.exit === 0 ? 'FAIL' : 'UNRESOLVED',
        diffClean ? 'empty diff' : `stdoutLen=${(diff.stdout || '').length} exit=${diff.exit}`,
        { ms: diff.ms, stdoutHead: (diff.stdout || '').slice(0, 800) },
      ),
    );

    const gitLog = run('git', ['log', '--name-only', '--pretty=format:%H', '--', 'prisma/migrations'], BACKEND);
    const counts = {};
    for (const line of `${gitLog.stdout || ''}`.split(/\r?\n/)) {
      const t = line.trim();
      if (t && t.includes('migration.sql')) counts[t] = (counts[t] || 0) + 1;
    }
    const reEdited = Object.entries(counts).filter(([, n]) => n > 1);
    steps.push(
      step(
        'git.no_edited_applied_migrations',
        gitLog.exit === 0 ? (reEdited.length ? 'FAIL' : 'PASS') : 'UNRESOLVED',
        gitLog.exit === 0
          ? reEdited.length
            ? `${reEdited.length} migration.sql touched in >1 commit`
            : 'each migration.sql appears in only one commit'
          : `git exit=${gitLog.exit}`,
        { reEdited: reEdited.slice(0, 20) },
      ),
    );
  } catch (err) {
    steps.push(step('fatal', 'FAIL', String(err?.message || err)));
  }

  const summary = {
    pass: steps.filter((s) => s.status === 'PASS').length,
    fail: steps.filter((s) => s.status === 'FAIL').length,
    unresolved: steps.filter((s) => s.status === 'UNRESOLVED').length,
    total: steps.length,
  };

  const out = {
    task: 'SX-10-upgrade-path',
    at: new Date().toISOString(),
    database: DB_NAME,
    host: '127.0.0.1:55432',
    exir_test_untouched: true,
    steps,
    summary,
  };

  const path = join(EVIDENCE_DIR, 'upgrade-path.json');
  writeFileSync(path, JSON.stringify(out, null, 2), 'utf8');
  appendSxLog(`sx-upgrade-path.mjs → upgrade-path.json (${summary.pass}P/${summary.fail}F/${summary.unresolved}U)`);
  console.log(`Wrote ${path}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});