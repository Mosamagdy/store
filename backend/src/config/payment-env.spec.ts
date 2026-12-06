import {
  PAYMOB_REQUIRED_VARS,
  assertPaymentEnv,
  missingPaymentEnv,
  type PaymentEnvSource,
} from './payment-env.js';

/** A complete, usable gateway configuration. */
function fullEnv(overrides: PaymentEnvSource = {}): PaymentEnvSource {
  return {
    NODE_ENV: 'development',
    PAYMENT_PROVIDER: 'paymob',
    PAYMOB_SECRET_KEY: 'secret-value',
    PAYMOB_PUBLIC_KEY: 'public-value',
    PAYMOB_INTEGRATION_ID: '4405,4407',
    PAYMOB_HMAC_SECRET: 'hmac-value',
    APP_URL: 'https://shop.example',
    ...overrides,
  };
}

describe('payment env guard', () => {
  it('accepts a complete configuration', () => {
    expect(missingPaymentEnv(fullEnv())).toEqual([]);
    expect(() => assertPaymentEnv(fullEnv())).not.toThrow();
  });

  it('names every missing variable and never prints a value', () => {
    const env = fullEnv({
      PAYMOB_SECRET_KEY: '',
      PAYMOB_HMAC_SECRET: '   ',
      APP_URL: '',
    });
    const missing = missingPaymentEnv(env);
    expect(missing).toEqual(
      expect.arrayContaining(['PAYMOB_SECRET_KEY', 'PAYMOB_HMAC_SECRET', 'APP_URL']),
    );
    let message = '';
    try {
      assertPaymentEnv(env);
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain('PAYMOB_SECRET_KEY');
    expect(message).toContain('PAYMOB_HMAC_SECRET');
    // The values that ARE configured must not be echoed anywhere.
    expect(message).not.toContain('public-value');
    expect(message).not.toContain('4405');
  });

  it('treats every required variable as mandatory', () => {
    for (const name of PAYMOB_REQUIRED_VARS) {
      expect(missingPaymentEnv(fullEnv({ [name]: '' }))).toContain(name);
    }
  });

  it('rejects an integration id that is present but unusable', () => {
    // The gateway would answer with an opaque 400 on the first payment instead.
    expect(missingPaymentEnv(fullEnv({ PAYMOB_INTEGRATION_ID: 'abc' }))).toContain(
      'PAYMOB_INTEGRATION_ID',
    );
    expect(missingPaymentEnv(fullEnv({ PAYMOB_INTEGRATION_ID: '0' }))).toContain(
      'PAYMOB_INTEGRATION_ID',
    );
    expect(
      missingPaymentEnv(fullEnv({ PAYMOB_INTEGRATION_ID: '-4,abc' })),
    ).toContain('PAYMOB_INTEGRATION_ID');
    // One valid id among the junk is enough to work.
    expect(missingPaymentEnv(fullEnv({ PAYMOB_INTEGRATION_ID: 'abc,4405' }))).toEqual(
      [],
    );
  });

  it('requires APP_URL to be an http(s) origin because it becomes the callback URL', () => {
    for (const bad of ['shop.example', 'localhost:3000', 'ftp://shop.example', 'x']) {
      expect(missingPaymentEnv(fullEnv({ APP_URL: bad }))).toContain('APP_URL');
    }
    expect(missingPaymentEnv(fullEnv({ APP_URL: 'http://localhost:3000' }))).toEqual([]);
  });

  it('stays silent for the mock provider and for the test environment', () => {
    // Unit suites and fresh clones without Paymob access must still boot.
    const empty = { NODE_ENV: 'development' } as PaymentEnvSource;
    expect(() => assertPaymentEnv(empty)).toThrow();
    expect(() => assertPaymentEnv({ ...empty, PAYMENT_PROVIDER: 'mock' })).not.toThrow();
    expect(() =>
      assertPaymentEnv({
        ...empty,
        PAYMENT_PROVIDER: 'mock',
        NODE_ENV: 'production',
        IS_PROD: 'true',
      }),
    ).toThrow(/mock is forbidden/);
    expect(() => assertPaymentEnv({ ...empty, NODE_ENV: 'test' })).not.toThrow();
  });

  it('does not require PAYMOB_BASE_URL because it has a working default', () => {
    expect(missingPaymentEnv(fullEnv({ PAYMOB_BASE_URL: '' }))).toEqual([]);
  });
});
