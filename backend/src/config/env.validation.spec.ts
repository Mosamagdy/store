import { envSchema } from './env.validation.js';

/**
 * These refinements exist because a wrong Supabase *username* and a wrong
 * *password* produce the identical P1000 at connect time. Validating the shape
 * at boot is the only way to tell the two apart before touching the network.
 */
const POOLER = 'aws-0-eu-west-1.pooler.supabase.com';
const REF = 'abcdefghijklmnopqrstuvwxyz';
const SECRET = 'Sentinel-Password-Do-Not-Leak';
const LONG_ACCESS = 'access-secret-at-least-48-characters-long-xxxxxx';
const LONG_REFRESH = 'refresh-secret-at-least-48-characters-long-xxxxx';

function baseEnv(overrides: Record<string, string> = {}) {
  return {
    NODE_ENV: 'test',
    PORT: '3000',
    API_PREFIX: 'api/v1',
    CORS_ORIGINS: 'http://localhost:3000',
    JWT_ACCESS_SECRET: 'access-secret-at-least-16',
    JWT_REFRESH_SECRET: 'refresh-secret-at-least-16',
    DATABASE_URL: `postgresql://postgres.${REF}:${SECRET}@${POOLER}:5432/postgres`,
    ...overrides,
  };
}

function productionEnv(overrides: Record<string, string> = {}) {
  return baseEnv({
    NODE_ENV: 'production',
    IS_PROD: 'true',
    JWT_ACCESS_SECRET: LONG_ACCESS,
    JWT_REFRESH_SECRET: LONG_REFRESH,
    REDIS_URL: 'redis://127.0.0.1:6379',
    REVALIDATION_SECRET: 'revalidation-secret-not-a-placeholder',
    CORS_ORIGINS: 'https://shop.example,https://admin.example',
    ...overrides,
  });
}

describe('envSchema Supabase connection validation', () => {
  it('accepts the session-mode pooler with a project-ref username', () => {
    const parsed = envSchema.safeParse(baseEnv());
    expect(parsed.success).toBe(true);
  });

  it('accepts a plain local database without applying pooler rules', () => {
    const parsed = envSchema.safeParse(
      baseEnv({ DATABASE_URL: `postgresql://postgres:${SECRET}@localhost:5432/exir_dev` }),
    );
    expect(parsed.success).toBe(true);
  });

  it('rejects the pooler host when the username has no project ref', () => {
    const parsed = envSchema.safeParse(
      baseEnv({ DATABASE_URL: `postgresql://postgres:${SECRET}@${POOLER}:5432/postgres` }),
    );
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    expect(parsed.error.issues[0]?.message).toMatch(/project-ref/i);
  });

  it('rejects the transaction pooler (:6543) without pgbouncer=true', () => {
    const parsed = envSchema.safeParse(
      baseEnv({ DATABASE_URL: `postgresql://postgres.${REF}:${SECRET}@${POOLER}:6543/postgres` }),
    );
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    expect(parsed.error.issues[0]?.message).toMatch(/pgbouncer/);
  });

  it('still allows the transaction pooler when pgbouncer=true is set', () => {
    const parsed = envSchema.safeParse(
      baseEnv({
        DATABASE_URL: `postgresql://postgres.${REF}:${SECRET}@${POOLER}:6543/postgres?pgbouncer=true&connection_limit=1`,
      }),
    );
    expect(parsed.success).toBe(true);
  });

  it('applies the same rules to DIRECT_URL, which migrations depend on', () => {
    const parsed = envSchema.safeParse(
      baseEnv({ DIRECT_URL: `postgresql://postgres:${SECRET}@${POOLER}:5432/postgres` }),
    );
    expect(parsed.success).toBe(false);
  });

  it('requires DATABASE_URL and never echoes the password into an issue message', () => {
    const missing = envSchema.safeParse({ ...baseEnv(), DATABASE_URL: '' });
    expect(missing.success).toBe(false);
    if (missing.success) return;

    const rejected = envSchema.safeParse(
      baseEnv({ DATABASE_URL: `postgresql://postgres:${SECRET}@${POOLER}:5432/postgres` }),
    );
    expect(rejected.success).toBe(false);
    if (rejected.success) return;
    const messages = rejected.error.issues.map((i) => i.message).join(' ');
    expect(messages).not.toContain(SECRET);
  });
});

describe('envSchema production hardening', () => {
  it('accepts a complete production configuration', () => {
    const parsed = envSchema.safeParse(productionEnv());
    expect(parsed.success).toBe(true);
  });

  it('rejects short JWT secrets in production', () => {
    const parsed = envSchema.safeParse(
      productionEnv({
        JWT_ACCESS_SECRET: 'short-access-secret',
        JWT_REFRESH_SECRET: 'short-refresh-secret',
      }),
    );
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    const paths = parsed.error.issues.map((i) => i.path.join('.'));
    expect(paths).toEqual(
      expect.arrayContaining(['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET']),
    );
  });

  it('rejects missing REDIS_URL and REVALIDATION_SECRET in production', () => {
    const parsed = envSchema.safeParse(
      productionEnv({ REDIS_URL: '', REVALIDATION_SECRET: '' }),
    );
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    const paths = parsed.error.issues.map((i) => i.path.join('.'));
    expect(paths).toEqual(
      expect.arrayContaining(['REDIS_URL', 'REVALIDATION_SECRET']),
    );
  });

  it('rejects placeholder ADMIN_PASSWORD in production when set', () => {
    const parsed = envSchema.safeParse(
      productionEnv({ ADMIN_PASSWORD: 'Admin123!' }),
    );
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    expect(parsed.error.issues.some((i) => i.path.join('.') === 'ADMIN_PASSWORD')).toBe(
      true,
    );
  });

  it('allows unset ADMIN_PASSWORD in production (seed skipped)', () => {
    const parsed = envSchema.safeParse(productionEnv({ ADMIN_PASSWORD: '' }));
    expect(parsed.success).toBe(true);
  });

  it('still allows short JWT secrets outside production', () => {
    const parsed = envSchema.safeParse(baseEnv());
    expect(parsed.success).toBe(true);
  });

  it('rejects default/localhost CORS_ORIGINS in production', () => {
    const viaDefault = envSchema.safeParse(
      productionEnv({ CORS_ORIGINS: undefined as unknown as string }),
    );
    // Missing key → schema default includes localhost → rejected
    const missingKey = { ...productionEnv() };
    delete (missingKey as { CORS_ORIGINS?: string }).CORS_ORIGINS;
    const parsedMissing = envSchema.safeParse(missingKey);
    expect(parsedMissing.success).toBe(false);

    const parsedLocal = envSchema.safeParse(
      productionEnv({
        CORS_ORIGINS: 'https://shop.example,http://localhost:3000',
      }),
    );
    expect(parsedLocal.success).toBe(false);
    void viaDefault;

    const parsedOk = envSchema.safeParse(
      productionEnv({ CORS_ORIGINS: 'https://shop.example,https://admin.example' }),
    );
    expect(parsedOk.success).toBe(true);
  });
});
