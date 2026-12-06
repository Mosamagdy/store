import {
  assertProductionGuards,
  productionGuardFailures,
} from './production-guards.js';

const prodBase = {
  NODE_ENV: 'production',
  IS_PROD: 'true',
  PAYMENT_PROVIDER: 'paymob',
  PAYMOB_SECRET_KEY: 'live_secret_key_not_a_test_value_abcdef',
  PAYMOB_PUBLIC_KEY: 'live_public_key_not_a_test_value_abcdef',
  PAYMOB_HMAC_SECRET: 'live_hmac_secret_not_a_test_value_abcdef12',
  REVALIDATION_SECRET: 'revalidation-secret-at-least-32-chars-long!!',
  STREAM_TICKET_SECRET: 'stream-ticket-secret-at-least-32-chars-long!',
  REDIS_URL: 'redis://redis.internal:6379',
  STOREFRONT_URL: 'https://shop.example',
  FRONTEND_URL: 'https://admin.example',
  APP_URL: 'https://api.example',
  CORS_ORIGINS: 'https://shop.example,https://admin.example',
  UPLOAD_DRIVER: 's3',
  JWT_ACCESS_SECRET: 'access-secret-at-least-48-characters-long-xxxxxx',
  JWT_REFRESH_SECRET: 'refresh-secret-at-least-48-characters-long-xxxxx',
};

describe('productionGuardFailures', () => {
  it('passes a fully configured production env', () => {
    expect(productionGuardFailures(prodBase)).toEqual([]);
  });

  it('refuses PAYMENT_PROVIDER=mock in production', () => {
    expect(
      productionGuardFailures({ ...prodBase, PAYMENT_PROVIDER: 'mock' }),
    ).toEqual(expect.arrayContaining([expect.stringContaining('mock')]));
  });

  it('refuses test_* payment keys', () => {
    expect(
      productionGuardFailures({
        ...prodBase,
        PAYMOB_SECRET_KEY: 'egy_sk_test_xxxx',
      }),
    ).toEqual(expect.arrayContaining([expect.stringContaining('PAYMOB_SECRET_KEY')]));
  });

  it('refuses placeholder REVALIDATION_SECRET', () => {
    expect(
      productionGuardFailures({
        ...prodBase,
        REVALIDATION_SECRET: 'replace-with-long-random',
      }).length,
    ).toBeGreaterThan(0);
  });

  it('refuses localhost STOREFRONT_URL / CORS', () => {
    const fails = productionGuardFailures({
      ...prodBase,
      STOREFRONT_URL: 'http://localhost:3011',
      CORS_ORIGINS: 'http://127.0.0.1:4201',
    });
    expect(fails.some((f) => f.includes('STOREFRONT_URL'))).toBe(true);
    expect(fails.some((f) => f.includes('CORS_ORIGINS'))).toBe(true);
  });

  it('refuses local upload driver without explicit allow', () => {
    expect(
      productionGuardFailures({ ...prodBase, UPLOAD_DRIVER: 'local' }),
    ).toEqual(expect.arrayContaining([expect.stringContaining('UPLOAD_DRIVER')]));
  });

  it('refuses short JWT secrets in production', () => {
    expect(
      productionGuardFailures({
        ...prodBase,
        JWT_ACCESS_SECRET: 'too-short',
        JWT_REFRESH_SECRET: 'also-too-short',
      }),
    ).toEqual(
      expect.arrayContaining([
        expect.stringContaining('JWT_ACCESS_SECRET'),
        expect.stringContaining('JWT_REFRESH_SECRET'),
      ]),
    );
  });

  it('is a no-op outside production', () => {
    expect(
      productionGuardFailures({ NODE_ENV: 'development', PAYMENT_PROVIDER: 'mock' }),
    ).toEqual([]);
  });

  it('assertProductionGuards throws with aggregated message', () => {
    expect(() =>
      assertProductionGuards({ ...prodBase, PAYMENT_PROVIDER: 'mock' }),
    ).toThrow(/Production safety refused/);
  });
});
