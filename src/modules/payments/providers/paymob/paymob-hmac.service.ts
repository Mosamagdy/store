import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  hmacSha512Hex,
  verifyHmacSha512,
} from '../../../../common/utils/hmac.util.js';
import {
  PAYMOB_HMAC_FIELDS,
  type PaymobHmacField,
  type PaymobTransactionObject,
} from './paymob.types.js';

/** How a field that is absent or `null` is written into the signed string. */
type NullRepresentation = 'null' | 'empty';

export interface HmacDiagnostics {
  /** Signed key names found in this delivery. */
  present: string[];
  /** Signed key names that were absent or `null`. */
  absent: string[];
  /**
   * The representation that produced a matching signature, or `null` when
   * neither candidate matched — which means the failure is the field set or
   * order, or the secret itself.
   */
  matchedAs: NullRepresentation | null;
}

export interface HmacVerification {
  valid: boolean;
  reason?:
    | 'SECRET_NOT_CONFIGURED'
    | 'NO_TRANSACTION_OBJECT'
    | 'NO_SIGNATURE'
    | 'MISMATCH';
  /**
   * Populated in non-production only, and only with key NAMES. Values, the
   * signature and the secret are never logged: the payload carries a masked
   * card number and the customer's profile, and the signature is what an
   * attacker would need to forge a confirmation.
   */
  diagnostics?: HmacDiagnostics;
}

/** Reads `a.b.c` out of the transaction object without throwing on gaps. */
function readPath(
  obj: PaymobTransactionObject,
  path: PaymobHmacField,
): unknown {
  let current: unknown = obj;
  for (const key of path.split('.')) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

/**
 * Paymob signs the *values*, not the request bytes: the string is the
 * concatenation of the listed fields in the documented order, with no
 * separator, booleans as `true`/`false` and numbers in plain form. Re-serialising
 * the JSON body would therefore never verify, and neither would any reformatting
 * of a date or rounding of a number.
 */
function valueToString(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  // Objects/arrays in a signed slot mean the payload is not what this
  // integration was built against; treating it as absent is the safe reading.
  return null;
}

/**
 * Verifies the Transaction Processed callback signature.
 *
 * `null` handling is the one thing Paymob's documentation does not pin down, and
 * the language defaults differ (`String(null)` is `"null"`, PHP and Ruby send
 * `""`). Both readings are tried, and the one that matched is reported in the
 * non-production diagnostics so the ambiguity can be settled against the real
 * delivery instead of a guess. A signature that matches neither is rejected.
 */
@Injectable()
export class PaymobHmacService {
  private readonly logger = new Logger(PaymobHmacService.name);

  constructor(private readonly config: ConfigService) {}

  private secret(): string {
    return this.config.get<string>('paymob.hmacSecret') ?? '';
  }

  isConfigured(): boolean {
    return this.secret() !== '';
  }

  /** Diagnostics must never appear on a production log line. */
  private get diagnosticsAllowed(): boolean {
    return (
      this.config.get<string>('app.nodeEnv') !== 'production' &&
      this.config.get<boolean>('app.isProd') !== true
    );
  }

  verify(
    obj: PaymobTransactionObject | undefined,
    signature: string | undefined,
  ): HmacVerification {
    const secret = this.secret();
    if (!secret) {
      this.logger.warn(
        'PAYMOB_HMAC_SECRET not set — rejecting webhook delivery',
      );
      return { valid: false, reason: 'SECRET_NOT_CONFIGURED' };
    }
    if (!obj || typeof obj !== 'object') {
      return { valid: false, reason: 'NO_TRANSACTION_OBJECT' };
    }
    const provided = typeof signature === 'string' ? signature.trim() : '';
    if (!provided) {
      // The signature rides on the URL as ?hmac=…, not in the body.
      return { valid: false, reason: 'NO_SIGNATURE' };
    }

    const absent = PAYMOB_HMAC_FIELDS.filter(
      (field) => valueToString(readPath(obj, field)) === null,
    );
    const present = PAYMOB_HMAC_FIELDS.filter((f) => !absent.includes(f));

    const candidates: NullRepresentation[] = ['null', 'empty'];
    for (const representation of candidates) {
      const text = this.concatenate(obj, representation);
      if (verifyHmacSha512(secret, text, provided)) {
        if (this.diagnosticsAllowed && absent.length > 0) {
          this.logger.log(
            `Paymob HMAC verified with ${representation} for absent fields: [${absent.join(', ')}]`,
          );
        }
        return { valid: true };
      }
    }

    const diagnostics: HmacDiagnostics | undefined = this.diagnosticsAllowed
      ? {
          present,
          absent,
          // Nothing matched, so the mismatch is not about how a null was
          // written. Saying so explicitly is what makes the wrong-field-order
          // case recognisable at a glance.
          matchedAs: null,
        }
      : undefined;
    if (diagnostics) {
      this.logger.warn(
        `Paymob HMAC mismatch — signed keys present=[${diagnostics.present.join(', ')}] ` +
          `absent=[${diagnostics.absent.join(', ')}]; ` +
          'neither "null" nor "" representation matched, so the field order, the ' +
          'field set for this payment method, or PAYMOB_HMAC_SECRET is wrong',
      );
    }
    return { valid: false, reason: 'MISMATCH', diagnostics };
  }

  private concatenate(
    obj: PaymobTransactionObject,
    nullAs: NullRepresentation,
  ): string {
    return PAYMOB_HMAC_FIELDS.map((field) => {
      const value = valueToString(readPath(obj, field));
      if (value === null) return nullAs === 'null' ? 'null' : '';
      return value;
    }).join('');
  }

  /**
   * Builds the signature over a transaction object. Test and diagnostic tooling
   * only — production code never signs an incoming delivery.
   */
  signForTesting(
    obj: PaymobTransactionObject,
    nullAs: NullRepresentation = 'null',
  ): string {
    const secret = this.secret();
    if (!secret) throw new Error('PAYMOB_HMAC_SECRET not set');
    return hmacSha512Hex(secret, this.concatenate(obj, nullAs));
  }
}
