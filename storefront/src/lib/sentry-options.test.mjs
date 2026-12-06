/**
 * QA-0015: storefront Sentry stays off without a DSN, tags a release, and strips PII.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildSentryInitOptions,
  scrubSentryEvent,
  sentryIngestOrigin,
} from './sentry-options.mjs';

const here = dirname(fileURLToPath(import.meta.url));

assert.equal(buildSentryInitOptions({}), null, 'unset DSN is a no-op');
assert.equal(
  buildSentryInitOptions({ SENTRY_DSN: '   ', NEXT_PUBLIC_SENTRY_DSN: '' }),
  null,
  'blank DSN is a no-op',
);

const options = buildSentryInitOptions({
  NEXT_PUBLIC_SENTRY_DSN: 'https://public@o0.ingest.sentry.io/1',
  NEXT_PUBLIC_SENTRY_RELEASE: 'storefront@qa-0015',
  NODE_ENV: 'production',
  SENTRY_TRACES_SAMPLE_RATE: '0',
});
assert.ok(options, 'DSN enables init');
assert.equal(options.dsn, 'https://public@o0.ingest.sentry.io/1');
assert.equal(options.release, 'storefront@qa-0015');
assert.equal(options.sendDefaultPii, false);
assert.equal(options.tracesSampleRate, 0);
assert.equal(options.environment, 'production');

const scrubbed = options.beforeSend({
  message: 'failed for user@example.com phone 01012345678',
  user: { id: 'u1', email: 'user@example.com', ip_address: '203.0.113.9', username: 'Sara' },
  request: {
    url: 'https://shop.example/checkout?email=user@example.com&sku=QA',
    cookies: { sf_at: 'secret' },
    data: { phone: '01012345678' },
    headers: {
      Authorization: 'Bearer secret',
      Cookie: 'sf_at=secret',
      Accept: 'application/json',
    },
  },
  extra: { email: 'user@example.com', sku: 'QA' },
  exception: { values: [{ type: 'Error', value: 'mail user@example.com' }] },
});

assert.equal(scrubbed.user, undefined, 'user identity is dropped');
assert.equal(scrubbed.request.cookies, undefined);
assert.equal(scrubbed.request.data, undefined);
assert.equal(scrubbed.request.headers.Authorization, undefined);
assert.equal(scrubbed.request.headers.Cookie, undefined);
assert.equal(scrubbed.request.headers.Accept, 'application/json');
assert.doesNotMatch(scrubbed.request.url, /user@example\.com/);
assert.match(scrubbed.request.url, /sku=QA/);
assert.equal(scrubbed.extra.email, '[Filtered]');
assert.equal(scrubbed.extra.sku, 'QA');
assert.doesNotMatch(scrubbed.message, /user@example\.com|01012345678/);
assert.doesNotMatch(scrubbed.exception.values[0].value, /user@example\.com/);

assert.equal(sentryIngestOrigin(''), undefined);
assert.equal(
  sentryIngestOrigin('https://public@o0.ingest.sentry.io/1'),
  'https://o0.ingest.sentry.io',
);

const direct = scrubSentryEvent({ user: { email: 'a@b.co' } });
assert.equal(direct.user, undefined);

const root = join(here, '../..');
const instrumentation = readFileSync(join(root, 'src/instrumentation.ts'), 'utf8');
const clientInstr = readFileSync(join(root, 'src/instrumentation-client.ts'), 'utf8');
const csp = readFileSync(join(here, 'csp.ts'), 'utf8');
assert.match(instrumentation, /initServerSentry/, 'server/BFF must init Sentry');
assert.match(clientInstr, /initClientSentry/, 'client instrumentation must bootstrap Sentry');
assert.match(csp, /sentry\.io|sentryOrigin/, 'CSP must allow Sentry ingest when configured');

console.log('QA-0015 storefront Sentry options: OK');
