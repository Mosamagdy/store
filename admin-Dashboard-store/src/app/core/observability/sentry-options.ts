/**
 * QA-0015: admin Sentry options. No-op without a DSN. Events carry a release and no PII.
 */

const SENSITIVE_KEY =
  /^(email|e-mail|phone|mobile|password|passwd|secret|token|authorization|cookie|set-cookie|address|street|name|username|ip|ip_address|ipaddress|credit|card|ssn)$/i;

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const EG_PHONE_RE = /(?:\+?20|0)?1[0125]\d{8}/g;

export interface AdminSentryEvent {
  message?: string;
  user?: unknown;
  request?: {
    url?: string;
    cookies?: unknown;
    data?: unknown;
    headers?: Record<string, string | undefined>;
  };
  extra?: Record<string, unknown>;
  exception?: { values?: Array<{ type?: string; value?: string }> };
}

export interface AdminSentryOptions {
  dsn: string;
  release?: string;
  environment: string;
  sendDefaultPii: false;
  tracesSampleRate: number;
  beforeSend: (event: AdminSentryEvent) => AdminSentryEvent;
}

export interface AdminSentryInput {
  dsn?: string | null;
  release?: string | null;
  environment?: string;
  tracesSampleRate?: number;
}

function scrubString(value: string): string {
  return value.replace(EMAIL_RE, '[Filtered]').replace(EG_PHONE_RE, '[Filtered]');
}

export function scrubSentryEvent(event: AdminSentryEvent): AdminSentryEvent {
  const next: AdminSentryEvent = { ...event };
  delete next.user;
  if (typeof next.message === 'string') next.message = scrubString(next.message);
  if (next.request) {
    const request = { ...next.request };
    delete request.cookies;
    delete request.data;
    if (request.headers) {
      const headers = { ...request.headers };
      for (const key of Object.keys(headers)) {
        if (/authorization|cookie|set-cookie|x-api-key|x-csrf/i.test(key)) delete headers[key];
      }
      request.headers = headers;
    }
    if (typeof request.url === 'string') {
      try {
        const url = new URL(request.url);
        for (const key of [...url.searchParams.keys()]) {
          if (SENSITIVE_KEY.test(key)) url.searchParams.set(key, '[Filtered]');
        }
        request.url = url.toString();
      } catch {
        request.url = scrubString(request.url);
      }
    }
    next.request = request;
  }
  if (next.extra) {
    const extra: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(next.extra)) {
      extra[key] = SENSITIVE_KEY.test(key) ? '[Filtered]' : value;
    }
    next.extra = extra;
  }
  if (next.exception?.values) {
    next.exception = {
      values: next.exception.values.map((value) => ({
        ...value,
        value: typeof value.value === 'string' ? scrubString(value.value) : value.value,
      })),
    };
  }
  return next;
}

/** Null when the DSN is blank so the SDK is never loaded. */
export function buildAdminSentryOptions(input: AdminSentryInput): AdminSentryOptions | null {
  const dsn = input.dsn?.trim() ?? '';
  if (!dsn) return null;
  const release = input.release?.trim() || undefined;
  const rate = input.tracesSampleRate;
  const tracesSampleRate = typeof rate === 'number' && rate >= 0 && rate <= 1 ? rate : 0;
  return {
    dsn,
    release,
    environment: input.environment || 'development',
    sendDefaultPii: false,
    tracesSampleRate,
    beforeSend(event) {
      return scrubSentryEvent(event);
    },
  };
}
