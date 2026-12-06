import { registerAs } from '@nestjs/config';
import { envDefaults, type EnvVars } from './env.validation.js';

/**
 * Typed config namespaces. Factories read from `process.env`.
 *
 * IMPORTANT: `process.env` can only ever hold strings, and @nestjs/config
 * writes the validated object back without overriding keys that already exist
 * (and stringifies booleans/numbers when it does write them). So the `env`
 * casts below see RAW STRINGS, never the zod-coerced values — every non-string
 * field must be converted here. This is not cosmetic: passing `expiresIn: '900'`
 * to jsonwebtoken means 900 *milliseconds*, which minted access tokens that were
 * already expired on arrival, and `IS_PROD='false'` is truthy as a string.
 */

/**
 * `Number('')` is 0, so a variable written as `JWT_ACCESS_TTL=` (the usual way
 * of commenting a value out in a .env file) would otherwise become a real zero:
 * port 0, or an access token that expires on arrival. An empty value means "not
 * set" and takes the fallback, exactly like an absent one.
 */
const toNum = (value: unknown, fallback: number): number => {
  const text = typeof value === 'string' ? value.trim() : value;
  if (text === '' || text === undefined || text === null) return fallback;
  const n = Number(text);
  return Number.isFinite(n) ? n : fallback;
};
const toInt = (value: unknown, fallback: number): number =>
  Math.trunc(toNum(value, fallback));
const toBool = (value: unknown): boolean =>
  value === true || value === 'true' || value === '1' || value === 1;

/**
 * A string setting that the schema would have defaulted. `EnvVars` types every
 * field as present, but the cast above is a lie the moment a deployment leaves
 * the variable out of the environment: the validator fills the default into its
 * own object, never into `process.env`. Without this the factories read
 * `undefined.trim()` / `.split()` and the app dies at boot with a TypeError
 * instead of starting on the documented default.
 */
const toStr = (value: string | undefined, fallback: string): string =>
  value === undefined ? fallback : value;

/** Comma-separated list, trimmed, empty entries dropped. */
const toCsv = (value: string | undefined, fallback: string): string[] =>
  toStr(value, fallback)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

/**
 * Comma-separated numeric ids. Anything that is not a positive integer is
 * dropped rather than sent as `NaN`: JSON.stringify(NaN) is `null`, and a null
 * integration id inside `payment_methods` is a provider-side 400 for a request
 * the operator cannot trace back to a typo in `.env`.
 */
const toIdList = (value: string | undefined, fallback: string): number[] =>
  toCsv(value, fallback)
    .map((s) => Number(s))
    .filter((n) => Number.isInteger(n) && n > 0);

export const appConfig = registerAs('app', () => {
  const env = process.env as unknown as EnvVars;
  return {
    nodeEnv: toStr(env.NODE_ENV, envDefaults.NODE_ENV),
    isProd: toBool(env.IS_PROD),
    port: toInt(env.PORT, 3000),
    apiPrefix: toStr(env.API_PREFIX, envDefaults.API_PREFIX),
    corsOrigins: toCsv(env.CORS_ORIGINS, envDefaults.CORS_ORIGINS),
    frontendUrl: toStr(env.FRONTEND_URL, envDefaults.FRONTEND_URL),
    storefrontUrl: toStr(env.STOREFRONT_URL, envDefaults.STOREFRONT_URL),
    /**
     * Public origin of this API as seen from the internet. Paymob calls the
     * webhook back on this host, so a localhost value only works while a tunnel
     * forwards it (see docs/PAYMOB.md).
     */
    appUrl: toStr(env.APP_URL, envDefaults.APP_URL),
    revalidationSecret: toStr(
      env.REVALIDATION_SECRET,
      envDefaults.REVALIDATION_SECRET,
    ),
    streamTicketSecret: toStr(
      env.STREAM_TICKET_SECRET,
      envDefaults.STREAM_TICKET_SECRET,
    ),
  };
});

export const authConfig = registerAs('auth', () => {
  const env = process.env as unknown as EnvVars;
  return {
    accessSecret: env.JWT_ACCESS_SECRET,
    refreshSecret: env.JWT_REFRESH_SECRET,
    accessTtl: toInt(env.JWT_ACCESS_TTL, 900),
    refreshTtlDays: toInt(env.JWT_REFRESH_TTL_DAYS, 30),
    refreshCookieEnabled: toBool(env.AUTH_REFRESH_COOKIE_ENABLED),
  };
});

export const paymobConfig = registerAs('paymob', () => {
  const env = process.env as unknown as EnvVars;
  return {
    /** Server-to-server key; sent as `Authorization: Token <secretKey>`. */
    secretKey: toStr(env.PAYMOB_SECRET_KEY, envDefaults.PAYMOB_SECRET_KEY),
    /** Browser-side key; only ever embedded in the hosted checkout URL. */
    publicKey: toStr(env.PAYMOB_PUBLIC_KEY, envDefaults.PAYMOB_PUBLIC_KEY),
    /**
     * One integration per payment method (card, wallet, …). The dashboard
     * exposes them as a list, so the variable is a comma-separated list too.
     */
    integrationIds: toIdList(
      env.PAYMOB_INTEGRATION_ID,
      envDefaults.PAYMOB_INTEGRATION_ID,
    ),
    hmacSecret: toStr(env.PAYMOB_HMAC_SECRET, envDefaults.PAYMOB_HMAC_SECRET),
    baseUrl: toStr(env.PAYMOB_BASE_URL, envDefaults.PAYMOB_BASE_URL).replace(
      /\/+$/,
      '',
    ),
  };
});

/**
 * Which payment provider the app talks to. Defaults to the real gateway; the
 * mock double performs its own production guard, so this value alone can never
 * enable it in a production deployment.
 */
export const paymentsConfig = registerAs('payments', () => {
  const env = process.env as unknown as EnvVars;
  return {
    provider: toStr(env.PAYMENT_PROVIDER, envDefaults.PAYMENT_PROVIDER),
  };
});

export const infraConfig = registerAs('infra', () => {
  const env = process.env as unknown as EnvVars;
  return {
    redisUrl: toStr(env.REDIS_URL, envDefaults.REDIS_URL),
    uploadDriver: toStr(env.UPLOAD_DRIVER, envDefaults.UPLOAD_DRIVER),
    uploadDir: toStr(env.UPLOAD_DIR, envDefaults.UPLOAD_DIR),
    maxUploadSizeMb: toNum(env.MAX_UPLOAD_SIZE_MB, 5),
    allowLocalUploadsInProd: toBool(env.ALLOW_LOCAL_UPLOADS_IN_PROD),
  };
});

export const cacheConfig = registerAs('cache', () => {
  const env = process.env as unknown as EnvVars;
  return {
    settingsTtlMs: toInt(env.SETTINGS_CACHE_TTL_MS, 60_000),
    dashboardTtlMs: toInt(env.DASHBOARD_CACHE_TTL_MS, 60_000),
  };
});

export const configurations = [
  appConfig,
  authConfig,
  paymobConfig,
  paymentsConfig,
  infraConfig,
  cacheConfig,
];
