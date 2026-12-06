import { buildSentryInitOptions } from './sentry-options.mjs';

let started = false;

/** Server and BFF Sentry. Does nothing unless SENTRY_DSN or NEXT_PUBLIC_SENTRY_DSN is set. */
export async function initServerSentry(): Promise<void> {
  const options = buildSentryInitOptions();
  if (!options || started) return;
  started = true;
  try {
    const Sentry = await import('@sentry/nextjs');
    Sentry.init(options as Parameters<typeof Sentry.init>[0]);
  } catch (err) {
    started = false;
    console.warn(`[sentry] init skipped: ${err instanceof Error ? err.message : String(err)}`);
  }
}

type RequestInfo = {
  path: string;
  method: string;
  headers: Record<string, string | string[] | undefined>;
};

type ErrorContext = {
  routerKind: string;
  routePath: string;
  routeType: string;
};

/** Next.js onRequestError hook. No-op when Sentry is not configured. */
export async function captureServerRequestError(
  error: unknown,
  request: RequestInfo,
  errorContext: ErrorContext,
): Promise<void> {
  if (!buildSentryInitOptions()) return;
  await initServerSentry();
  const Sentry = await import('@sentry/nextjs');
  Sentry.captureRequestError(error, request, errorContext);
}
