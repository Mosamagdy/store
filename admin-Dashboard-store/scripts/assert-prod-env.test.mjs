/**
 * QA-0071: prepare-prod-env.mjs must reject missing / http / localhost URLs.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = join(dirname(fileURLToPath(import.meta.url)), 'prepare-prod-env.mjs');

function run(env) {
  return spawnSync(process.execPath, [script], {
    env: { ...process.env, ...env },
    encoding: 'utf8',
  });
}

const missing = run({ ADMIN_API_URL: '' });
assert.notEqual(missing.status, 0, 'empty ADMIN_API_URL must fail');

const http = run({ ADMIN_API_URL: 'http://api.example.com/api/v1' });
assert.notEqual(http.status, 0, 'http ADMIN_API_URL must fail');

const local = run({ ADMIN_API_URL: 'https://localhost:3001/api/v1' });
assert.notEqual(local.status, 0, 'localhost ADMIN_API_URL must fail');

const ok = run({
  ADMIN_API_URL: 'https://api.example.com/api/v1',
  SENTRY_DSN: 'https://public@o0.ingest.sentry.io/1',
  SENTRY_RELEASE: 'admin@qa-0015',
  SENTRY_TRACES_SAMPLE_RATE: '0',
});
assert.equal(ok.status, 0, `valid HTTPS must pass: ${ok.stderr}`);

const generatedPath = join(
  dirname(fileURLToPath(import.meta.url)),
  '../src/environments/environment.production.generated.ts',
);
const withSentry = readFileSync(generatedPath, 'utf8');
assert.match(withSentry, /sentryDsn: "https:\/\/public@o0.ingest.sentry.io\/1"/);
assert.match(withSentry, /sentryRelease: "admin@qa-0015"/);

const cleared = run({
  ADMIN_API_URL: 'https://api.example.com/api/v1',
  SENTRY_DSN: '',
  SENTRY_RELEASE: '',
});
assert.equal(cleared.status, 0, cleared.stderr);
const withoutSentry = readFileSync(generatedPath, 'utf8');
assert.match(withoutSentry, /sentryDsn: ""/);
assert.match(withoutSentry, /sentryRelease: ""/);

console.log('QA-0071 prepare-prod-env assertions: OK');
