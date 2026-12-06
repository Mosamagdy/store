import { AuthUser } from '@/types';
import { LEGACY_AUTH_COOKIES } from '@/lib/auth/cookie-names';

/** Client-side cleanup of legacy JS-readable auth cookies (BFF uses httpOnly sf_*). */
export function clearLegacyClientAuthCookies(): void {
  if (typeof document === 'undefined') return;
  for (const name of LEGACY_AUTH_COOKIES) {
    document.cookie = `${name}=; path=/; max-age=0; SameSite=Lax`;
  }
}

export function saveAuthSession(_session: { user: AuthUser }): void {
  void _session;
  clearLegacyClientAuthCookies();
}

export function getAuthSession(): {
  accessToken: string | null;
  refreshToken: string | null;
  user: AuthUser | null;
  isValid: boolean;
} {
  return { accessToken: null, refreshToken: null, user: null, isValid: false };
}

export function getAuthToken(): string | null {
  return null;
}

export function clearAuthSession(): void {
  clearLegacyClientAuthCookies();
}

export const SEVEN_DAYS_SECONDS = 604800;