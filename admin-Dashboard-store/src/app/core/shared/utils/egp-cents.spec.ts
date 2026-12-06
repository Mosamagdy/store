import { centsToEgp, egpToCents } from './egp-cents';

describe('egpToCents / centsToEgp (QA-0072)', () => {
  it('rounds half-up so fractional EGP never yields non-integer cents', () => {
    expect(egpToCents(10.005)).toBe(1001);
    expect(egpToCents(19.999)).toBe(2000);
    expect(egpToCents(0.1 + 0.2)).toBe(30);
  });

  it('round-trips whole piastres', () => {
    expect(centsToEgp(egpToCents(150.5))).toBe(150.5);
    expect(egpToCents(centsToEgp(12345))).toBe(12345);
  });
});
