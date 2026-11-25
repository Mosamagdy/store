import { createHmac } from 'node:crypto';
import { PaymobHmacService } from './paymob-hmac.service.js';
import { PAYMOB_HMAC_FIELDS, type PaymobTransactionObject } from './paymob.types.js';

/**
 * Paymob's dashboard hands out a base64-looking secret, but every first-party
 * example uses that string VERBATIM as the HMAC key (`HMAC.hexdigest('sha512',
 * secret, data)`), so the integration must not base64-decode it.
 */
const SECRET = 'unit-test-hmac-secret';
const PAN = '510000XXXXXXXX3194';

function serviceFor(
  secret: string | undefined,
  app: { nodeEnv?: string; isProd?: boolean } = {},
): PaymobHmacService {
  const values: Record<string, unknown> = {
    'paymob.hmacSecret': secret,
    'app.nodeEnv': app.nodeEnv ?? 'test',
    'app.isProd': app.isProd ?? false,
  };
  return new PaymobHmacService({ get: (key: string) => values[key] } as never);
}

/**
 * A delivery shaped like the real Transaction Processed callback: `amount_cents`
 * as a STRING, ids as numbers, flags as booleans.
 */
function transaction(): PaymobTransactionObject {
  return {
    amount_cents: '25000',
    created_at: '2026-11-01T12:00:00.000Z',
    currency: 832,
    error_occured: false,
    has_parent_transaction: false,
    id: 12345678,
    integration_id: 4405,
    is_3d_secure: false,
    is_auth: false,
    is_capture: true,
    is_refunded: false,
    is_standalone_payment: false,
    is_voided: false,
    order: { id: 9876543, merchant_order_id: 'pay-row-id' },
    owner: 3093460,
    pending: false,
    source_data: { pan: PAN, sub_type: 'visa', type: 'Card' },
    success: true,
  };
}

/**
 * The signed string written out by hand, value by value, in the documented
 * order. Deliberately NOT produced by walking PAYMOB_HMAC_FIELDS: a test that
 * derived the order from the same constant as the code would keep passing if the
 * order were wrong, and a wrong order fails every single payment silently.
 */
const SIGNED_VALUES = [
  '25000', // amount_cents
  '2026-11-01T12:00:00.000Z', // created_at
  '832', // currency
  'false', // error_occured
  'false', // has_parent_transaction
  '12345678', // id
  '4405', // integration_id
  'false', // is_3d_secure
  'false', // is_auth
  'true', // is_capture
  'false', // is_refunded
  'false', // is_standalone_payment
  'false', // is_voided
  '9876543', // order.id
  '3093460', // owner
  'false', // pending
  PAN, // source_data.pan
  'visa', // source_data.sub_type
  'Card', // source_data.type
  'true', // success
];

function sign(values: string[], secret = SECRET): string {
  return createHmac('sha512', secret).update(values.join('')).digest('hex');
}

