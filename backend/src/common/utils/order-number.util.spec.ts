import {
  formatOrderNumber,
  isOrderNumber,
  parseOrderNumber,
  randomOrderSuffix,
} from './order-number.util.js';

describe('order-number.util (QA-0040)', () => {
  it('keeps the internal sequence and appends a random public suffix', () => {
    const a = formatOrderNumber(42, 'A7K3');
    expect(a).toBe('EX-00042-A7K3');
    expect(parseOrderNumber(a)).toBe(42);
  });

  it('generates distinct suffixes across calls', () => {
    const set = new Set(Array.from({ length: 20 }, () => randomOrderSuffix(4)));
    expect(set.size).toBeGreaterThan(10);
  });

  it('accepts legacy sequential numbers and new public form', () => {
    expect(isOrderNumber('EX-00001')).toBe(true);
    expect(isOrderNumber('EX-00001-A7K3')).toBe(true);
    expect(isOrderNumber('not-an-order')).toBe(false);
    expect(parseOrderNumber('EX-00099')).toBe(99);
    expect(parseOrderNumber('EX-00099-ZZ99')).toBe(99);
  });
});
