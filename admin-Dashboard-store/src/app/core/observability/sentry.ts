import { ErrorHandler, type Provider } from '@angular/core';
import type { BrowserOptions } from '@sentry/angular';
import { buildAdminSentryOptions } from './sentry-options';

export interface AdminSentryEnvironment {
  production: boolean;
  sentryDsn?: string;
  sentryRelease?: string;
  sentryTracesSampleRate?: number;
}

/**
 * QA-0015: init Sentry only when the build baked in a DSN.
 * Returns no providers when unset so Angular keeps its default ErrorHandler.
 */
export async function prepareAdminSentry(env: AdminSentryEnvironment): Promise<Provider[]> {
  const options = buildAdminSentryOptions({
    dsn: env.sentryDsn,
    release: env.sentryRelease?.trim() || 'admin-dashboard-store',
    environment: env.production ? 'production' : 'development',
    tracesSampleRate: env.sentryTracesSampleRate,
  });
  if (!options) return [];

  const Sentry = await import('@sentry/angular');
  Sentry.init(options as unknown as BrowserOptions);
  return [
    {
      provide: ErrorHandler,
      useValue: Sentry.createErrorHandler({ showDialog: false }),
    },
  ];
}
