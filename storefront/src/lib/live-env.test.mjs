/**
 * QA-0016: Playwright live 409/410 must skip with an explicit reason.
 */
import assert from 'node:assert/strict';
import { liveStackSkipReason } from './live-env.mjs';

const okUrl = 'postgresql://exir:exir@localhost:55432/exir_test';

assert.match(
  liveStackSkipReason({}),
  /TEST_DATABASE_URL is unset or does not contain "test"/,
);
assert.match(liveStackSkipReason({}), /REDIS_URL is missing/);

assert.match(
  liveStackSkipReason({
    TEST_DATABASE_URL: 'postgresql://exir:exir@localhost:5432/postgres',
    REDIS_URL: 'redis://localhost:56379',
  }),
  /does not contain "test"/,
);
assert.doesNotMatch(
  liveStackSkipReason({
    TEST_DATABASE_URL: 'postgresql://exir:exir@localhost:5432/postgres',
    REDIS_URL: 'redis://localhost:56379',
  }),
  /REDIS_URL is missing/,
);

assert.match(
  liveStackSkipReason({ TEST_DATABASE_URL: okUrl, REDIS_URL: '   ' }),
  /REDIS_URL is missing/,
);
assert.doesNotMatch(
  liveStackSkipReason({ TEST_DATABASE_URL: okUrl, REDIS_URL: '   ' }),
  /does not contain "test"/,
);

assert.equal(
  liveStackSkipReason({ TEST_DATABASE_URL: okUrl, REDIS_URL: 'redis://localhost:56379' }),
  null,
);

assert.match(
  liveStackSkipReason({ TEST_DATABASE_URL: 'not a url', REDIS_URL: 'redis://localhost:56379' }),
  /not a valid connection string/,
);

console.log('QA-0016 live stack skip gate: OK');
