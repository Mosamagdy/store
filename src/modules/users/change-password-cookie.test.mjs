/**
 * QA-0077: password change must clear the refresh cookie after revoking sessions.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const controller = readFileSync(join(here, 'users.controller.ts'), 'utf8');
const service = readFileSync(join(here, 'users.service.ts'), 'utf8');

assert.match(
  service,
  /revokeAllForUser\(user\.id\)/,
  'changePassword must revoke all refresh tokens',
);
assert.match(
  controller,
  /clearRefreshCookie/,
  'changePassword controller must clear the refresh cookie',
);
assert.match(
  controller,
  /@Res\(\{\s*passthrough:\s*true\s*\}\)/,
  'changePassword must use passthrough Response to set Set-Cookie',
);

console.log('QA-0077 password-change cookie clear: OK');
