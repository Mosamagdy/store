import { z } from 'zod';

const booleanString = z
  .enum(['true', 'false', '1', '0'])
  .default('false')
  .transform((v) => v === 'true' || v === '1');

/**
 * Supabase-specific shape checks. They fire only for `*.pooler.supabase.com`
 * hosts, so a local Postgres or any other provider is never affected.
 *
 * Why this exists: the pooler maps its own login names onto the `postgres`
 * role, so the username MUST be `postgres.<project-ref>`. With the bare role
 * name the server answers `P1000 ... credentials for postgres are not valid`,
 * which reads exactly like a wrong password and sends you to reset credentials
 * that were never the problem. (Measured on this project: an unknown project
 * ref answers `FATAL: tenant/user ... not found`, while a valid ref with a bad
 * password answers P1000 — so the two are distinguishable only if the username
 * is checked before connecting.)
 *
 * Port 6543 is transaction pooling. Prisma requires `pgbouncer=true` there and
 * cannot run interactive `$transaction(callback)` at all in that mode, which
 * checkout and order creation rely on — so pointing the app at 6543 is refused
 * instead of failing later under load.
 */
function poolerUrl(value: string): URL | undefined {
  try {
    const url = new URL(value);
    return url.hostname.endsWith('pooler.supabase.com') ? url : undefined;
  } catch {
    // A malformed URL is this validator's business only in shape terms; the
    // connection attempt itself will report it, so do not double-report here.
    return undefined;
  }
}

const databaseUrl = (label: string) =>
  z
    .string()
    .min(1, `${label} is required`)
    .refine(
      (v) => {
        const url = poolerUrl(v);
        return !url || url.username.includes('.');
      },
      {
        message:
          `${label}: Supabase pooler logins must be "postgres.<project-ref>". ` +
          'The bare role name only works on the direct connection host; on the pooler it fails as ' +
          'P1000 "credentials for postgres are not valid", which looks like a wrong password.',
      },
    )
    .refine(
      (v) => {
        const url = poolerUrl(v);
        return (
          !url ||
          url.port !== '6543' ||
          url.searchParams.get('pgbouncer') === 'true'
        );
      },
      {
        message:
          `${label}: port 6543 is the transaction-mode pooler and requires ?pgbouncer=true. ` +
          'Interactive $transaction (checkout, order creation) is unsupported there — use the ' +
          'session-mode pooler on port 5432 for this application.',
      },
    );

/**
 * The string defaults the schema fills in, in one place.
 *
 * They are needed twice: by the schema below, and by the config factories in
 * `configuration.ts`, which read raw `process.env` and therefore never see a
 * default the validator invented. Declaring them once keeps the two from
 * drifting apart.
 */
export const envDefaults = {
  NODE_ENV: 'development',
  API_PREFIX: 'api/v1',
  CORS_ORIGINS: 'http://localhost:3000,http://localhost:3001',
  /**
   * Unified Checkout / Intention API credentials. The secret key signs
   * server-to-server calls, the public key is only ever embedded in the
   * browser-facing checkout URL, and the HMAC secret verifies the callback.
   */
  PAYMOB_SECRET_KEY: '',
  PAYMOB_PUBLIC_KEY: '',
  PAYMOB_INTEGRATION_ID: '',
  PAYMOB_HMAC_SECRET: '',
  /** Egypt gateway host; test vs live is decided by the keys, not the host. */
  PAYMOB_BASE_URL: 'https://accept.paymob.com',
  /**
   * QA-0009: reconcile job dry-run by default. Set to `false` to apply
   * authenticated intention settlements (still amount-checked).
   */
  PAYMOB_RECONCILE_DRY_RUN: 'true' as const,
  /** Public origin of THIS api, as reachable by Paymob's callback. */
  APP_URL: '',
  PAYMENT_PROVIDER: 'paymob',
  FRONTEND_URL: 'http://localhost:5173',
  STOREFRONT_URL: '',
  REDIS_URL: '',
  REVALIDATION_SECRET: '',
  STREAM_TICKET_SECRET: '',
  AUTH_REFRESH_COOKIE_ENABLED: 'false',
  ALLOW_LOCAL_UPLOADS_IN_PROD: 'false',
  UPLOAD_DRIVER: 'local',
  UPLOAD_DIR: 'uploads',
  ADMIN_EMAIL: '',
  ADMIN_PASSWORD: '',
} as const;

/** Passwords / placeholders that must never ship in production. */
const PLACEHOLDER_ADMIN_PASSWORDS = new Set(
  [
    '',
    'admin',
    'password',
    'Password',
    'Password1',
    'Password123',
    'Admin123',
    'Admin123!',
    'changeme',
    'change-me',
    'change_me',
    'secret',
    '123456',
    '12345678',
    'replace-with-a-strong-unique-password',
  ].map((s) => s.toLowerCase()),
);

function isProductionLike(data: {
  NODE_ENV: string;
  IS_PROD: boolean;
}): boolean {
  return data.NODE_ENV === 'production' || data.IS_PROD === true;
}

