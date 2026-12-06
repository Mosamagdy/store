/**
 * CSRF + CORS matrix — qa/evidence/sx/csrf-cors.json
 */
import {
  API,
  API_ROOT,
  ADMIN_UI,
  STOREFRONT,
  login,
  makeRecorder,
  req,
  reqUrl,
  tokensFrom,
} from './sx-lib.mjs';

async function main() {
  const { record, writeEvidence } = makeRecorder('sx-csrf-cors');

  const evilRefresh = await reqUrl(`${API_ROOT}/api/v1/auth/refresh`, {
    method: 'POST',
    body: JSON.stringify({}),
    headers: {
      Origin: 'http://evil.example',
      'content-type': 'application/json',
      Cookie: 'exir_refresh=fake',
    },
    noRetry: true,
  });
  record(
    'cors.api.cookie_refresh_evil',
    evilRefresh.status === 403 || evilRefresh.status === 401 ? 'PASS' : 'FAIL',
    `status=${evilRefresh.status}`,
  );

  const evilBffLogin = await reqUrl(`${STOREFRONT}/api/auth/login`, {
    method: 'POST',
    body: JSON.stringify({ email: 'x@exir.test', password: 'nope' }),
    headers: { Origin: 'http://evil.example', 'content-type': 'application/json' },
    noRetry: true,
  });
  record(
    'cors.bff.login_evil',
    evilBffLogin.status === 403 || evilBffLogin.status === 401 ? 'PASS' : 'FAIL',
    `status=${evilBffLogin.status}`,
  );

  const evilBffProxy = await reqUrl(`${STOREFRONT}/api/v1/products?limit=1`, {
    method: 'POST',
    body: JSON.stringify({ q: 'test' }),
    headers: { Origin: 'http://evil.example', 'content-type': 'application/json' },
    noRetry: true,
  });
  record(
    'cors.bff.proxy_evil_post',
    evilBffProxy.status === 403 || evilBffProxy.status === 405 ? 'PASS' : 'FAIL',
    `status=${evilBffProxy.status}`,
  );

  const goodBffLogin = await reqUrl(`${STOREFRONT}/api/auth/login`, {
    method: 'POST',
    body: JSON.stringify({ email: 'customer@exir.test', password: 'R3-Customer-Passw0rd!' }),
    headers: {
      Origin: STOREFRONT,
      Referer: `${STOREFRONT}/`,
      'x-requested-with': 'XMLHttpRequest',
      'content-type': 'application/json',
    },
    noRetry: true,
  });
  record(
    'csrf.bff.login_storefront_origin',
    goodBffLogin.status === 200 ? 'PASS' : 'FAIL',
    `status=${goodBffLogin.status}`,
  );

  const cookieLogin = await req('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'customer@exir.test', password: 'R3-Customer-Passw0rd!' }),
    credentials: 'include',
  });
  const cookieHdr = (cookieLogin.setCookies || []).join('; ');
  const adminRefresh = await reqUrl(`${API_ROOT}/api/v1/auth/refresh`, {
    method: 'POST',
    body: JSON.stringify({}),
    headers: {
      Cookie: cookieHdr,
      Origin: ADMIN_UI,
      'x-csrf': '1',
      'content-type': 'application/json',
    },
    noRetry: true,
  });
  record(
    'csrf.api.refresh_admin_origin',
    adminRefresh.status === 200 ? 'PASS' : 'FAIL',
    `status=${adminRefresh.status}`,
  );

  const preflight = await fetch(`${API_ROOT}/api/v1/health`, {
    method: 'OPTIONS',
    headers: {
      Origin: STOREFRONT,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type,x-csrf,x-requested-with',
    },
  });
  const acah = preflight.headers.get('access-control-allow-headers') || '';
  const allowsCsrf =
    /x-csrf/i.test(acah) && /x-requested-with/i.test(acah);
  record(
    'cors.preflight_acah',
    allowsCsrf ? 'PASS' : 'FAIL',
    `ACAH=${acah || '(empty)'}`,
    { status: preflight.status },
  );

  const sample = await req('/health');
  const sec = {};
  for (const k of [
    'x-content-type-options',
    'x-frame-options',
    'referrer-policy',
    'content-security-policy',
    'strict-transport-security',
    'x-dns-prefetch-control',
  ]) {
    if (sample.headers[k]) sec[k] = sample.headers[k];
  }
  const helmetOk = Boolean(sec['x-content-type-options'] || sec['content-security-policy']);
  record('headers.helmet_sample', helmetOk ? 'PASS' : 'FAIL', `keys=${Object.keys(sec).join(',')}`, { headers: sec });

  const tokens = tokensFrom(cookieLogin.body);
  record(
    'cors.same_origin_cookie_login',
    cookieLogin.status === 200 && tokens.access ? 'PASS' : 'FAIL',
    `apiLogin=${cookieLogin.status}`,
  );

  writeEvidence('csrf-cors.json', { securityHeaders: sec });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});