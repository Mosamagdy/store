import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../../common/exceptions/app.exception.js';
import { ErrorCodes } from '../../../../common/exceptions/error-codes.js';
import type { StartPaymentInput } from '../payment-provider.interface.js';
import { PaymobProvider } from './paymob.provider.js';
import type { PaymobIntentionRequest } from './paymob.types.js';

const PAYMENT_ID = '3f2504e0-4f89-11d3-9a0c-0305e82c1234';
const ORDER_ID = '9b2cf1d4-7a55-4e0b-8d16-2c0f1a7b4e11';

function input(overrides: Partial<StartPaymentInput> = {}): StartPaymentInput {
  return {
    paymentId: PAYMENT_ID,
    orderId: ORDER_ID,
    orderNumber: 'EX-00001',
    amountCents: 25000,
    currency: 'EGP',
    billing: {
      receiverName: 'Ahmed Hassan',
      email: 'buyer@example.com',
      phone: '01012345678',
      address: { governorate: 'Cairo', city: 'Nasr City', street: 'Main', building: '12' },
    },
    expiresInSeconds: 900,
    ...overrides,
  };
}

describe('PaymobProvider', () => {
  let client: {
    isConfigured: jest.Mock;
    publicKey: string;
    integrationIds: number[];
    createIntention: jest.Mock;
  };
  let config: Record<string, unknown>;
  let provider: PaymobProvider;

  beforeEach(() => {
    client = {
      isConfigured: jest.fn().mockReturnValue(true),
      publicKey: 'pub-key',
      integrationIds: [4405, 4407],
      createIntention: jest.fn().mockResolvedValue({
        id: 'pi_test_1',
        intention_order_id: 'io_test_1',
        client_secret: 'egy_csk_test_1',
      }),
    };
    config = {
      'paymob.baseUrl': 'https://accept.paymob.com',
      'app.appUrl': 'https://shop.example',
      'app.apiPrefix': 'api/v1',
      'app.frontendUrl': 'https://shop.example',
    };
    provider = new PaymobProvider(
      client as never,
      { get: (key: string) => config[key] } as never,
    );
  });

  /** The body of the MOST RECENT call handed to the HTTP layer. */
  function sent(): PaymobIntentionRequest {
    const calls = client.createIntention.mock.calls;
    return calls[calls.length - 1][0] as PaymobIntentionRequest;
  }

  it('builds one intention call with our amount and both integrations', async () => {
    await provider.startPayment(input());
    expect(client.createIntention).toHaveBeenCalledTimes(1);
    const body = sent();
    expect(body).toMatchObject({
      amount: 25000,
      currency: 'EGP',
      payment_methods: [4405, 4407],
      special_reference: PAYMENT_ID,
      extras: { paymentId: PAYMENT_ID, orderId: ORDER_ID },
    });
    expect(body.billing_data).toMatchObject({
      first_name: 'Ahmed',
      phone_number: '+201012345678',
    });
  });

  it('sends a single aggregated item line so the sum can never disagree', async () => {
    // `items` is optional, but when present the API answers 406 unless the lines
    // add up to `amount` exactly.
    await provider.startPayment(input({ amountCents: 39999 }));
    const body = sent();
    expect(body.items).toHaveLength(1);
    const sum = (body.items ?? []).reduce((total, item) => total + item.amount, 0);
    expect(sum).toBe(body.amount);
  });

  it('derives the callback and landing URLs slash-safely', async () => {
    await provider.startPayment(input());
    expect(sent().notification_url).toBe(
      'https://shop.example/api/v1/payments/paymob/webhook',
    );
    expect(sent().redirection_url).toBe('https://shop.example/payment/result');

    // The shape operators actually write in .env: trailing slash on the origin,
    // leading slash on the prefix.
    config['app.appUrl'] = 'https://shop.example/';
    config['app.apiPrefix'] = '/api/v1/';
    await provider.startPayment(input());
    expect(sent().notification_url).toBe(
      'https://shop.example/api/v1/payments/paymob/webhook',
    );
  });

  describe('expiration', () => {
    it('is clamped into the documented bounds', async () => {
      await provider.startPayment(input({ expiresInSeconds: 999_999_999 }));
      expect(sent().expiration).toBe(3_110_400);

      // A clock already past the order's expiry must not send 0 or a negative
      // value, which the gateway would take as an instantly dead checkout.
      await provider.startPayment(input({ expiresInSeconds: -50 }));
      expect(sent().expiration).toBe(60);
    });

    it('is omitted when the order has no expiry, leaving the gateway default', async () => {
      await provider.startPayment(input({ expiresInSeconds: null }));
      expect(sent()).not.toHaveProperty('expiration');
      await provider.startPayment(input({ expiresInSeconds: Number.NaN }));
      expect(sent()).not.toHaveProperty('expiration');
    });
  });

  it('returns the hosted checkout URL and both provider ids', async () => {
    const result = await provider.startPayment(input());
    expect(result).toEqual({
      provider: 'paymob',
      checkoutUrl:
        'https://accept.paymob.com/unifiedcheckout/?publicKey=pub-key&clientSecret=egy_csk_test_1',
      clientSecret: 'egy_csk_test_1',
      publicKey: 'pub-key',
      providerRef: 'pi_test_1',
      paymobOrderId: 'io_test_1',
    });
  });

  it('coerces a numeric Paymob order id to text', async () => {
    // Their own sample response answers `"intention_order_id": 399862108`, and
    // the callback carries the same value as `obj.order.id`; storing it as text
    // is what lets the two be compared.
    client.createIntention.mockResolvedValue({
      id: 'pi_test_2',
      intention_order_id: 399_862_108,
      client_secret: 'cs',
    });
    const result = await provider.startPayment(input());
    expect(result.paymobOrderId).toBe('399862108');
  });

  it('reports a missing Paymob order id as null rather than an empty string', async () => {
    client.createIntention.mockResolvedValue({
      id: 'pi_test_2',
      client_secret: 'cs',
    });
    const result = await provider.startPayment(input());
    expect(result.paymobOrderId).toBeNull();
  });

  describe('refusals before any gateway call', () => {
    it('refuses a currency the gateway does not support', async () => {
      const err = await provider.startPayment(input({ currency: 'USD' })).catch((e) => e);
      expect(err).toBeInstanceOf(AppException);
      expect((err as AppException).code).toBe(ErrorCodes.PAYMENT_PROVIDER_UNAVAILABLE);
      expect((err as AppException).getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE);
      expect(client.createIntention).not.toHaveBeenCalled();
    });

    it('refuses when no integration id is configured', async () => {
      client.integrationIds = [];
      const err = await provider.startPayment(input()).catch((e) => e);
      expect((err as AppException).getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE);
      expect((err as AppException).message).toContain('PAYMOB_INTEGRATION_ID');
      expect(client.createIntention).not.toHaveBeenCalled();
    });

    it('reports an intention without a client secret as a bad gateway', async () => {
      // Without it the checkout page cannot open, so nothing usable is returned.
      client.createIntention.mockResolvedValue({ id: 'pi_test_3' });
      const err = await provider.startPayment(input()).catch((e) => e);
      expect((err as AppException).getStatus()).toBe(HttpStatus.BAD_GATEWAY);
      expect((err as AppException).code).toBe(ErrorCodes.PAYMENT_PROVIDER_UNAVAILABLE);
    });

    it('passes an unusable billing block straight through as a 400', async () => {
      const err = await provider
        .startPayment(input({ billing: { ...input().billing, phone: '12345' } }))
        .catch((e) => e);
      expect((err as AppException).getStatus()).toBe(HttpStatus.BAD_REQUEST);
      expect(client.createIntention).not.toHaveBeenCalled();
    });
  });

  it('reflects the client configuration state', () => {
    expect(provider.isConfigured()).toBe(true);
    client.isConfigured.mockReturnValue(false);
    expect(provider.isConfigured()).toBe(false);
    expect(provider.name).toBe('paymob');
  });
});
