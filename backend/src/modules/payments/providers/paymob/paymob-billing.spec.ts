import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../../common/exceptions/app.exception.js';
import { ErrorCodes } from '../../../../common/exceptions/error-codes.js';
import { buildBillingData, type BillingSource } from './paymob-billing.js';

const ADDRESS = {
  governorate: 'Cairo',
  city: 'Nasr City',
  street: 'Rabia El-Adawiya',
  building: '12',
  landmark: 'near the metro',
};

function source(overrides: Partial<BillingSource> = {}): BillingSource {
  return {
    receiverName: 'Ahmed Hassan',
    email: 'buyer@example.com',
    phone: '01012345678',
    address: ADDRESS,
    ...overrides,
  };
}

describe('buildBillingData', () => {
  it('splits a two-part receiver name', () => {
    const data = buildBillingData(source({ receiverName: 'Ahmed Hassan' }));
    expect(data.first_name).toBe('Ahmed');
    expect(data.last_name).toBe('Hassan');
  });

  it('sends "NA" for the last name of a single-word buyer', () => {
    // Paymob requires both parts; the real first name is never replaced.
    const data = buildBillingData(source({ receiverName: 'Ahmed' }));
    expect(data.first_name).toBe('Ahmed');
    expect(data.last_name).toBe('NA');
  });

  it('keeps extra words in the last name instead of dropping them', () => {
    const data = buildBillingData(source({ receiverName: '  Mohamed Ahmed Ali   ' }));
    expect(data.first_name).toBe('Mohamed');
    expect(data.last_name).toBe('Ahmed Ali');
  });

  it('truncates to the gateway field limits rather than failing the payment', () => {
    const data = buildBillingData(source({ receiverName: 'A'.repeat(30) + ' ' + 'B'.repeat(80) }));
    expect(data.first_name).toHaveLength(30);
    expect(data.last_name).toHaveLength(50);
  });

  it('maps the address snapshot and leaves the optional lines empty', () => {
    const data = buildBillingData(source());
    expect(data).toMatchObject({
      street: 'Rabia El-Adawiya',
      building: '12',
      city: 'Nasr City',
      state: 'Cairo',
      apartment: '',
      floor: '',
    });
    // Paymob's own worked example uses the three-letter code, not "EG".
    expect(data.country).toBe('EGY');
  });

  it('tolerates a missing or partial address snapshot', () => {
    expect(buildBillingData(source({ address: null }))).toMatchObject({
      street: '',
      city: '',
      state: '',
      country: 'EGY',
    });
    const partial = buildBillingData(source({ address: { city: 42, street: ' Main ' } }));
    expect(partial.street).toBe('Main');
    expect(partial.city).toBe('');
  });

  describe('phone handling', () => {
    it('normalises every accepted Egyptian format', () => {
      for (const raw of ['01012345678', '+201012345678', '00201012345678', '201012345678']) {
        expect(buildBillingData(source({ phone: raw })).phone_number).toBe('+201012345678');
      }
      expect(
        buildBillingData(source({ phone: '+20 101-234 5678' })).phone_number,
      ).toBe('+201012345678');
    });

    it('validates numbers that are already in +20 form instead of trusting the prefix', () => {
      for (const bad of ['+2012345', '+2010123456789', '+209999999999', '+20 0000 00000']) {
        const err = ((): unknown => {
          try {
            return buildBillingData(source({ phone: bad }));
          } catch (thrown) {
            return thrown;
          }
        })();
        expect(err).toBeInstanceOf(AppException);
        expect((err as AppException).code).toBe(ErrorCodes.BAD_REQUEST);
      }
    });

    it('refuses an absent or non-mobile number', () => {
      expect(() => buildBillingData(source({ phone: '' }))).toThrow(/phone number/);
      expect(() => buildBillingData(source({ phone: undefined }))).toThrow(
        /phone number/,
      );
      // A landline has no valid mobile prefix.
      expect(() => buildBillingData(source({ phone: '0223456789' }))).toThrow(
        /phone number/,
      );
    });
  });

  describe('mandatory fields', () => {
    it.each([
      [{ receiverName: '   ' }, 'receiver name'],
      [{ email: '' }, 'email address'],
      [{ email: null }, 'email address'],
      [{ phone: 'nope' }, 'phone number'],
    ])('refuses with 400 and names the field: %p', (overrides, expected) => {
      let thrown: AppException | undefined;
      try {
        buildBillingData(source(overrides as Partial<BillingSource>));
      } catch (err) {
        thrown = err as AppException;
      }
      expect(thrown).toBeInstanceOf(AppException);
      expect(thrown?.code).toBe(ErrorCodes.BAD_REQUEST);
      expect(thrown?.getStatus()).toBe(HttpStatus.BAD_REQUEST);
      expect(thrown?.message).toContain(expected);
    });

    it('never invents a placeholder buyer', () => {
      // "NA" is allowed only in the surname, which has no other representation.
      const data = buildBillingData(source());
      expect(data.email).toBe('buyer@example.com');
      expect(data.first_name).not.toBe('NA');
    });
  });
});
