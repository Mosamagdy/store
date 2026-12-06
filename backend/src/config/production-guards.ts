/**
 * Extra production boot guards beyond zod envSchema.
 * Values are never logged — only field names / boolean outcomes.
 */

const PLACEHOLDER_RE =
  /^(replace-with|change-me|your_|todo|xxx|test|secret|placeholder)/i;

const LOOPBACK_RE = /localhost|127\.0\.0\.1|\[::1\]/i;

export type GuardEnv = Record<string, string | undefined>;

function isProd(env: GuardEnv): boolean {
  return env.NODE_ENV === 'production' || env.IS_PROD === 'true' || env.IS_PROD === '1';
}

function looksPlaceholder(value: string | undefined): boolean {
  const v = (value ?? '').trim();
  if (!v) return true;
  if (v.length < 32) return true;
  return PLACEHOLDER_RE.test(v);
}

function looksTestPaymentKey(value: string | undefined): boolean {
  const v = (value ?? '').trim().toLowerCase();
  if (!v) return false;
  // Explicit sandbox prefixes / segments only (do not match "...a_test_value...").
  return (
    v.startsWith('test_') ||
    v.startsWith('egy_sk_test') ||
    v.startsWith('egy_pk_test') ||
    v.includes('_sk_test_') ||
    v.includes('_pk_test_')
  );
}

/** Returns human-readable refusal reasons (empty = OK). */
export function productionGuardFailures(env: GuardEnv = process.env): string[] {
  if (!isProd(env)) return [];
  const fails: string[] = [];

  if ((env.PAYMENT_PROVIDER ?? '').trim() === 'mock') {
    fails.push('PAYMENT_PROVIDER=mock is forbidden in production');
  }
  for (const key of ['PAYMOB_SECRET_KEY', 'PAYMOB_PUBLIC_KEY', 'PAYMOB_HMAC_SECRET'] as const) {
    if (looksTestPaymentKey(env[key])) {
      fails.push(`${key} looks like a test/sandbox credential`);
    }
  }

  if (looksPlaceholder(env.REVALIDATION_SECRET)) {
    fails.push('REVALIDATION_SECRET missing or placeholder (<32 chars / change-me)');
  }
  if (looksPlaceholder(env.STREAM_TICKET_SECRET)) {
    fails.push('STREAM_TICKET_SECRET missing or placeholder');
  }
  if (!(env.REDIS_URL ?? '').trim()) {
    fails.push('REDIS_URL is required in production');
  }

  for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'] as const) {
    const secret = (env[key] ?? '').trim();
    if (secret.length > 0 && secret.length < 48) {
      fails.push(`${key} must be at least 48 characters in production`);
    }
  }

  for (const key of ['STOREFRONT_URL', 'FRONTEND_URL', 'APP_URL', 'CORS_ORIGINS'] as const) {
    const raw = env[key] ?? '';
    if (LOOPBACK_RE.test(raw)) {
      fails.push(`${key} must not contain localhost/127.0.0.1 in production`);
    }
  }

  const uploadDriver = (env.UPLOAD_DRIVER ?? 'local').trim().toLowerCase();
  const allowLocal = env.ALLOW_LOCAL_UPLOADS_IN_PROD === 'true' || env.ALLOW_LOCAL_UPLOADS_IN_PROD === '1';
  if (uploadDriver === 'local' && !allowLocal) {
    fails.push('UPLOAD_DRIVER=local refused in production (set ALLOW_LOCAL_UPLOADS_IN_PROD=true only for emergency debug)');
  }

  return fails;
}

export function assertProductionGuards(env: GuardEnv = process.env): void {
  const fails = productionGuardFailures(env);
  if (fails.length === 0) return;
  throw new Error(
    `Production safety refused to start:\n- ${fails.join('\n- ')}\n(Values are never printed.)`,
  );
}
