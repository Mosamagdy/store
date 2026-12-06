/**
 * Relative time in Arabic, as one pure function.
 *
 * `TimeAgoPipe` used to be a generator stub returning `null`, and the header
 * printed the string 'منذ دقيقة' regardless of when anything last happened. This
 * takes the timestamp from the server and the "now" the caller is rendering
 * against, so nothing drifts and nothing is hardcoded: the bell recomputes on
 * every poll, and a test can pin the clock instead of waiting in real time.
 *
 * Returns `null` past a week, which is the caller's signal to show the absolute
 * date instead of pretending minutes still matter.
 */
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

/** 1 → دقيقة, 2 → دقيقتين, 3–10 → دقائق, 11+ → دقيقة. */
function plural(count: number, one: string, two: string, few: string, many: string): string {
  if (count === 1) return one;
  if (count === 2) return two;
  if (count >= 3 && count <= 10) return `${count} ${few}`;
  return `${count} ${many}`;
}

export function relativeTimeAr(iso: string | null | undefined, now: number): string | null {
  if (!iso) return null;
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return null;

  // A future stamp is a clock disagreement, not "0 minutes ago": render the
  // absolute date instead, which is what the caller does for `null`.
  const delta = now - then;
  if (delta < 0) return null;
  if (delta >= WEEK) return null;

  if (delta < MINUTE) return 'الآن';
  if (delta < HOUR) {
    return `منذ ${plural(Math.floor(delta / MINUTE), 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة')}`;
  }
  if (delta < DAY) {
    return `منذ ${plural(Math.floor(delta / HOUR), 'ساعة', 'ساعتين', 'ساعات', 'ساعة')}`;
  }
  return `منذ ${plural(Math.floor(delta / DAY), 'يوم', 'يومين', 'أيام', 'يوماً')}`;
}
