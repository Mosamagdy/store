/**
 * QA-0050 / QA-0073: storefront must map server cents → display pounds (no client coupon math).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, 'server-pricing.ts'), 'utf8');

assert.match(src, /subtotalCents/, 'must read server subtotalCents');
assert.match(src, /shippingCents/, 'must read server shippingCents');
assert.match(src, /totalCents/, 'must read server totalCents');
assert.doesNotMatch(src, /VITA20|ELIXIR20|WELCOME10|EXIR50/, 'no hard-coded coupon literals');
assert.doesNotMatch(src, /discountPercent/, 'no client percent discount math');

const cartPage = readFileSync(
  join(here, '../../app/(store)/cart/page.tsx'),
  'utf8',
);
assert.doesNotMatch(
  cartPage,
  /VITA20|ELIXIR20|WELCOME10|EXIR50/,
  'cart page must not advertise hard-coded coupons',
);
assert.doesNotMatch(
  cartPage,
  /setDiscountPercent|couponDiscountAmount\s*=\s*\(subtotal/,
  'cart page must not invent coupon discounts',
);
assert.match(cartPage, /serverPricing|pricing\.|applyCoupon/, 'cart must use server/API coupon path');

const checkoutPage = readFileSync(
  join(here, '../../app/(store)/checkout/page.tsx'),
  'utf8',
);
assert.match(checkoutPage, /checkoutService\.preview/, 'checkout must call /checkout/preview');
assert.doesNotMatch(
  checkoutPage,
  /subtotal \+ shippingFee|isFreeShipping/,
  'checkout must not compute totals from local shipping rules',
);

console.log('QA-0050/0073 server-pricing + cart/checkout guards: OK');
