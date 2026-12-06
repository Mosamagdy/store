import { relativeTimeAr } from './relative-time';

describe('relativeTimeAr', () => {
  // Everything is measured against a pinned "now", so the suite never races the
  // wall clock.
  const now = Date.parse('2026-11-10T12:00:00.000Z');
  const ago = (ms: number): string => new Date(now - ms).toISOString();

  const MINUTE = 60_000;
  const HOUR = 60 * MINUTE;
  const DAY = 24 * HOUR;

  it('returns null for missing, unparseable, future and week-old stamps', () => {
    expect(relativeTimeAr(null, now)).toBeNull();
    expect(relativeTimeAr(undefined, now)).toBeNull();
    expect(relativeTimeAr('not-a-date', now)).toBeNull();
    expect(relativeTimeAr(ago(-5 * MINUTE), now)).toBeNull();
    expect(relativeTimeAr(ago(8 * DAY), now)).toBeNull();
  });

  it('calls anything under a minute "الآن"', () => {
    expect(relativeTimeAr(ago(40 * 1000), now)).toBe('الآن');
  });

  it('uses the Arabic singular, dual and plural for minutes', () => {
    expect(relativeTimeAr(ago(1 * MINUTE), now)).toBe('منذ دقيقة');
    expect(relativeTimeAr(ago(2 * MINUTE), now)).toBe('منذ دقيقتين');
    expect(relativeTimeAr(ago(7 * MINUTE), now)).toBe('منذ 7 دقائق');
    expect(relativeTimeAr(ago(35 * MINUTE), now)).toBe('منذ 35 دقيقة');
  });

  it('switches to hours, then days, at the natural boundaries', () => {
    expect(relativeTimeAr(ago(90 * MINUTE), now)).toBe('منذ ساعة');
    expect(relativeTimeAr(ago(2 * HOUR), now)).toBe('منذ ساعتين');
    expect(relativeTimeAr(ago(23 * HOUR), now)).toBe('منذ 23 ساعة');
    expect(relativeTimeAr(ago(26 * HOUR), now)).toBe('منذ يوم');
    expect(relativeTimeAr(ago(2 * DAY), now)).toBe('منذ يومين');
    expect(relativeTimeAr(ago(5 * DAY), now)).toBe('منذ 5 أيام');
  });

  it('truncates towards the smaller unit, never rounds up', () => {
    expect(relativeTimeAr(ago(59 * MINUTE + 59 * 1000), now)).toBe('منذ 59 دقيقة');
    expect(relativeTimeAr(ago(6 * DAY + 23 * HOUR), now)).toBe('منذ 6 أيام');
  });
});
