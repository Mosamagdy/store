import { NextRequest, NextResponse } from 'next/server';
import { getApiUrl } from '@/lib/api-config';
import { REFRESH_COOKIE } from '@/lib/auth/cookie-names';
import { assertCsrf } from '@/lib/auth/csrf';
import {
  clearAuthCookies,
  clearLegacyAuthCookies,
  setAuthCookies,
} from '@/lib/auth/session-cookies';
import type { AuthResult } from '@/types';

export async function POST(req: NextRequest) {
  const csrf = assertCsrf(req);
  if (csrf) return csrf;

  const refreshToken = req.cookies.get(REFRESH_COOKIE)?.value;
  if (!refreshToken) {
    // Guest / no session: return a quiet null user instead of 401 so anonymous
    // bootstrapping (AuthProvider → refresh after empty /me) does not spam the console.
    const res = NextResponse.json({ user: null, tokensRotated: false }, { status: 200 });
    clearAuthCookies(res);
    return res;
  }

  const upstream = await fetch(getApiUrl('/auth/refresh'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ refreshToken }),
  });

  const json = await upstream.json().catch(() => ({}));
  if (!upstream.ok) {
    const res = NextResponse.json(json, { status: upstream.status });
    if (upstream.status === 401) clearAuthCookies(res);
    return res;
  }

  const envelope = json as { data?: AuthResult } & AuthResult;
  const auth = envelope.data ?? envelope;
  if (!auth?.tokens?.accessToken) {
    return NextResponse.json({ message: 'Invalid refresh response' }, { status: 502 });
  }

  const res = NextResponse.json({
    user: auth.user ?? null,
    tokensRotated: true,
  });
  setAuthCookies(res, auth.tokens);
  clearLegacyAuthCookies(res);
  return res;
}