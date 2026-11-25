import { joinUrl, withQuery } from './url.util.js';

describe('joinUrl', () => {
  it('joins with exactly one separator regardless of written slashes', () => {
    const expected = 'https://shop.test/api/v1/payments/paymob/webhook';
    expect(joinUrl('https://shop.test', 'api/v1', 'payments/paymob/webhook')).toBe(
      expected,
    );
    expect(
      joinUrl('https://shop.test/', '/api/v1/', '/payments/paymob/webhook'),
    ).toBe(expected);
    expect(
      joinUrl('https://shop.test///', 'api/v1', 'payments', 'paymob', 'webhook'),
    ).toBe(expected);
  });

  it('drops empty segments instead of leaving holes in the path', () => {
    // API_PREFIX is optional, so a real configuration can hand it over empty.
    expect(joinUrl('https://shop.test/', '', 'payments/paymob/webhook')).toBe(
      'https://shop.test/payments/paymob/webhook',
    );
  });

  it('returns the base untouched when there is nothing to append', () => {
    expect(joinUrl('https://shop.test/')).toBe('https://shop.test');
    expect(joinUrl('https://shop.test', '')).toBe('https://shop.test');
  });

  it('never mangles the protocol separator', () => {
    expect(joinUrl('https://shop.test', 'a')).toBe('https://shop.test/a');
    expect(joinUrl('http://localhost:3000', 'v1', 'x')).toBe(
      'http://localhost:3000/v1/x',
    );
  });
});

describe('withQuery', () => {
  it('appends a query string with encoding', () => {
    expect(withQuery('https://x.test/checkout', { a: '1 2', b: 3 })).toBe(
      'https://x.test/checkout?a=1+2&b=3',
    );
  });

  it('preserves parameters already present on the base', () => {
    expect(withQuery('https://x.test/c?token=abc', { b: '2' })).toBe(
      'https://x.test/c?token=abc&b=2',
    );
  });

  it('skips undefined values and returns the url untouched when nothing remains', () => {
    expect(withQuery('https://x.test/c', { a: undefined })).toBe('https://x.test/c');
    expect(withQuery('https://x.test/c', {})).toBe('https://x.test/c');
  });
});
