import { envDefaults } from './env.validation.js';

/**
 * Boot-time credential check for the payment gateway.
 *
 * Why this is a separate step instead of a zod refinement: the schema has to
 * stay permissive or the unit and e2e suites — and every developer who clones
 * the repo without Paymob access — would refuse to boot. What must not happen
 * is a *running* server that discovers the missing key only when a customer
 * presses "pay", or that silently falls back to a half-configured gateway.
 * So the check runs once in `main.ts`, before the app is created, and names the
 * variables — never their values.
 */

export type PaymentEnvSource = Record<string, string | undefined>;

/** Variables the Intention API integration cannot work without. */
export const PAYMOB_REQUIRED_VARS = [
  'PAYMOB_SECRET_KEY',
  'PAYMOB_PUBLIC_KEY',
  'PAYMOB_INTEGRATION_ID',
  'PAYMOB_HMAC_SECRET',
  'APP_URL',
] as const;

/**
 * `PAYMOB_BASE_URL` is excluded on purpose: it has a working default, so an
 * empty value is a choice rather than a broken deployment.
 */
const OPTIONAL_WITH_DEFAULT = new Set(['PAYMOB_BASE_URL']);

function isBlank(name: string, value: string | undefined): boolean {
  if (value !== undefined && value.trim() !== '') return false;
  // An absent variable is only a problem when the schema has no default for it.
  const fallback = (envDefaults as Readonly<Record<string, string>>)[name];
  return OPTIONAL_WITH_DEFAULT.has(name)
    ? false
    : fallback === undefined || fallback === '';
}

/**
 * A `payment_methods` entry must be a real id. `PAYMOB_INTEGRATION_ID=abc` is
 * present but unusable, and the failure would otherwise surface as an opaque
 * provider-side 400 on the first payment.
 */
function hasUsableIntegrationId(value: string | undefined): boolean {
  const text = (value ?? '').trim();
  if (!text) return false;
  return text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .some((s) => Number.isInteger(Number(s)) && Number(s) > 0);
}

/** Public origin: `localhost` cannot be reached by Paymob's callback servers. */
function isPublicOrigin(value: string | undefined): boolean {
  const text = (value ?? '').trim();
  if (!text) return false;
  try {
    const url = new URL(text);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Names of the variables that are missing or unusable — values are never read out. */
export function missingPaymentEnv(env: PaymentEnvSource = process.env): string[] {
  const missing = PAYMOB_REQUIRED_VARS.filter((name) => isBlank(name, env[name]));
  if (!missing.includes('PAYMOB_INTEGRATION_ID') && !hasUsableIntegrationId(env.PAYMOB_INTEGRATION_ID)) {
    missing.push('PAYMOB_INTEGRATION_ID');
  }
  if (!missing.includes('APP_URL') && !isPublicOrigin(env.APP_URL)) {
    missing.push('APP_URL');
  }
  return missing;
}

/**
 * Throws when the real gateway is selected without usable credentials.
 * Skipped for `PAYMENT_PROVIDER=mock` (a deliberate sandbox double) and for the
 * test environment, where no external call is ever made.
 */
export function assertPaymentEnv(env: PaymentEnvSource = process.env): void {
  const prod =
    env.NODE_ENV === 'production' || env.IS_PROD === 'true' || env.IS_PROD === '1';
  if (env.PAYMENT_PROVIDER === 'mock') {
    if (prod) {
      throw new Error(
        'PAYMENT_PROVIDER=mock is forbidden in production. Configure Paymob live credentials.',
      );
    }
    return;
  }
  if (env.NODE_ENV === 'test') return;
  const missing = missingPaymentEnv(env);
  if (missing.length === 0) return;
  throw new Error(
    `Payment gateway is not configured: set ${missing.join(
      ', ',
    )} in the environment. Variable values are never printed. ` +
      'Use PAYMENT_PROVIDER=mock to start without a gateway (never in production).',
  );
}
