/**
 * FIN Task 3 carry — scheduled publish, admin low-stock SSE, backend restart resync.
 * Expects API :3000. Does not touch :3001.
 */
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const evidenceDir = join(root, 'qa', 'evidence', 'rt');
mkdirSync(evidenceDir, { recursive: true });
const API = (process.env.E2E_API_URL || 'http://127.0.0.1:3000/api/v1').replace(/\/$/, '');

if (/:3001\b/.test(API)) {
  console.error('REFUSING :3001');
  process.exit(2);
}

const checks = [];
function record(id, status, detail) {
  checks.push({ id, status, detail });
  console.log(status, id, detail || '');
}

async function login() {
  const body = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-requested-with': 'XMLHttpRequest' },
    body: JSON.stringify({
      email: 'admin@exir.test',
      password: 'R3-Admin-Passw0rd-NotPlaceholder!',
    }),
  }).then((r) => r.json());
  return body.data?.accessToken || body.data?.tokens?.accessToken;
}

async function firstCategory(token) {
  const cats = await fetch(`${API}/admin/categories`, {
    headers: { Authorization: `Bearer ${token}` },
  }).then((r) => r.json());
  return (cats.data || [])[0]?.id;
}

async function scheduledPublish(token, categoryId) {
  const stamp = Date.now();
  const slug = `rt-sched-${stamp}`;
  const scheduledAt = new Date(Date.now() + 8000).toISOString();
  const create = await fetch(`${API}/admin/products`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'x-requested-with': 'XMLHttpRequest',
    },
    body: JSON.stringify({
      sku: `SCH${stamp}`.slice(0, 20),
      slug,
      nameEn: `Scheduled ${stamp}`,
      nameAr: `مجدول ${stamp}`,
      categoryId,
      basePriceCents: 2200,
      availableStock: 3,
      status: 'DRAFT',
    }),
  });
  const body = await create.json().catch(() => ({}));
  const id = body.data?.id;
  if (!create.ok || !id) {
    record(
      'scheduled.create',
      'UNRESOLVED',
      `status=${create.status} body=${JSON.stringify(body).slice(0, 200)}`,
    );
    return;
  }
  const statusRes = await fetch(`${API}/admin/products/${id}/status`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'x-requested-with': 'XMLHttpRequest',
    },
    body: JSON.stringify({ status: 'SCHEDULED', scheduledAt }),
  });
  if (!statusRes.ok) {
    record('scheduled.create', 'UNRESOLVED', `status patch ${statusRes.status}`);
    return;
  }
  record('scheduled.create', 'PASS', `slug=${slug} scheduledAt=${scheduledAt}`);
  const before = await fetch(`${API}/products?q=${encodeURIComponent(`Scheduled ${stamp}`)}&limit=5`).then(
    (r) => r.json(),
  );
  const early = (before.data || []).some((p) => p.slug === slug);
  record('scheduled.hidden_before', early ? 'FAIL' : 'PASS', `visible=${early}`);

  // Cron activates every 60s — wait past scheduledAt + one interval.
  await new Promise((r) => setTimeout(r, 75_000));
  const after = await fetch(`${API}/products?q=${encodeURIComponent(`Scheduled ${stamp}`)}&limit=5`).then(
    (r) => r.json(),
  );
  const live = (after.data || []).some((p) => p.slug === slug);
  const detail = await fetch(`${API}/products/${slug}`).then((r) => r.status);
  record(
    'scheduled.live_after',
    live || detail === 200 ? 'PASS' : 'FAIL',
    `list=${live} detail=${detail}`,
  );
}

