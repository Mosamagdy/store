/**
 * QA-0015: optional Sentry for the Next.js server, edge runtime, and BFF.
 * No-ops unless a DSN is configured.
 */
export async function register(): Promise<void> {
  const { initServerSentry } = await import('./lib/sentry-server');
  await initServerSentry();
}

export async function onRequestError(
  error: unknown,
  request: {
    path: string;
    method: string;
    headers: Record<string, string | string[] | undefined>;
  },
  errorContext: { routerKind: string; routePath: string; routeType: string },
): Promise<void> {
  const { captureServerRequestError } = await import('./lib/sentry-server');
  await captureServerRequestError(error, request, errorContext);
}
