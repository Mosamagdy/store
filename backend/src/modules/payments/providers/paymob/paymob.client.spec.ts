import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../../common/exceptions/app.exception.js';
import { ErrorCodes } from '../../../../common/exceptions/error-codes.js';
import { PaymobClient } from './paymob.client.js';
import type { PaymobIntentionRequest } from './paymob.types.js';

const SECRET = 'secret-key-value';

function configFor(values: Record<string, unknown>): Record<string, unknown> {
  return {
    'paymob.baseUrl': 'https://accept.paymob.com',
    'paymob.secretKey': SECRET,
    'paymob.publicKey': 'public-key-value',
    'paymob.integrationIds': [4405],
    ...values,
  };
}

function clientFor(values: Record<string, unknown> = {}): PaymobClient {
  const config = configFor(values);
  return new PaymobClient({ get: (key: string) => config[key] } as never);
}

const BODY: PaymobIntentionRequest = {
  amount: 25000,
  currency: 'EGP',
  payment_methods: [4405],
  billing_data: {
    first_name: 'Ahmed',
    last_name: 'Hassan',
    email: 'buyer@example.com',
    phone_number: '+201012345678',
    apartment: '',
    street: 'Main',
    building: '12',
    floor: '',
    city: 'Cairo',
    state: 'Cairo',
    country: 'EGY',
  },
  special_reference: 'pay-row-id',
  extras: {},
  notification_url: 'https://shop.example/api/v1/payments/paymob/webhook',
  redirection_url: 'https://shop.example/payment/result',
};

function jsonResponse(status: number, payload: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  };
}

describe('PaymobClient', () => {
  let fetchMock: jest.Mock;
  const originalFetch = global.fetch;

  beforeEach(() => {
    fetchMock = jest.fn();
    global.fetch = fetchMock as never;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('posts the intention to the documented endpoint with the secret key header', async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, { id: 'pi_test_1' }));
    await clientFor().createIntention(BODY);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    // The trailing slash is part of the endpoint.
    expect(url).toBe('https://accept.paymob.com/v1/intention/');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Token ${SECRET}`,
    );
    expect(JSON.parse(init.body as string)).toMatchObject({
      amount: 25000,
      special_reference: 'pay-row-id',
    });
    expect(init.signal).toBeDefined();
  });

  it('returns the intention payload untouched', async () => {
    const payload = {
      id: 'pi_test_1',
      intention_order_id: 'io_test_1',
      client_secret: 'egy_csk_test_1',
    };
    fetchMock.mockResolvedValue(jsonResponse(200, payload));
    await expect(clientFor().createIntention(BODY)).resolves.toEqual(payload);
  });

  describe('failure mapping', () => {
    it('maps a 4xx to 502: the request was ours to get right', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(400, {
          // Paymob echoes the rejected values, which include customer PII.
          detail: 'billing_data.phone_number is invalid: +201012345678',
        }),
      );
      const err = await clientFor()
        .createIntention(BODY)
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(AppException);
      expect((err as AppException).code).toBe(ErrorCodes.PAYMENT_PROVIDER_UNAVAILABLE);
      expect((err as AppException).getStatus()).toBe(HttpStatus.BAD_GATEWAY);
      // The provider's text stays in the server log, never in the client answer.
      expect((err as AppException).message).not.toContain('+201012345678');
    });

    it('maps a 5xx to 503 so the caller knows a retry can work', async () => {
      fetchMock.mockResolvedValue(jsonResponse(503, { detail: 'down' }));
      const err = await clientFor()
        .createIntention(BODY)
        .catch((e: unknown) => e);
      expect((err as AppException).getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE);
    });

    it('maps a transport failure to 503', async () => {
      fetchMock.mockRejectedValue(new Error('socket hang up'));
      const err = await clientFor()
        .createIntention(BODY)
        .catch((e: unknown) => e);
      expect((err as AppException).getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE);
      expect((err as AppException).message).toBe('Payment provider is unreachable');
    });

    it('refuses a 200 whose body cannot be read', async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => {
          throw new Error('not json');
        },
      });
      const err = await clientFor()
        .createIntention(BODY)
        .catch((e: unknown) => e);
      expect((err as AppException).getStatus()).toBe(HttpStatus.BAD_GATEWAY);
    });

    it('refuses a 200 that carries no intention id', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { detail: 'created' }));
      const err = await clientFor()
        .createIntention(BODY)
        .catch((e: unknown) => e);
      expect((err as AppException).getStatus()).toBe(HttpStatus.BAD_GATEWAY);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('never calls the gateway without a secret key', async () => {
      const err = await clientFor({ 'paymob.secretKey': '' })
        .createIntention(BODY)
        .catch((e: unknown) => e);
      expect((err as AppException).getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('isConfigured', () => {
    it('requires the secret key, the public key and at least one integration', () => {
      expect(clientFor().isConfigured()).toBe(true);
      expect(clientFor({ 'paymob.secretKey': '' }).isConfigured()).toBe(false);
      expect(clientFor({ 'paymob.publicKey': '' }).isConfigured()).toBe(false);
      expect(clientFor({ 'paymob.integrationIds': [] }).isConfigured()).toBe(false);
      expect(clientFor({ 'paymob.integrationIds': undefined }).isConfigured()).toBe(
        false,
      );
    });

    it('exposes the browser-side values, never the secret', () => {
      const client = clientFor();
      expect(client.publicKey).toBe('public-key-value');
      expect(client.integrationIds).toEqual([4405]);
    });
  });
});
