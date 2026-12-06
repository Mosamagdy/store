/**
 * QA-0038: CSRF helper and auth BFF routes require custom headers.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const csrf = readFileSync(join(here, 'csrf.ts'), 'utf8');
assert.match(csrf, /X-Requested-With|x-requested-with/, 'must require X-Requested-With');
assert.match(csrf, /origin|referer/i, 'must validate Origin/Referer');

for (const route of ['refresh', 'logout', 'login', 'register', 'claim-account']) {
  const src = readFileSync(
    join(here, `../../app/api/auth/${route}/route.ts`),
    'utf8',
  );
  assert.match(src, /assertCsrf/, `${route} must call assertCsrf`);
}

const api = readFileSync(join(here, '../api/index.ts'), 'utf8');
assert.match(api, /X-Requested-With['"]:\s*['"]XMLHttpRequest['"]/, 'bffAuth must send CSRF header');

console.log('QA-0038 CSRF on cookie auth BFF: OK');
