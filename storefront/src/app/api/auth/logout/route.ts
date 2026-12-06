import { NextRequest, NextResponse } from 'next/server';
import { getApiUrl } from '@/lib/api-config';
import { REFRESH_COOKIE } from '@/lib/auth/cookie-names';
import { assertCsrf } from '@/lib/auth/csrf';
import { clearAuthCookies, clearLegacyAuthCookies } from '@/lib/auth/session-cookies';

export async function POST(req: NextRequest) {
  const csrf = assertCsrf(req);
  if (csrf) return csrf;

  const refreshToken = req.cookies.get(REFRESH_COOKIE)?.value;

  if (refreshToken) {
    try {
      await fetch(getApiUrl('/auth/logout'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
    } catch {
      // best-effort revoke
    }
  }

  const res = NextResponse.json({ success: true });
  clearAuthCookies(res);
  clearLegacyAuthCookies(res);
  return res;
}