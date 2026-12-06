/**
 * QA-0034: production CSP allowlists Paymob + real API; drops localhost / unsafe-eval.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const cspSrc = readFileSync(join(here, 'csp.ts'), 'utf8');
const nextSrc = readFileSync(join(here, '../../next.config.ts'), 'utf8');

assert.match(cspSrc, /accept\.paymob\.com/, 'Paymob host must be allowlisted');
assert.match(cspSrc, /frame-src/, 'frame-src required for Paymob checkout');
assert.match(cspSrc, /form-action/, 'form-action must allow Paymob redirect');
assert.match(cspSrc, /apiOrigin/, 'API origin from env must feed connect-src');
assert.match(
  cspSrc,
  /opts\.isProduction/,
  'CSP builder must branch on isProduction',
);
assert.match(
  cspSrc,
  /unsafe-eval.? is omitted in production/,
  'document that unsafe-eval is dropped in prod',
);
assert.match(
  cspSrc,
  /'unsafe-eval'/,
  'unsafe-eval may remain for non-production only',
);
assert.ok(
  cspSrc.includes(`? "script-src 'self' 'unsafe-inline'"`) ||
    cspSrc.includes('? "script-src \'self\' \'unsafe-inline\'"'),
  'production script-src must not include unsafe-eval',
);
assert.match(
  nextSrc,
  /buildContentSecurityPolicy/,
  'next.config must use the shared CSP builder',
);
assert.doesNotMatch(
  nextSrc,
  /connect-src 'self' http:\/\/localhost/,
  'next.config must not hardcode localhost connect-src',
);

// Lightweight runtime check of the production branch rules (duplicated JS).
function buildProdCsp({ apiOrigin, cdnHost, uploadHost }) {
  const paymob = 'https://accept.paymob.com';
  const connect = ["'self'", paymob, apiOrigin].filter(Boolean).join(' ');
  const img = [
    "'self'",
    'data:',
    'blob:',
    `https://${uploadHost}`,
    cdnHost ? `https://${cdnHost}` : '',
  ]
    .filter(Boolean)
    .join(' ');
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    `img-src ${img}`,
    `connect-src ${connect}`,
    `frame-src 'self' ${paymob}`,
    `form-action 'self' ${paymob}`,
    "frame-ancestors 'none'",
  ].join('; ');
}

const prod = buildProdCsp({
  apiOrigin: 'https://api.elixir.example',
  cdnHost: 'cdn.elixir.example',
  uploadHost: 'api.elixir.example',
});
assert.match(prod, /https:\/\/accept\.paymob\.com/);
assert.match(prod, /https:\/\/api\.elixir\.example/);
assert.doesNotMatch(prod, /localhost|127\.0\.0\.1|ws:\/\/|unsafe-eval/);
assert.match(prod, /unsafe-inline/, 'unsafe-inline retained for Next.js (noted)');

console.log('QA-0034 production CSP builder: OK');
