import { paymentCreateThrottleKey, paymentStatusThrottleKey } from './throttle-keys.util.js';
import { isFailClosedKey } from './fail-closed-throttle-key.js';

function fakeContext(body: Record<string, unknown>, params: Record<string, string> = {}) {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ body, params }),
    }),
  } as never;
}

describe('payment throttle keys (QA-0031)', () => {
  it('scopes create by orderId and marks fail-closed', () => {
    const key = paymentCreateThrottleKey(
      fakeContext({ orderId: 'ord-1' }),
      '1.2.3.4',
      'default',
    );
    expect(isFailClosedKey(key)).toBe(true);
    const other = paymentCreateThrottleKey(
      fakeContext({ orderId: 'ord-2' }),
      '1.2.3.4',
      'default',
    );
    expect(key).not.toBe(other);
  });

  it('scopes status by path orderId and marks fail-closed', () => {
    const key = paymentStatusThrottleKey(
      fakeContext({}, { orderId: 'ord-1' }),
      '1.2.3.4',
      'default',
    );
    expect(isFailClosedKey(key)).toBe(true);
  });
});
