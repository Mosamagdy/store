import { buildSentryInitOptions } from './sentry-options.mjs';

let started = false;

/** Browser Sentry. Loaded only when a public DSN is set. */
export async function initClientSentry(): Promise<void> {
  const options = buildSentryInitOptions();
  if (!options || started) return;
  started = true;
  try {
    const Sentry = await import('@sentry/nextjs');
    Sentry.init(options as Parameters<typeof Sentry.init>[0]);
  } catch (err) {
    started = false;
    console.warn(
      `[sentry] client init skipped: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}
