/**
 * Date helpers pinned to Africa/Cairo for business-day boundaries,
 * so "today" means today in Egypt regardless of server TZ.
 */

const TZ = 'Africa/Cairo';

function isoDateInCairo(d: Date): string {
  // en-CA yields YYYY-MM-DD reliably for the target timezone.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

function addDaysCairo(days: number, base = new Date()): Date {
  const zoned = new Date(base.toLocaleString('en-US', { timeZone: TZ }));
  zoned.setDate(zoned.getDate() + days);
  return zoned;
}

/** Start (00:00:00 Cairo) of today or of the given offset in days. */
export function cairoStartOfDay(offsetDays = 0, base = new Date()): Date {
  const d = addDaysCairo(offsetDays, base);
  const dateStr = isoDateInCairo(d);
  // Interpret YYYY-MM-DDT00:00:00 as Cairo time by converting back to UTC.
  return fromCairoWallClock(`${dateStr}T00:00:00`);
}

export function cairoEndOfDay(offsetDays = 0, base = new Date()): Date {
  const d = addDaysCairo(offsetDays, base);
  const dateStr = isoDateInCairo(d);
  return fromCairoWallClock(`${dateStr}T23:59:59.999`);
}

/** Build a { from, to } range covering the last `days` full Cairo days including today. */
export function lastDaysRange(days: number): { from: Date; to: Date } {
  return { from: cairoStartOfDay(-(days - 1)), to: new Date() };
}

export function nowCairo(): Date {
  return new Date();
}

/**
 * Convert a wall-clock string in Cairo (UTC+2, no DST currently) to a UTC Date.
 * Egypt observes DST since 2023 (UTC+3 in summer), so we compute the offset
 * by comparing formatting of the same instant.
 */
function fromCairoWallClock(wall: string): Date {
  const asUtc = new Date(wall);
  const probe = new Date(asUtc.getTime());
  const localStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
    .format(probe)
    .replace(',', '')
    .replace(/(\d{2})\/(\d{2})\/(\d{4})/, '$3-$1-$2');
  const offsetMs = new Date(localStr.replace(' ', 'T') + 'Z').getTime() - probe.getTime();
  return new Date(asUtc.getTime() - offsetMs);
}
