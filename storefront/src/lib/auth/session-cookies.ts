import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';
import { ACCESS_COOKIE, REFRESH_COOKIE, LEGACY_AUTH_COOKIES } from '@/lib/auth/cookie-names';

export { ACCESS_COOKIE, REFRESH_COOKIE, LEGACY_AUTH_COOKIES };

const SEVEN_DAYS = 7 * 24 * 60 * 60;
const THIRTY_DAYS = 30 * 24 * 60 * 60;

function cookieBase(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge,
  };
}

export function setAuthCookies(
  res: NextResponse,
  tokens: { accessToken: string; refreshToken: string }
): void {
  res.cookies.set(ACCESS_COOKIE, tokens.accessToken, cookieBase(SEVEN_DAYS));
  res.cookies.set(REFRESH_COOKIE, tokens.refreshToken, cookieBase(THIRTY_DAYS));
}

export function clearAuthCookies(res: NextResponse): void {
  res.cookies.set(ACCESS_COOKIE, '', { ...cookieBase(0), maxAge: 0 });
  res.cookies.set(REFRESH_COOKIE, '', { ...cookieBase(0), maxAge: 0 });
}

export async function getServerAccessToken(): Promise<string | null> {
  const jar = await cookies();
  return jar.get(ACCESS_COOKIE)?.value ?? null;
}

export async function getServerRefreshToken(): Promise<string | null> {
  const jar = await cookies();
  return jar.get(REFRESH_COOKIE)?.value ?? null;
}

export function clearLegacyAuthCookies(res: NextResponse): void {
  for (const name of LEGACY_AUTH_COOKIES) {
    res.cookies.set(name, '', { path: '/', maxAge: 0 });
  }
}