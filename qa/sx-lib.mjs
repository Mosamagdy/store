/**
 * Shared helpers for SX security matrix QA (loopback only).
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

export const __sxDir = dirname(fileURLToPath(import.meta.url));
export const EVIDENCE_DIR = join(__sxDir, 'evidence', 'sx');
export const SX_LOG = join(__sxDir, 'SX_LOG.md');
export const INFRA_FILE = join(__sxDir, '.infra.json');

export const API =
  process.env.E2E_API_URL?.replace(/\/$/, '') || 'http://127.0.0.1:3000/api/v1';
export const API_ROOT = API.replace(/\/api\/v1\/?$/, '');
export const STOREFRONT = process.env.E2E_STOREFRONT_URL || 'http://127.0.0.1:3011';
export const ADMIN_UI = process.env.E2E_ADMIN_URL || 'http://127.0.0.1:4201';
export const PAYMOB_STUB = process.env.PAYMOB_STUB_URL || 'http://127.0.0.1:3999';

export const SEED = {
  admin: { email: 'admin@exir.test', password: 'R3-Admin-Passw0rd-NotPlaceholder!' },
  staff: { email: 'staff@exir.test', password: 'R3-Staff-Passw0rd-NotPlaceholder!' },
  customer: { email: 'customer@exir.test', password: 'R3-Customer-Passw0rd!' },
  customer2: { email: 'customer2@exir.test', password: 'R3-Customer2-Passw0rd!' },
  blocked: { email: 'blocked@exir.test', password: 'R3-Blocked-Passw0rd!' },
};

const FORBIDDEN = [':3001/', ':3001"'];

export function assertLoopback(url, label = 'URL') {
  if (FORBIDDEN.some((f) => String(url).includes(f))) {
    throw new Error(`REFUSING ${label}: port 3001 is forbidden`);
  }
  const u = new URL(url);
  if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') {
    throw new Error(`REFUSING ${label}: non-loopback host ${u.hostname}`);
  }
}

for (const u of [API, STOREFRONT, ADMIN_UI, PAYMOB_STUB]) assertLoopback(u);

mkdirSync(EVIDENCE_DIR, { recursive: true });

export function unwrap(body) {
  if (body && typeof body === 'object' && 'data' in body) return body.data;
  return body;
}

export function tokensFrom(body) {
  const u = unwrap(body);
  return {
    access: u?.tokens?.accessToken || u?.accessToken || '',
    refresh: u?.tokens?.refreshToken || u?.refreshToken || '',
  };
}

export async function sleep(ms) {
  await new Promise((r) => setTimeout(r, ms));
}

export function loadInfra() {
  try {
    return JSON.parse(readFileSync(INFRA_FILE, 'utf8'));
  } catch {
    return {};
  }
}

export function appendSxLog(line) {
  const ts = new Date().toISOString();
  appendFileSync(SX_LOG, `\n${ts} ${line}`, 'utf8');
}

export function authHeaders(token, extra = {}) {
  const h = { ...extra };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

export function hasStackLeak(text) {
  if (typeof text !== 'string') return false;
  return (
    /\n\s+at\s+\S+\s+\(/.test(text) ||
    /Error:\s*.+\n\s+at /.test(text) ||
    /nestjs.*stack/i.test(text)
  );
}

export function leaksSecrets(text) {
  if (typeof text !== 'string') return false;
  return /passwordHash|JWT_REFRESH_SECRET|JWT_ACCESS_SECRET|refreshSecret/i.test(text);
}

/**
 * HTTP against API base (/api/v1).
 */
export async function req(path, opts = {}) {
  assertLoopback(API);
  const url = path.startsWith('http') ? path : `${API}${path.startsWith('/') ? path : `/${path}`}`;
  return reqUrl(url, opts);
}

export async function reqUrl(url, opts = {}) {
  assertLoopback(url);
  const headers = {
    ...(opts.json !== false ? { 'content-type': 'application/json' } : {}),
    'x-requested-with': 'XMLHttpRequest',
    ...(opts.headers || {}),
  };
  if (opts.json === false) delete headers['content-type'];

  let last;
  const retries = opts.noRetry ? 1 : 8;
  for (let attempt = 0; attempt < retries; attempt++) {
    const ac = new AbortController();
    const timeoutMs = opts.timeoutMs ?? 12_000;
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        ...opts,
        headers,
        body: opts.body,
        credentials: opts.credentials,
        signal: ac.signal,
      });
      const text = await res.text();
      let body;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        body = text;
      }
      const setCookies =
        typeof res.headers.getSetCookie === 'function'
          ? res.headers.getSetCookie()
          : [res.headers.get('set-cookie')].filter(Boolean);
      last = {
        status: res.status,
        body,
        raw: body,
        text,
        headers: Object.fromEntries(res.headers.entries()),
        setCookies,
      };
      if (opts.noRetry || (res.status !== 429 && res.status !== 503)) return last;
      await sleep(1200 * (attempt + 1));
    } catch (err) {
      last = {
        status: 0,
        body: null,
        raw: null,
        text: String(err?.message || err),
        headers: {},
        setCookies: [],
      };
      if (opts.noRetry) return last;
      await sleep(500 * (attempt + 1));
    } finally {
      clearTimeout(timer);
    }
  }
  return last;
}

export async function login(email, password, opts = {}) {
  return req('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
    ...opts,
  });
}

export async function loginCookie(email, password) {
  return req('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
    credentials: 'include',
    json: true,
  });
}

export function makeRecorder(scriptName) {
  const started = Date.now();
  const checks = [];
  function record(id, status, detail, extra = {}) {
    checks.push({ id, status, detail, ...extra });
    console.log(`${status.padEnd(11)} ${id}: ${detail}`);
  }
  function writeEvidence(fileName, meta = {}) {
    const out = {
      script: scriptName,
      at: new Date().toISOString(),
      durationMs: Date.now() - started,
      api: API,
      summary: summarize(checks),
      checks,
      ...meta,
    };
    const path = join(EVIDENCE_DIR, fileName);
    writeFileSync(path, JSON.stringify(out, null, 2), 'utf8');
    appendSxLog(`${scriptName} → ${fileName} (${out.summary.pass}P/${out.summary.fail}F/${out.summary.unresolved}U)`);
    return out;
  }
  return { record, writeEvidence, checks };
}

export function summarize(checks) {
  const s = { pass: 0, fail: 0, unresolved: 0, total: checks.length };
  for (const c of checks) {
    const st = String(c.status || c.pass).toUpperCase();
    if (st === 'PASS' || c.pass === true) s.pass += 1;
    else if (st === 'UNRESOLVED') s.unresolved += 1;
    else s.fail += 1;
  }
  return s;
}

export function uniqueEmail(prefix = 'sx') {
  return `${prefix}-${randomUUID().slice(0, 10)}@exir.test`;
}

export async function probeMethods(paths, method, token) {
  const hits = [];
  for (const p of paths) {
    const r = await req(p, { method, headers: authHeaders(token), body: method === 'GET' ? undefined : '{}' });
    if (r.status !== 404) hits.push({ path: p, status: r.status });
  }
  return hits;
}