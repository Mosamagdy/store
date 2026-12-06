/**
 * QA-0002 / QA-0025: claim-account must use the BFF cookie path, not the raw API.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const storefrontRoot = join(here, '../../..');
const apiIndex = readFileSync(join(here, 'index.ts'), 'utf8');
const routePath = join(
  storefrontRoot,
  'src/app/api/auth/claim-account/route.ts',
);

assert.ok(existsSync(routePath), 'BFF route /api/auth/claim-account must exist');

const route = readFileSync(routePath, 'utf8');
assert.match(route, /setAuthCookies/, 'claim-account BFF must set sf_* cookies');
assert.match(
  route,
  /NextResponse\.json\(\{\s*user:\s*auth\.user\s*\}\)/,
  'claim-account BFF must return { user } only',
);
assert.doesNotMatch(
  route,
  /tokens:\s*auth\.tokens/,
  'claim-account BFF must not echo tokens in JSON',
);

assert.match(
  apiIndex,
  /claimAccount[\s\S]*?bffAuth<[^>]*>\(\s*['"`]\/api\/auth\/claim-account['"`]/,
  'authService.claimAccount must call /api/auth/claim-account via bffAuth',
);
assert.doesNotMatch(
  apiIndex,
  /claimAccount[\s\S]*?apiFetch<[^>]*>\(\s*['"`]\/auth\/claim-account['"`]/,
  'authService.claimAccount must not hit /auth/claim-account via apiFetch',
);

console.log('QA-0002/0025 claim-account BFF: OK');
