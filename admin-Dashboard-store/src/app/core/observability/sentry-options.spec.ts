import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildAdminSentryOptions } from './sentry-options';

describe('admin Sentry (QA-0015)', () => {
  it('no-ops when the DSN is unset', () => {
    expect(buildAdminSentryOptions({ dsn: '  ' })).toBeNull();
    expect(buildAdminSentryOptions({})).toBeNull();
  });

  it('tags the release and strips PII', () => {
    const options = buildAdminSentryOptions({
      dsn: 'https://public@o0.ingest.sentry.io/1',
      release: 'admin@qa-0015',
      environment: 'production',
      tracesSampleRate: 0,
    });
    expect(options).not.toBeNull();
    expect(options?.dsn).toBe('https://public@o0.ingest.sentry.io/1');
    expect(options?.release).toBe('admin@qa-0015');
    expect(options?.sendDefaultPii).toBe(false);
    expect(options?.tracesSampleRate).toBe(0);
    expect(options?.environment).toBe('production');

    const scrubbed = options!.beforeSend({
      message: 'failed for user@example.com',
      user: { email: 'user@example.com', ip_address: '203.0.113.9' },
      request: {
        url: 'https://admin.example/orders?email=user@example.com',
        cookies: 'session=secret',
        headers: { Authorization: 'Bearer secret', Accept: 'application/json' },
      },
      extra: { email: 'user@example.com', orderId: 'ord-1' },
    });
    expect(scrubbed.user).toBeUndefined();
    expect(scrubbed.request?.cookies).toBeUndefined();
    expect(scrubbed.request?.headers?.Authorization).toBeUndefined();
    expect(scrubbed.request?.headers?.Accept).toBe('application/json');
    expect(scrubbed.request?.url).not.toContain('user@example.com');
    expect(scrubbed.extra?.email).toBe('[Filtered]');
    expect(scrubbed.extra?.orderId).toBe('ord-1');
    expect(scrubbed.message).not.toContain('user@example.com');
  });

  it('is wired from main and the production env script', () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
    const main = readFileSync(join(root, 'src/main.ts'), 'utf8');
    const script = readFileSync(join(root, 'scripts/prepare-prod-env.mjs'), 'utf8');
    const sentry = readFileSync(join(root, 'src/app/core/observability/sentry.ts'), 'utf8');
    expect(main).toContain('prepareAdminSentry');
    expect(script).toContain('SENTRY_DSN');
    expect(script).toContain('sentryRelease');
    expect(sentry).toContain('showDialog: false');
    expect(sentry).toContain('if (!options) return');
  });
});
