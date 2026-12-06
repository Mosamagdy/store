import { AuthUser } from '../models/interfaces/auth.interface';

/** User profile only — tokens never touch localStorage when cookie auth is on. */
const USER_KEY = 'adminUserProfile';

export function readStoredUser(): AuthUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(USER_KEY) ?? localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

export function writeStoredUser(user: AuthUser | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!user) {
      sessionStorage.removeItem(USER_KEY);
      localStorage.removeItem(USER_KEY);
      return;
    }
    const json = JSON.stringify(user);
    sessionStorage.setItem(USER_KEY, json);
    localStorage.removeItem(USER_KEY);
  } catch {
    /* quota / private mode */
  }
}

export function clearLegacyTokenStorage(): void {
  if (typeof window === 'undefined') return;
  const keys = [
    'accessToken',
    'refreshToken',
    'user',
    'userId',
    'userRole',
    'adminToken',
  ];
  for (const key of keys) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  }
}