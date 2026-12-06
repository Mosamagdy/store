/**
 * QA-0050 / QA-0073: cart and checkout must not hard-code coupon/shipping money.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const cart = readFileSync(join(root, 'app/(store)/cart/page.tsx'), 'utf8');
const checkout = readFileSync(join(root, 'app/(store)/checkout/page.tsx'), 'utf8');

for (const code of ['VITA20', 'ELIXIR20', 'WELCOME10', 'EXIR50']) {
  assert.doesNotMatch(cart, new RegExp(code), `cart must not contain ${code}`);
  assert.doesNotMatch(checkout, new RegExp(code), `checkout must not contain ${code}`);
}

assert.doesNotMatch(cart, /discountPercent/, 'cart must not apply client % coupons');
assert.doesNotMatch(cart, /subtotal >= 500/, 'cart must not hard-code free-shipping threshold');
assert.match(cart, /pricing\.|serverPricing|applyCoupon/, 'cart should use server coupon/pricing path');

console.log('QA-0050/0073 no client coupon/shipping literals: OK');
