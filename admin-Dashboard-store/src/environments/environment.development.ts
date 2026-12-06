export const environment = {
  production: false,
  // Must match the host you open the admin on (127.0.0.1 vs localhost)
  // or refresh cookies will not stick across page reloads.
  apiUrl: 'http://127.0.0.1:3001/api/v1',
  refreshCookieEnabled: true,
  /** Local serve stays a no-op. Production builds inject SENTRY_DSN. */
  sentryDsn: '',
  sentryRelease: '',
  sentryTracesSampleRate: 0,
};