describe('PaymobHmacService', () => {
  const service = serviceFor(SECRET);

  it('signs the concatenated obj field values, not the request body', () => {
    const obj = transaction();
    expect(PAYMOB_HMAC_FIELDS).toHaveLength(SIGNED_VALUES.length);
    expect(service.verify(obj, sign(SIGNED_VALUES)).valid).toBe(true);

    // A signature over the serialized body is what the old implementation needed;
    // it must not validate now that the protocol is field-value concatenation.
    const bodySignature = createHmac('sha512', SECRET)
      .update(JSON.stringify(obj))
      .digest('hex');
    expect(service.verify(obj, bodySignature)).toMatchObject({
      valid: false,
      reason: 'MISMATCH',
    });
  });

  it('is sensitive to the documented field ORDER', () => {
    const swapped = [...SIGNED_VALUES];
    [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
    const result = service.verify(transaction(), sign(swapped));
    expect(result.valid).toBe(false);
  });

  it('accepts an uppercase signature and rejects a truncated one', () => {
    const obj = transaction();
    const hex = sign(SIGNED_VALUES);
    expect(service.verify(obj, hex.toUpperCase()).valid).toBe(true);
    expect(service.verify(obj, hex.slice(0, 64)).valid).toBe(false);
    expect(service.verify(obj, 'not-hex-at-all').valid).toBe(false);
  });

  it('rejects a tampered value', () => {
    const obj = transaction();
    const hex = sign(SIGNED_VALUES);
    obj.amount_cents = '1';
    expect(service.verify(obj, hex)).toMatchObject({ valid: false, reason: 'MISMATCH' });
  });

  it('rejects a delivery signed with another secret', () => {
    expect(service.verify(transaction(), sign(SIGNED_VALUES, 'other-secret')).valid).toBe(
      false,
    );
  });

  it('reads the signature from the query parameter, never from the payload', () => {
    const obj = transaction() as PaymobTransactionObject & { hmac?: string };
    obj.hmac = sign(SIGNED_VALUES);
    // The attacker-controlled body carries its own "hmac"; the real signature is
    // absent, so the delivery has to be refused.
    expect(service.verify(obj, undefined)).toMatchObject({
      valid: false,
      reason: 'NO_SIGNATURE',
    });
  });

  it('rejects a delivery without a transaction object', () => {
    expect(service.verify(undefined, sign(SIGNED_VALUES))).toMatchObject({
      valid: false,
      reason: 'NO_TRANSACTION_OBJECT',
    });
  });

  it('rejects everything while the secret is unconfigured', () => {
    const unconfigured = serviceFor('');
    expect(unconfigured.isConfigured()).toBe(false);
    expect(unconfigured.verify(transaction(), sign(SIGNED_VALUES))).toMatchObject({
      valid: false,
      reason: 'SECRET_NOT_CONFIGURED',
    });
  });

  describe('absent / null fields', () => {
    // Paymob does not document whether a null field is written as "null" or as
    // nothing at all, and the language defaults differ, so both are attempted.
    function cardless(): PaymobTransactionObject {
      const obj = transaction();
      delete obj.source_data;
      return obj;
    }

    const cardlessValues = SIGNED_VALUES.slice(0, 16).concat(['', '', '', 'true']);

    it('accepts the "null" spelling', () => {
      const withNulls = SIGNED_VALUES.slice(0, 16).concat(['null', 'null', 'null', 'true']);
      expect(service.verify(cardless(), sign(withNulls)).valid).toBe(true);
      expect(sign(withNulls)).not.toBe(sign(cardlessValues));
    });

    it('accepts the empty-string spelling', () => {
      expect(service.verify(cardless(), sign(cardlessValues)).valid).toBe(true);
    });

    it('treats a nested object in a signed slot as absent', () => {
      // A signed field that turns out to hold an object is not what this
      // integration was built against; reading it as "no value" rather than as
      // "[object Object]" is the safe side of that ambiguity.
      const obj = transaction();
      obj.source_data = { type: { deep: true } } as never;
      const values = SIGNED_VALUES.slice(0, 16).concat(['', '', '', 'true']);
      expect(service.verify(obj, sign(values)).valid).toBe(true);
    });
  });

  describe('mismatch diagnostics', () => {
    it('reports key NAMES only, in non-production', () => {
      const result = service.verify(transaction(), 'deadbeef');
      const diagnostics = result.diagnostics;
      expect(diagnostics).toBeDefined();
      if (!diagnostics) return;
      expect(diagnostics.present).toEqual(expect.arrayContaining([...PAYMOB_HMAC_FIELDS]));
      expect(diagnostics.absent).toEqual([]);
      // Nothing matched at all, so the failure is not about null spelling.
      expect(diagnostics.matchedAs).toBeNull();
      const text = JSON.stringify(diagnostics);
      expect(text).not.toContain(PAN);
      expect(text).not.toContain('25000');
      expect(text).not.toContain('deadbeef');
    });

    it('lists the fields it had to write as absent', () => {
      const obj = transaction();
      delete obj.source_data;
      const result = service.verify(obj, 'deadbeef');
      expect(result.diagnostics?.absent).toEqual([
        'source_data.pan',
        'source_data.sub_type',
        'source_data.type',
      ]);
      expect(result.diagnostics?.present).not.toContain('source_data.pan');
    });

    it('stays silent on a production log path', () => {
      const prod = serviceFor(SECRET, { nodeEnv: 'production', isProd: true });
      expect(prod.verify(transaction(), 'deadbeef').diagnostics).toBeUndefined();
    });

    it('does not leak diagnostics on a successful verification', () => {
      const obj = transaction();
      delete obj.owner;
      const values = [...SIGNED_VALUES];
      values[14] = 'null';
      const result = service.verify(obj, sign(values));
      expect(result).toEqual({ valid: true });
    });
  });
});
