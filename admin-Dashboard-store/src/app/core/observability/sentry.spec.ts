import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('@sentry/angular', () => ({
  init: vi.fn(),
  createErrorHandler: vi.fn(() => ({ handleError: vi.fn() })),
}));

describe('prepareAdminSentry (QA-0015)', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  it('returns no providers when the DSN is empty', async () => {
    const Sentry = await import('@sentry/angular');
    const { prepareAdminSentry } = await import('./sentry');
    const providers = await prepareAdminSentry({ production: false, sentryDsn: '  ' });
    expect(providers).toEqual([]);
    expect(Sentry.init).not.toHaveBeenCalled();
  });

  it('inits with a release tag and sendDefaultPii false when the DSN is set', async () => {
    const Sentry = await import('@sentry/angular');
    const { prepareAdminSentry } = await import('./sentry');
    const providers = await prepareAdminSentry({
      production: true,
      sentryDsn: 'https://key@o0.ingest.sentry.io/1',
      sentryRelease: 'admin@1.2.3',
    });
    expect(Sentry.init).toHaveBeenCalledWith(
      expect.objectContaining({
        dsn: 'https://key@o0.ingest.sentry.io/1',
        release: 'admin@1.2.3',
        sendDefaultPii: false,
      }),
    );
    expect(providers.length).toBe(1);
  });
});
