/** Egyptian phone normalization: 01012345678 / +201012345678 / 002010... → +201012345678 */

const EGY_PREFIXES = ['10', '11', '12', '15'];

export function normalizePhoneEg(raw: string): string | null {
  if (!raw) return null;
  let digits = raw.replace(/[\s\-()]/g, '');
  if (digits.startsWith('00')) digits = `+${digits.slice(2)}`;
  if (digits.startsWith('+20')) digits = digits.slice(3);
  else if (digits.startsWith('20') && digits.length === 12) digits = digits.slice(2);
  else if (digits.startsWith('0')) digits = digits.slice(1);

  if (digits.length !== 10) return null;
  if (!EGY_PREFIXES.some((p) => digits.startsWith(p))) return null;
  if (!/^\d+$/.test(digits)) return null;
  return `+20${digits}`;
}

export function isValidPhoneEg(raw: string): boolean {
  return normalizePhoneEg(raw) !== null;
}
