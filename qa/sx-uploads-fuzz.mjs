/**
 * Upload corpus + public endpoint fuzz → qa/evidence/sx/uploads-fuzz.json
 */
import { randomUUID } from 'node:crypto';
import {
  authHeaders,
  hasStackLeak,
  leaksSecrets,
  login,
  makeRecorder,
  req,
  reqUrl,
  tokensFrom,
} from './sx-lib.mjs';

function blob(parts, type) {
  return new Blob(parts, { type });
}

async function upload(token, kind, buffer, filename, contentType) {
  const fd = new FormData();
  fd.append('file', new Blob([buffer], { type: contentType || 'application/octet-stream' }), filename);
  const url = `http://127.0.0.1:3000/api/v1/admin/uploads/${kind}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'x-requested-with': 'XMLHttpRequest' },
    body: fd,
  });
  const text = await res.text();
  let body = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    /* raw */
  }
  return { status: res.status, text, body };
}

function uploadExpect(res, label) {
  const bad = res.status === 500 || hasStackLeak(res.text) || leaksSecrets(res.text);
  const ok = res.status >= 400 && res.status < 500 && !bad;
  return { id: label, pass: ok, status: res.status, bad };
}

const SQLI = "' OR 1=1 --";
const XSS = '<script>alert(1)</script>';
const FUZZ_STRINGS = [SQLI, XSS, 'A'.repeat(20_000), '＜script＞', '-1', 'NaN', '1.5'];

async function fuzzJson(path, method, token, payload) {
  return req(path, {
    method,
    headers: authHeaders(token),
    body: JSON.stringify(payload),
    noRetry: true,
  });
}

async function main() {
  const { record, writeEvidence } = makeRecorder('sx-uploads-fuzz');
  const admin = tokensFrom((await login('admin@exir.test', 'R3-Admin-Passw0rd-NotPlaceholder!')).body).access;
  const uploadCases = [];

  const wrongMagic = uploadExpect(
    await upload(admin, 'image', Buffer.from('not-a-jpeg'), 'fake.jpg', 'image/jpeg'),
    'upload.wrong_magic',
  );
  uploadCases.push(wrongMagic);
  record('upload.wrong_magic', wrongMagic.pass ? 'PASS' : 'FAIL', `status=${wrongMagic.status}`);

  const svg = uploadExpect(
    await upload(
      admin,
      'image',
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
      'x.svg',
      'image/svg+xml',
    ),
    'upload.svg_script',
  );
  uploadCases.push(svg);
  record('upload.svg_script', svg.pass ? 'PASS' : 'FAIL', `status=${svg.status}`);

  const poly = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    Buffer.from('<html><script>alert(1)</script>'),
  ]);
  const polyglot = uploadExpect(await upload(admin, 'image', poly, 'poly.jpg', 'image/jpeg'), 'upload.polyglot');
  uploadCases.push(polyglot);
  record('upload.polyglot', polyglot.pass ? 'PASS' : 'FAIL', `status=${polyglot.status}`);

  const huge = uploadExpect(
    await upload(admin, 'image', Buffer.alloc(6 * 1024 * 1024, 0x41), 'big.jpg', 'image/jpeg'),
    'upload.huge',
  );
  uploadCases.push(huge);
  record('upload.huge', huge.pass ? 'PASS' : 'FAIL', `status=${huge.status}`);

  const dbl = uploadExpect(
    await upload(admin, 'file', Buffer.from('%PDF-1.4'), 'evil.pdf.exe', 'application/pdf'),
    'upload.double_ext',
  );
  uploadCases.push(dbl);
  record('upload.double_ext', dbl.pass ? 'PASS' : 'FAIL', `status=${dbl.status}`);

  const trav = uploadExpect(
    await upload(admin, 'file', Buffer.from('hello'), '../../etc/passwd', 'text/plain'),
    'upload.traversal',
  );
  uploadCases.push(trav);
  record('upload.traversal', trav.pass ? 'PASS' : 'FAIL', `status=${trav.status}`);

  const zero = uploadExpect(await upload(admin, 'image', Buffer.alloc(0), 'empty.jpg', 'image/jpeg'), 'upload.zero');
  uploadCases.push(zero);
  record('upload.zero', zero.pass ? 'PASS' : 'FAIL', `status=${zero.status}`);

  const fuzzTargets = [
    { path: '/products?search=', method: 'GET', q: true },
    { path: '/auth/register', method: 'POST', body: true },
    { path: '/auth/login', method: 'POST', body: true },
    { path: '/checkout/preview', method: 'POST', body: true },
  ];

  for (const ft of fuzzTargets) {
    for (const s of FUZZ_STRINGS) {
      let r;
      if (ft.q) {
        r = await req(`${ft.path}${encodeURIComponent(s)}`, { method: 'GET', noRetry: true });
      } else if (ft.path === '/auth/register') {
        r = await fuzzJson(ft.path, 'POST', '', {
          email: `fuzz-${randomUUID().slice(0, 6)}@exir.test`,
          password: s,
          name: s,
        });
      } else if (ft.path === '/auth/login') {
        r = await fuzzJson(ft.path, 'POST', '', { email: s, password: s });
      } else {
        r = await fuzzJson(ft.path, 'POST', '', {
          paymentMethod: 'COD',
          shippingAddress: { governorateCode: 'cairo', city: s, street: s },
          customer: { name: s, email: 'fuzz@exir.test', phone: '010' },
        });
      }
      const text = typeof r.body === 'string' ? r.body : JSON.stringify(r.body || {});
      const bad = r.status === 500 || hasStackLeak(text) || leaksSecrets(text);
      const id = `fuzz.${ft.path.replace(/\W+/g, '_')}.${s.slice(0, 12)}`;
      record(id, bad ? 'FAIL' : 'PASS', `status=${r.status}`, { sample: s.slice(0, 40) });
    }
  }

  const malformed = await reqUrl('http://127.0.0.1:3000/api/v1/auth/login', {
    method: 'POST',
    body: '{"email":',
    headers: { 'content-type': 'application/json', 'x-requested-with': 'XMLHttpRequest' },
    json: false,
    noRetry: true,
  });
  record(
    'fuzz.malformed_json',
    malformed.status !== 500 && !hasStackLeak(malformed.text) ? 'PASS' : 'FAIL',
    `status=${malformed.status}`,
  );

  const typeConfusion = await req('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: ['a@exir.test'], password: { x: 1 } }),
    noRetry: true,
  });
  record(
    'fuzz.type_confusion_login',
    typeConfusion.status !== 500 && !leaksSecrets(JSON.stringify(typeConfusion.body)) ? 'PASS' : 'FAIL',
    `status=${typeConfusion.status}`,
  );

  writeEvidence('uploads-fuzz.json', { uploadCases });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});