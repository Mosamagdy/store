/**
 * Local Paymob Intention + webhook helper stub (no real money).
 * Listens on 3999. HMAC secret must match backend/.env.test PAYMOB_HMAC_SECRET.
 */
import http from 'node:http';
import { createHmac, randomUUID } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PAYMOB_STUB_PORT || 3999);
const HMAC_SECRET = process.env.PAYMOB_HMAC_SECRET || 'test_hmac_stub_secret_for_local_only';
const BACKEND = process.env.E2E_API_URL || 'http://127.0.0.1:3000/api/v1';

const HMAC_FIELDS = [
  'amount_cents',
  'created_at',
  'currency',
  'error_occured',
  'has_parent_transaction',
  'id',
  'integration_id',
  'is_3d_secure',
  'is_auth',
  'is_capture',
  'is_refunded',
  'is_standalone_payment',
  'is_voided',
  'order.id',
  'owner',
  'pending',
  'source_data.pan',
  'source_data.sub_type',
  'source_data.type',
  'success',
];

const intentions = new Map();
const evidenceDir = join(__dirname, 'evidence');
mkdirSync(evidenceDir, { recursive: true });

function readPath(obj, path) {
  let cur = obj;
  for (const k of path.split('.')) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = cur[k];
  }
  return cur;
}

function sign(obj, nullAs = 'empty') {
  let concat = '';
  for (const field of HMAC_FIELDS) {
    const v = readPath(obj, field);
    if (v === undefined || v === null) concat += nullAs === 'null' ? 'null' : '';
    else concat += String(v);
  }
  return createHmac('sha512', HMAC_SECRET).update(concat).digest('hex');
}

function buildTxn({
  paymentId,
  amountCents,
  success = true,
  pending = false,
  orderId = Math.floor(Math.random() * 1e9),
  txnId = Math.floor(Math.random() * 1e9),
}) {
  return {
    id: txnId,
    pending,
    amount_cents: amountCents,
    success,
    is_auth: false,
    is_capture: false,
    is_standalone_payment: true,
    is_voided: false,
    is_refunded: false,
    is_3d_secure: true,
    integration_id: 999999,
    profile_id: 1,
    has_parent_transaction: false,
    order: {
      id: orderId,
      merchant_order_id: paymentId,
    },
    created_at: new Date().toISOString(),
    currency: 'EGP',
    error_occured: false,
    owner: 1,
    source_data: {
      pan: '2346',
      sub_type: 'Visa',
      type: 'card',
    },
    data: {},
  };
}

async function postWebhook(obj, { omitHmac = false, badHmac = false, malformed = false } = {}) {
  const hmac = badHmac ? '0'.repeat(128) : sign(obj);
  const url = new URL(`${BACKEND}/payments/paymob/webhook`);
  if (!omitHmac) url.searchParams.set('hmac', hmac);
  const body = malformed ? '{not-json' : JSON.stringify({ type: 'TRANSACTION', obj });
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-requested-with': 'XMLHttpRequest' },
    body,
  });
  const text = await res.text();
  return { status: res.status, body: text, hmac: omitHmac ? null : hmac };
}

function send(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  if (req.method === 'GET' && url.pathname === '/health') {
    return send(res, 200, { ok: true, intentions: intentions.size });
  }

  if (req.method === 'POST' && url.pathname === '/v1/intention/') {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    let payload;
    try {
      payload = JSON.parse(raw);
    } catch {
      return send(res, 400, { detail: 'bad json' });
    }
    const id = `pi_test_${randomUUID().replace(/-/g, '')}`;
    const clientSecret = `cs_test_${randomUUID().replace(/-/g, '')}`;
    intentions.set(id, payload);
    return send(res, 201, {
      id,
      client_secret: clientSecret,
      payment_keys: [{ key: `pk_test_${randomUUID().slice(0, 8)}` }],
      intention_order_id: Math.floor(Math.random() * 1e9),
      status: 'intended',
    });
  }

  if (req.method === 'GET' && url.pathname.startsWith('/v1/intention/')) {
    const id = url.pathname.split('/').pop();
    const found = intentions.get(id);
    if (!found) return send(res, 404, { detail: 'not found' });
    return send(res, 200, { id, status: 'intended', extras: found.extras || {} });
  }

  // Helper endpoints for the QA harness
  if (req.method === 'POST' && url.pathname === '/qa/fire-webhook') {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const input = JSON.parse(raw || '{}');
    const obj = buildTxn(input);
    if (input.wrongAmount) obj.amount_cents = Number(input.wrongAmount);
    const result = await postWebhook(obj, {
      omitHmac: !!input.omitHmac,
      badHmac: !!input.badHmac,
      malformed: !!input.malformed,
    });
    writeFileSync(
      join(evidenceDir, `webhook-${Date.now()}.json`),
      JSON.stringify({ input, obj, result }, null, 2),
    );
    return send(res, 200, { obj, result });
  }

  send(res, 404, { detail: 'not found' });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Paymob stub on http://127.0.0.1:${PORT}`);
});
