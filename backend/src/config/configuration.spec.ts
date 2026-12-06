import { sign, decode } from 'jsonwebtoken';
import type { ConfigFactory } from '@nestjs/config';
import {
  appConfig,
  authConfig,
  cacheConfig,
  infraConfig,
  paymobConfig,
  paymentsConfig,
} from './configuration.js';

/**
 * Regression tests for env → typed-config coercion.
 *
 * Bug being locked down: process.env values are always strings, and the config
 * namespaces used to pass them through unconverted. `expiresIn: '900'` reached
 * jsonwebtoken, which reads a string as MILLISECONDS — every access token was
 * already expired when it was handed out (exp === iat), so all authenticated
 * routes returned 401. The same class of bug made `IS_PROD='false'` truthy,
 * which disabled the Swagger UI and turned on CSP in development.
 */
// ConfigModule resolves a namespace by CALLING the registered factory.
const factory = <T extends Record<string, unknown>>(c: ConfigFactory<T>): T =>
  c() as T;

describe('config namespaces coerce env strings to typed values', () => {
  const original = { ...process.env };

  afterEach(() => {
    process.env = { ...original };
  });

  it('turns numeric env vars into numbers', () => {
    process.env.PORT = '3100';
    process.env.JWT_ACCESS_TTL = '900';
    process.env.JWT_REFRESH_TTL_DAYS = '14';
    process.env.MAX_UPLOAD_SIZE_MB = '7';
    process.env.SETTINGS_CACHE_TTL_MS = '30000';
    process.env.DASHBOARD_CACHE_TTL_MS = '15000';

    expect(factory(appConfig).port).toBe(3100);
    expect(factory(authConfig).accessTtl).toBe(900);
    expect(factory(authConfig).refreshTtlDays).toBe(14);
    expect(factory(infraConfig).maxUploadSizeMb).toBe(7);
    expect(factory(cacheConfig).settingsTtlMs).toBe(30000);
    expect(factory(cacheConfig).dashboardTtlMs).toBe(15000);
  });

  it('parses IS_PROD as a real boolean', () => {
    process.env.IS_PROD = 'false';
    expect(factory(appConfig).isProd).toBe(false);
    process.env.IS_PROD = 'true';
    expect(factory(appConfig).isProd).toBe(true);
    process.env.IS_PROD = '1';
    expect(factory(appConfig).isProd).toBe(true);
    delete process.env.IS_PROD;
    expect(factory(appConfig).isProd).toBe(false);
  });

  it('exposes revalidation, stream ticket and cookie flags from env', () => {
    process.env.REVALIDATION_SECRET = 'rev-secret';
    process.env.STREAM_TICKET_SECRET = 'stream-secret';
    process.env.STOREFRONT_URL = 'http://localhost:3000';
    process.env.AUTH_REFRESH_COOKIE_ENABLED = 'true';
    process.env.ALLOW_LOCAL_UPLOADS_IN_PROD = '1';

    const app = factory(appConfig);
    expect(app.revalidationSecret).toBe('rev-secret');
    expect(app.streamTicketSecret).toBe('stream-secret');
    expect(app.storefrontUrl).toBe('http://localhost:3000');
    expect(factory(authConfig).refreshCookieEnabled).toBe(true);
    expect(factory(infraConfig).allowLocalUploadsInProd).toBe(true);
  });

  it('falls back to safe defaults instead of NaN', () => {
    process.env.PORT = 'not-a-port';
    process.env.JWT_ACCESS_TTL = '';
    process.env.JWT_REFRESH_TTL_DAYS = 'abc';
    expect(factory(appConfig).port).toBe(3000);
    expect(factory(authConfig).accessTtl).toBe(900);
    expect(factory(authConfig).refreshTtlDays).toBe(30);
  });

  it('starts on the schema defaults when an optional variable is absent', () => {
    // The validator fills defaults into its OWN object; `process.env` never gets
    // them, and these factories read `process.env`. A deployment that leaves an
    // optional variable out has to boot on the documented default, not die in
    // the config layer with `Cannot read properties of undefined`.
    delete process.env.CORS_ORIGINS;
    delete process.env.PAYMOB_BASE_URL;
    delete process.env.API_PREFIX;
    delete process.env.FRONTEND_URL;
    delete process.env.UPLOAD_DIR;
    delete process.env.PAYMENT_PROVIDER;

    const app = factory(appConfig);
    expect(app.corsOrigins).toEqual([
      'http://localhost:3000',
      'http://localhost:3001',
    ]);
    expect(app.apiPrefix).toBe('api/v1');
    expect(app.frontendUrl).toBe('http://localhost:5173');
    expect(app.appUrl).toBe('');
    expect(factory(paymobConfig).baseUrl).toBe('https://accept.paymob.com');
    expect(factory(infraConfig).uploadDir).toBe('uploads');
    expect(factory(paymentsConfig).provider).toBe('paymob');
  });

  it('splits CORS_ORIGINS on commas, trimming blanks and empty entries', () => {
    process.env.CORS_ORIGINS =
      'https://shop.example, http://localhost:5173 ,, ';
    expect(factory(appConfig).corsOrigins).toEqual([
      'https://shop.example',
      'http://localhost:5173',
    ]);
  });

  it('drops the trailing slash from the gateway base url but keeps its path', () => {
    process.env.PAYMOB_BASE_URL = 'https://accept.paymob.com/api/';
    expect(factory(paymobConfig).baseUrl).toBe('https://accept.paymob.com/api');
  });

  it('reads PAYMOB_INTEGRATION_ID as a list of ids, not a single value', () => {
    // The dashboard hands out one integration id per payment method, so the
    // variable holds several. Parsing it as one number meant only the first
    // method was ever offered at checkout.
    process.env.PAYMOB_INTEGRATION_ID = '5413728, 5413701 ,,';
    expect(factory(paymobConfig).integrationIds).toEqual([5413728, 5413701]);
  });

  it('drops integration entries that are not positive integers', () => {
    // `NaN` would serialize to JSON `null` and fail at the gateway with an
    // error that says nothing about the malformed environment value.
    process.env.PAYMOB_INTEGRATION_ID = '5413728,abc,,0,-4,12.5';
    expect(factory(paymobConfig).integrationIds).toEqual([5413728]);
  });

  it('separates the server-side secret key from the browser-side public key', () => {
    process.env.PAYMOB_SECRET_KEY = 'sk-value';
    process.env.PAYMOB_PUBLIC_KEY = 'pk-value';
    expect(factory(paymobConfig).secretKey).toBe('sk-value');
    expect(factory(paymobConfig).publicKey).toBe('pk-value');
  });

  it('regression: a signed access token lives for the configured seconds, not milliseconds', () => {
    process.env.JWT_ACCESS_TTL = '900';
    const { accessTtl } = factory(authConfig);
    const token = sign({ sub: 'u1' }, 'test-secret', { expiresIn: accessTtl });
    const { iat, exp } = decode(token as string) as {
      iat: number;
      exp: number;
    };
    expect(exp - iat).toBe(900);
    // The pre-fix behaviour, kept explicit so it can never come back:
    expect(exp - iat).not.toBe(0);
  });

  it('regression: an unconverted string TTL would expire the token on arrival', () => {
    const token = sign({ sub: 'u1' }, 'test-secret', {
      expiresIn: '900' as unknown as number,
    });
    const { iat, exp } = decode(token as string) as {
      iat: number;
      exp: number;
    };
    expect(exp - iat).toBe(0);
  });
});