export const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'production', 'test'])
      .default(envDefaults.NODE_ENV),
    PORT: z.coerce.number().int().positive().default(3000),
    API_PREFIX: z.string().min(1).default(envDefaults.API_PREFIX),
    DATABASE_URL: databaseUrl('DATABASE_URL'),
    DIRECT_URL: z.optional(databaseUrl('DIRECT_URL')),
    CORS_ORIGINS: z.string().default(envDefaults.CORS_ORIGINS),

    JWT_ACCESS_SECRET: z
      .string()
      .min(16, 'JWT_ACCESS_SECRET must be at least 16 characters'),
    JWT_REFRESH_SECRET: z
      .string()
      .min(16, 'JWT_REFRESH_SECRET must be at least 16 characters'),
    JWT_ACCESS_TTL: z.coerce.number().int().positive().default(900),
    JWT_REFRESH_TTL_DAYS: z.coerce.number().int().positive().default(30),
    AUTH_REFRESH_COOKIE_ENABLED: booleanString,

    /**
     * All gateway variables default to "unset" here so that a checkout-only
     * development machine, the unit suite and the e2e suites still boot. Whether
     * they are *required* is decided at boot by assertPaymentEnv (see
     * payment-env.ts), which fails fast naming the variables when the real
     * provider is selected outside tests.
     */
    PAYMOB_SECRET_KEY: z.string().default(envDefaults.PAYMOB_SECRET_KEY),
    PAYMOB_PUBLIC_KEY: z.string().default(envDefaults.PAYMOB_PUBLIC_KEY),
    /** Comma-separated list of integration ids (card, wallet, …). */
    PAYMOB_INTEGRATION_ID: z.string().default(envDefaults.PAYMOB_INTEGRATION_ID),
    PAYMOB_HMAC_SECRET: z.string().default(envDefaults.PAYMOB_HMAC_SECRET),
    PAYMOB_BASE_URL: z.string().default(envDefaults.PAYMOB_BASE_URL),
    PAYMOB_RECONCILE_DRY_RUN: z
      .enum(['true', 'false', '1', '0'])
      .default(envDefaults.PAYMOB_RECONCILE_DRY_RUN)
      .transform((v) => v === 'true' || v === '1'),
    APP_URL: z.string().default(envDefaults.APP_URL),
    /**
     * Payment provider selection. `mock` is a local test double only; the
     * provider itself refuses to activate when the app is marked production
     * (see MockPaymentProvider.isEnabled), so this cannot accidentally go live.
     */
    PAYMENT_PROVIDER: z
      .enum(['paymob', 'mock'])
      .default(envDefaults.PAYMENT_PROVIDER),
    FRONTEND_URL: z.string().default(envDefaults.FRONTEND_URL),
    STOREFRONT_URL: z.string().default(envDefaults.STOREFRONT_URL),

    REDIS_URL: z.string().default(envDefaults.REDIS_URL),
    REVALIDATION_SECRET: z.string().default(envDefaults.REVALIDATION_SECRET),
    STREAM_TICKET_SECRET: z.string().default(envDefaults.STREAM_TICKET_SECRET),

    UPLOAD_DRIVER: z.enum(['local', 's3']).default(envDefaults.UPLOAD_DRIVER),
    UPLOAD_DIR: z.string().default(envDefaults.UPLOAD_DIR),
    MAX_UPLOAD_SIZE_MB: z.coerce.number().positive().default(5),
    ALLOW_LOCAL_UPLOADS_IN_PROD: booleanString,

    SETTINGS_CACHE_TTL_MS: z.coerce.number().int().positive().default(60_000),
    DASHBOARD_CACHE_TTL_MS: z.coerce.number().int().positive().default(60_000),

    /** Seed-only; validated in production so placeholders cannot slip through. */
    ADMIN_EMAIL: z.string().default(envDefaults.ADMIN_EMAIL),
    ADMIN_PASSWORD: z.string().default(envDefaults.ADMIN_PASSWORD),

    IS_PROD: booleanString,
  })
  .superRefine((data, ctx) => {
    if (!isProductionLike(data)) return;

    if (data.JWT_ACCESS_SECRET.length < 48) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_ACCESS_SECRET'],
        message:
          'JWT_ACCESS_SECRET must be at least 48 characters in production',
      });
    }
    if (data.JWT_REFRESH_SECRET.length < 48) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_REFRESH_SECRET'],
        message:
          'JWT_REFRESH_SECRET must be at least 48 characters in production',
      });
    }

    if (!data.REDIS_URL.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['REDIS_URL'],
        message: 'REDIS_URL is required in production',
      });
    }

    if (!data.REVALIDATION_SECRET.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['REVALIDATION_SECRET'],
        message: 'REVALIDATION_SECRET is required in production',
      });
    }

    const adminPassword = data.ADMIN_PASSWORD.trim();
    if (
      adminPassword.length > 0 &&
      PLACEHOLDER_ADMIN_PASSWORDS.has(adminPassword.toLowerCase())
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ADMIN_PASSWORD'],
        message:
          'ADMIN_PASSWORD looks like a default/placeholder and is rejected in production',
      });
    }

    // CORS must be explicitly set in production and must not include loopback.
    const corsRaw = data.CORS_ORIGINS?.trim() ?? '';
    if (!corsRaw) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CORS_ORIGINS'],
        message: 'CORS_ORIGINS must be set explicitly in production',
      });
    } else {
      const origins = corsRaw.split(',').map((s) => s.trim()).filter(Boolean);
      if (origins.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CORS_ORIGINS'],
          message: 'CORS_ORIGINS must be set explicitly in production',
        });
      }
      for (const origin of origins) {
        const lower = origin.toLowerCase();
        if (
          lower.includes('localhost') ||
          lower.includes('127.0.0.1') ||
          lower.includes('[::1]')
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['CORS_ORIGINS'],
            message:
              'CORS_ORIGINS must not include localhost or 127.0.0.1 in production',
          });
          break;
        }
      }
    }
  });

export type EnvVars = z.infer<typeof envSchema>;