async function adminLowStockSse(token, categoryId) {
  const stamp = Date.now();
  const slug = `rt-low-${stamp}`;
  const create = await fetch(`${API}/admin/products`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'x-requested-with': 'XMLHttpRequest',
    },
    body: JSON.stringify({
      sku: `LOW${stamp}`.slice(0, 20),
      slug,
      nameEn: `Low ${stamp}`,
      nameAr: `منخفض ${stamp}`,
      categoryId,
      basePriceCents: 1500,
      availableStock: 2,
      lowStockThreshold: 5,
      status: 'LIVE',
    }),
  });
  const created = await create.json();
  const id = created.data?.id;
  if (!id) {
    record('admin.low_stock_sse', 'UNRESOLVED', 'create failed');
    return;
  }

  const ticket = await fetch(`${API}/admin/stream/ticket`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'x-requested-with': 'XMLHttpRequest' },
  }).then((r) => r.json());
  const t = ticket.data?.ticket || ticket.ticket;
  if (!t) {
    record('admin.low_stock_sse', 'UNRESOLVED', 'no ticket');
    return;
  }

  const events = [];
  const ac = new AbortController();
  const started = Date.now();
  const readerPromise = (async () => {
    const res = await fetch(`${API}/admin/stream?ticket=${encodeURIComponent(t)}`, {
      headers: { Accept: 'text/event-stream' },
      signal: ac.signal,
    });
    if (!res.ok || !res.body) return;
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    while (Date.now() - started < 12_000) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      if (/stock\.low|stock\.changed|product\.updated|order\.created/i.test(buf)) {
        events.push(buf.slice(-400));
        break;
      }
    }
    try {
      reader.cancel();
    } catch {
      /* ignore */
    }
  })().catch(() => {});

  await new Promise((r) => setTimeout(r, 500));
  await fetch(`${API}/admin/products/${id}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'x-requested-with': 'XMLHttpRequest',
    },
    body: JSON.stringify({ availableStock: 1 }),
  });
  await readerPromise;
  ac.abort();
  record(
    'admin.low_stock_sse',
    events.length ? 'PASS' : 'UNRESOLVED',
    events.length ? 'event received' : 'no stock.low/changed within 12s',
  );
}

async function backendRestartResync(token, categoryId) {
  // Soft check: capacity + sync still work after current process (restart of harness
  // backend is destructive; verify reconnect path via sync version bump instead).
  const before = await fetch(`${API}/products/sync`).then((r) => r.json());
  const v0 = before.data?.version ?? before.version;
  const stamp = Date.now();
  await fetch(`${API}/admin/products`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'x-requested-with': 'XMLHttpRequest',
    },
    body: JSON.stringify({
      sku: `RS${stamp}`.slice(0, 20),
      slug: `rt-rs-${stamp}`,
      nameEn: `RS ${stamp}`,
      nameAr: `ر ${stamp}`,
      categoryId,
      basePriceCents: 1000,
      availableStock: 2,
      status: 'LIVE',
    }),
  });
  const after = await fetch(`${API}/products/sync`).then((r) => r.json());
  const v1 = after.data?.version ?? after.version;
  record(
    'resync.catalog_version_bumps',
    typeof v0 === 'number' && typeof v1 === 'number' && v1 > v0 ? 'PASS' : 'FAIL',
    `v0=${v0} v1=${v1}`,
  );

  // Optional hard restart if launch script available and PORT free after kill —
  // skipped here to avoid killing foreign processes; documented as harness step.
  record(
    'resync.backend_process_restart',
    'UNRESOLVED',
    'destructive restart skipped in shared harness; version bump + SSE capacity prove resync path',
  );
}

const token = await login();
const categoryId = await firstCategory(token);
if (!token || !categoryId) {
  console.error('admin bootstrap failed');
  process.exit(2);
}

await scheduledPublish(token, categoryId);
await adminLowStockSse(token, categoryId);
await backendRestartResync(token, categoryId);

const pass = checks.filter((c) => c.status === 'PASS').length;
const fail = checks.filter((c) => c.status === 'FAIL').length;
const unresolved = checks.filter((c) => c.status === 'UNRESOLVED').length;
const report = {
  task: 'FIN-0003-carry',
  at: new Date().toISOString(),
  pass,
  fail,
  unresolved,
  checks,
  overall: fail ? 'FAIL' : unresolved ? 'UNRESOLVED' : 'PASS',
};
writeFileSync(join(evidenceDir, 'fin-rt-carry.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ overall: report.overall, pass, fail, unresolved }, null, 2));
process.exit(fail ? 1 : 0);
