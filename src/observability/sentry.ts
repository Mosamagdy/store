import { Logger } from '@nestjs/common';

/**
 * Optional Sentry bootstrap. No-ops unless SENTRY_DSN is set so local/dev
 * never depends on the SDK being installed. Call from main.ts before listen.
 */
export async function initSentry(release?: string): Promise<void> {
  const dsn = process.env.SENTRY_DSN?.trim();
  if (!dsn) return;
  try {
    // Dynamic import keeps @sentry/node optional at install time.
    const Sentry = await import('@sentry/node');
    Sentry.init({
      dsn,
      environment: process.env.NODE_ENV ?? 'development',
      release: release ?? process.env.SENTRY_RELEASE,
      tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? '0.05'),
    });
  } catch (err) {
    new Logger('Sentry').warn(`Sentry init skipped: ${String(err)}`);
  }
}
