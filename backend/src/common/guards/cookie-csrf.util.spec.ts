import type { Request } from 'express';
import {
  hasCsrfCustomHeader,
  isOriginAllowed,
  requestOrigin,
} from './cookie-csrf.util.js';

function req(headers: Record<string, string>): Request {
  return { headers } as unknown as Request;
}

describe('cookie-csrf.util (QA-0038)', () => {
  it('requires a custom CSRF header', () => {
    expect(hasCsrfCustomHeader(req({}))).toBe(false);
    expect(hasCsrfCustomHeader(req({ 'x-requested-with': 'XMLHttpRequest' }))).toBe(true);
    expect(hasCsrfCustomHeader(req({ 'x-csrf': '1' }))).toBe(true);
  });

  it('reads Origin then Referer', () => {
    expect(requestOrigin(req({ origin: 'https://shop.example' }))).toBe('https://shop.example');
    expect(requestOrigin(req({ referer: 'https://shop.example/cart' }))).toBe(
      'https://shop.example',
    );
  });

  it('allowlists origins', () => {
    expect(
      isOriginAllowed('https://shop.example', ['https://shop.example', 'https://admin.example']),
    ).toBe(true);
    expect(isOriginAllowed('https://evil.example', ['https://shop.example'])).toBe(false);
    expect(isOriginAllowed(null, ['https://shop.example'])).toBe(false);
  });
});
