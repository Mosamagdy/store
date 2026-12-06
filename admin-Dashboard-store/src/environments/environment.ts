/**
 * Default import target. Production builds replace this file with
 * environment.production.generated.ts (see scripts/prepare-prod-env.mjs).
 * Local `ng serve` uses environment.development.ts via fileReplacements.
 *
 * This stub intentionally has no localhost API so a misconfigured production
 * build cannot silently ship a local URL (QA-0071).
 */
export const environment = {
  production: true,
  apiUrl: '',
  refreshCookieEnabled: true,
  /** Empty disables Sentry (QA-0015). Production builds fill this from SENTRY_DSN. */
  sentryDsn: '',
  sentryRelease: '',
  sentryTracesSampleRate: 0,
};
