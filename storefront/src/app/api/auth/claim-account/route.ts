import { NextRequest, NextResponse } from 'next/server';
import { getApiUrl } from '@/lib/api-config';
import { assertCsrf } from '@/lib/auth/csrf';
import { clearLegacyAuthCookies, setAuthCookies } from '@/lib/auth/session-cookies';
import type { AuthResult } from '@/types';

/**
 * QA-0002 / QA-0025: claim-account must go through the BFF so tokens land in
 * httpOnly sf_at / sf_rt cookies and never reach browser JS.
 */
export async function POST(req: NextRequest) {
  const csrf = assertCsrf(req);
  if (csrf) return csrf;

  const body = await req.text();
  const upstream = await fetch(getApiUrl('/auth/claim-account'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body,
  });

  const json = await upstream.json().catch(() => ({}));
  if (!upstream.ok) {
    return NextResponse.json(json, { status: upstream.status });
  }

  const envelope = json as { data?: AuthResult } & AuthResult;
  const auth = envelope.data ?? envelope;
  if (!auth?.tokens?.accessToken || !auth?.user) {
    return NextResponse.json({ message: 'Invalid auth response' }, { status: 502 });
  }

  const res = NextResponse.json({ user: auth.user });
  setAuthCookies(res, auth.tokens);
  clearLegacyAuthCookies(res);
  return res;
}
