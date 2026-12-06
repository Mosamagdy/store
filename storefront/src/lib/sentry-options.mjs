/**
 * QA-0015: Sentry init options for the storefront.
 * No-op when the DSN is unset. Release is optional. Events are scrubbed of PII.
 */

const SENSITIVE_KEY =
  /^(email|e-mail|phone|mobile|password|passwd|secret|token|authorization|cookie|set-cookie|address|street|name|username|ip|ip_address|ipaddress|credit|card|ssn)$/i;

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const EG_PHONE_RE = /(?:\+?20|0)?1[0125]\d{8}/g;

function scrubString(value) {
  return String(value).replace(EMAIL_RE, '[Filtered]').replace(EG_PHONE_RE, '[Filtered]');
}

function scrubValue(value, depth = 0) {
  if (depth > 6 || value == null) return value;
  if (typeof value === 'string') return scrubString(value);
  if (Array.isArray(value)) return value.map((item) => scrubValue(item, depth + 1));
  if (typeof value !== 'object') return value;
  const out = {};
  for (const [key, child] of Object.entries(value)) {
    out[key] = SENSITIVE_KEY.test(key) ? '[Filtered]' : scrubValue(child, depth + 1);
  }
  return out;
}

/** Ingest origin for CSP connect-src. Undefined when the DSN is missing or invalid. */
export function sentryIngestOrigin(dsn) {
  const raw = typeof dsn === 'string' ? dsn.trim() : '';
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
    if (!url.hostname || /[\s;]/.test(url.origin)) return undefined;
    return url.origin;
  } catch {
    return undefined;
  }
}

export function resolveSentryEnv(env = process.env) {
  const dsn = String(env.SENTRY_DSN || env.NEXT_PUBLIC_SENTRY_DSN || '').trim();
  const release = String(env.SENTRY_RELEASE || env.NEXT_PUBLIC_SENTRY_RELEASE || '').trim();
  const rawRate = String(
    env.SENTRY_TRACES_SAMPLE_RATE || env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE || '',
  ).trim();
  let tracesSampleRate = 0;
  if (rawRate) {
    const n = Number(rawRate);
    if (Number.isFinite(n) && n >= 0 && n <= 1) tracesSampleRate = n;
  }
  return { dsn, release, tracesSampleRate };
}

/** Drop user identity, cookies, auth headers, and free-text emails/phones. */
export function scrubSentryEvent(event) {
  if (!event || typeof event !== 'object') return event;
  const next = { ...event };
  delete next.user;
  if (typeof next.message === 'string') next.message = scrubString(next.message);
  if (next.request && typeof next.request === 'object') {
    const request = { ...next.request };
    delete request.cookies;
    delete request.data;
    if (request.headers && typeof request.headers === 'object') {
      const headers = { ...request.headers };
      for (const key of Object.keys(headers)) {
        if (/authorization|cookie|set-cookie|x-api-key|x-csrf|x-cart-token/i.test(key)) {
          delete headers[key];
        }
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
  if (next.extra) next.extra = scrubValue(next.extra);
  if (next.contexts) next.contexts = scrubValue(next.contexts);
  if (Array.isArray(next.breadcrumbs)) {
    next.breadcrumbs = next.breadcrumbs.map((crumb) =>
      crumb && typeof crumb === 'object' ? scrubValue(crumb) : crumb,
    );
  }
  if (next.exception?.values) {
    next.exception = {
      ...next.exception,
      values: next.exception.values.map((value) =>
        value && typeof value === 'object'
          ? {
              ...value,
              value: typeof value.value === 'string' ? scrubString(value.value) : value.value,
            }
          : value,
      ),
    };
  }
  return next;
}

/**
 * Returns null when no DSN is configured so callers skip SDK init entirely.
 */
export function buildSentryInitOptions(env = process.env) {
  const { dsn, release, tracesSampleRate } = resolveSentryEnv(env);
  if (!dsn) return null;
  return {
    dsn,
    release: release || String(env.npm_package_version || 'storefront'),
    environment: env.NODE_ENV || 'development',
    sendDefaultPii: false,
    tracesSampleRate,
    beforeSend(event) {
      return scrubSentryEvent(event);
    },
  };
}
