import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../../common/exceptions/app.exception.js';
import { ErrorCodes } from '../../../../common/exceptions/error-codes.js';
import { normalizePhoneEg } from '../../../../common/utils/phone.util.js';
import type { PaymobBillingData } from './paymob.types.js';

/**
 * The four fields the Intention API refuses to create an order without. When
 * one of them cannot be produced from real order data the request is refused
 * here, naming the field — inventing a placeholder buyer would send a payment
 * attempt whose customer details are fiction, and Paymob's dashboards (and any
 * dispute later) would carry that fiction.
 */
export interface BillingSource {
  receiverName: string;
  /** User email, or the guest's claimed email. */
  email: string | null | undefined;
  /** `Order.receiverPhone`; may already be international or local format. */
  phone: string | null | undefined;
  /** `Order.addressSnapshot` — immutable, and may lack optional lines. */
  address: Record<string, unknown> | null | undefined;
}

/** Field length caps; over-long values are truncated rather than rejected. */
const NAME_LIMIT = 50;
const LINE_LIMIT = 100;
const EMAIL_LIMIT = 254;

/**
 * Paymob documents `country` as an ISO code and its own worked example sends the
 * three-letter form (`"EGY"`), so that is what goes out — not the two-letter
 * `EG` that appears in some response samples.
 */
const COUNTRY = 'EGY';

/** Blank-safe string read from the address snapshot. */
function line(
  address: Record<string, unknown> | null | undefined,
  key: string,
): string {
  const value = address?.[key];
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, LINE_LIMIT);
}

function missing(field: string): never {
  throw new AppException({
    code: ErrorCodes.BAD_REQUEST,
    message: `Payment requires a ${field} on the order`,
    status: HttpStatus.BAD_REQUEST,
  });
}

/**
 * "Ahmed Hassan" → { first: 'Ahmed', last: 'Hassan' }
 * "Ahmed"        → { first: 'Ahmed', last: 'NA' }
 *
 * `Order.receiverName` is a single free-text column, so the extra words go into
 * `last_name` (Paymob requires both). A genuine single-word buyer keeps their
 * real first name and gets a documented `NA` filler for the field we do not
 * have — the only place a non-real value is ever sent, because the alternative
 * is an empty mandatory field that the gateway rejects outright.
 */
function splitName(receiverName: string): { first: string; last: string } {
  const words = receiverName.trim().split(/\s+/).filter(Boolean);
  const first = (words[0] ?? '').slice(0, NAME_LIMIT);
  const last = words.slice(1).join(' ').slice(0, NAME_LIMIT);
  return { first, last: last || 'NA' };
}

/** Builds the `billing_data` block of an intention request from real order rows. */
export function buildBillingData(source: BillingSource): PaymobBillingData {
  const name = source.receiverName?.trim();
  if (!name) missing('receiver name');
  const { first, last } = splitName(name);

  const email = (source.email ?? '').trim();
  if (!email) missing('email address');

  // Normalising is also the validation: `01012345678`, `+201012345678`,
  // `0020…` and the spaced/dashed variants all have to end up as a real
  // Egyptian mobile number. Anything that does not is refused instead of being
  // forwarded in whatever shape it arrived, because Paymob rejects it later
  // with an error that never mentions the number.
  const phone = normalizePhoneEg((source.phone ?? '').trim());
  if (!phone) missing('phone number');

  return {
    first_name: first,
    last_name: last,
    email: email.slice(0, EMAIL_LIMIT),
    phone_number: phone,
    // Optional lines: the address snapshot does not carry apartment or floor,
    // and the API accepts them empty.
    apartment: '',
    street: line(source.address, 'street'),
    building: line(source.address, 'building'),
    floor: '',
    city: line(source.address, 'city'),
    // A governorate is Egypt's state-level division.
    state: line(source.address, 'governorate'),
    country: COUNTRY,
  };
}
