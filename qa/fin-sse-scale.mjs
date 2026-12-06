/**
 * FIN-0004 — SSE connect/disconnect soak + concurrent fan-out.
 * Usage: node qa/fin-sse-scale.mjs
 * Expects backend on :3000 (api/v1).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const evidenceDir = join(__dirname, 'evidence', 'rt');
mkdirSync(evidenceDir, { recursive: true });

const API = process.env.E2E_API_URL || 'http://127.0.0.1:3000/api/v1';
if (/:3001\b/.test(API)) {
  console.error('REFUSING :3001');
  process.exit(2);
}

const CATALOG = `${API}/stream/catalog`;
const METRICS = `${API}/stream/metrics`;

async function fetchMetrics() {
  const r = await fetch(METRICS, { headers: { 'x-requested-with': 'XMLHttpRequest' } });
  if (!r.ok) return null;
  const body = await r.json();
  return body?.data ?? body;
}

function memSnap() {
  const m = process.memoryUsage();
  return { rss: m.rss, heapUsed: m.heapUsed, external: m.external };
}

async function openCatalogSse(ms = 80) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms + 2000);
  try {
    const res = await fetch(CATALOG, {
      headers: { Accept: 'text/event-stream', 'x-requested-with': 'XMLHttpRequest' },
      signal: ac.signal,
    });
    if (res.status !== 200) {
      return { status: res.status, ok: false };
    }
    const reader = res.body?.getReader();
    if (reader) {
      await Promise.race([
        reader.read(),
        new Promise((r) => setTimeout(r, ms)),
      ]);
      try {
        await reader.cancel();
      } catch {
        /* ignore */
      }
    }
    ac.abort();
    return { status: 200, ok: true };
  } catch {
    return { status: 0, ok: false };
  } finally {
    clearTimeout(t);
  }
}

async function cycleSoak(cycles = 500) {
  const started = memSnap();
  const metricsStart = await fetchMetrics();
  let openOk = 0;
  let openFail = 0;
  const t0 = Date.now();

  for (let i = 0; i < cycles; i++) {
    const r = await openCatalogSse(60);
    if (r.ok) openOk += 1;
    else openFail += 1;
    await new Promise((r) => setTimeout(r, 12));
    if (i > 0 && i % 100 === 0) await new Promise((r) => setImmediate(r));
  }

  await new Promise((r) => setTimeout(r, 500));
  const metricsEnd = await fetchMetrics();
  const ended = memSnap();

  return {
    cycles,
    durationMs: Date.now() - t0,
    openOk,
    openFail,
    clientMemory: { start: started, end: ended, rssDelta: ended.rss - started.rss },
    serverMetrics: { start: metricsStart, end: metricsEnd },
  };
}

async function concurrentFanout(target = 200) {
  const metricsBefore = await fetchMetrics();
  const handles = [];
  const t0 = Date.now();
  let status200 = 0;
  let status429 = 0;
  let other = 0;

  for (let i = 0; i < target; i++) {
    const ac = new AbortController();
    const syntheticIp = `10.42.${Math.floor(i / 256)}.${i % 256}`;
    const p = fetch(CATALOG, {
      headers: {
        Accept: 'text/event-stream',
        'x-requested-with': 'XMLHttpRequest',
        'x-forwarded-for': syntheticIp,
      },
      signal: ac.signal,
    })
      .then(async (res) => {
        if (res.status === 200) {
          status200 += 1;
          const reader = res.body?.getReader();
          if (reader) {
            await reader.read();
            try {
              await reader.cancel();
            } catch {
              /* ignore */
            }
          }
        } else if (res.status === 429) status429 += 1;
        else other += 1;
        ac.abort();
      })
      .catch(() => {
        other += 1;
      });
    handles.push({ p, ac });
    if (i > 0 && i % 50 === 0) await new Promise((r) => setImmediate(r));
  }

  await Promise.allSettled(handles.map((h) => h.p));
  for (const h of handles) h.ac.abort();

  await new Promise((r) => setTimeout(r, 800));
  const metricsAfter = await fetchMetrics();

  return {
    target,
    durationMs: Date.now() - t0,
    status200,
    status429,
    other,
    serverMetrics: { before: metricsBefore, after: metricsAfter },
  };
}

async function capProbe() {
  const ipSim = '10.255.0.1';
  const headers = {
    Accept: 'text/event-stream',
    'x-requested-with': 'XMLHttpRequest',
    'x-forwarded-for': ipSim,
  };
  const capRes = await fetch(`${API}/stream/catalog/capacity`, {
    headers: { 'x-forwarded-for': ipSim, Accept: 'application/json' },
  });
  const capJson = await capRes.json().catch(() => ({}));
  const capBody = capJson?.data ?? capJson;
  const maxPerIp = Number(capBody?.maxPerIp) || 40;

  const held = [];
  let saw429 = false;
  let openedBefore429 = 0;
  const attempts = maxPerIp + 3;

  for (let i = 0; i < attempts; i++) {
    const res = await fetch(CATALOG, { headers });
    if (res.status === 429 || res.status === 503) {
      saw429 = true;
      res.body?.cancel?.();
      break;
    }
    if (res.status === 200) {
      openedBefore429 += 1;
      held.push(res);
    }
  }

  for (const res of held) res.body?.cancel?.();
  return { openedBefore429, saw429, maxPerIp, expectedOpen: maxPerIp };
}

async function main() {
  const health = await fetch(`${API}/health`, {
    headers: { 'x-requested-with': 'XMLHttpRequest' },
  }).catch(() => null);
  if (!health?.ok) {
    console.error('Backend not reachable on', API);
    process.exit(2);
  }

  const soak = await cycleSoak(500);
  const fanout = await concurrentFanout(200);
  const caps = await capProbe();

  const listenersEnd = soak.serverMetrics.end?.eventListeners ?? null;
  const connsEnd = soak.serverMetrics.end?.connections ?? null;
  const rssDelta = soak.clientMemory.rssDelta;
  const serverRssDelta =
    (soak.serverMetrics.end?.memory?.rss ?? 0) - (soak.serverMetrics.start?.memory?.rss ?? 0);
  const soakPass =
    soak.openOk >= soak.cycles * 0.95 &&
    listenersEnd !== null &&
    listenersEnd <= 2 &&
    connsEnd?.catalog?.global === 0 &&
    connsEnd?.admin?.global === 0 &&
    serverRssDelta < 32 * 1024 * 1024;
  const fanoutPass = fanout.status429 === 0 && fanout.status200 >= 150;
  const capsPass =
    caps.saw429 &&
    caps.openedBefore429 === caps.expectedOpen &&
    caps.expectedOpen >= 1;

  const result = {
    task: 'FIN-0004',
    at: new Date().toISOString(),
    soak,
    fanout,
    caps,
    pass: soakPass && fanoutPass && capsPass,
    checks: { soakPass, fanoutPass, capsPass },
  };

  writeFileSync(join(evidenceDir, 'sse-scale.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ pass: result.pass, checks: result.checks }, null, 2));
  process.exit(result.pass ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});