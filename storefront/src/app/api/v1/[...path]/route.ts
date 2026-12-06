import { NextRequest, NextResponse } from 'next/server';
import { getApiUrl, getBackendBaseUrl } from '@/lib/api-config';
import { ACCESS_COOKIE, REFRESH_COOKIE } from '@/lib/auth/cookie-names';

/** Only these request headers may be forwarded to the API (QA-0012). */
const FORWARD_REQUEST_HEADERS = new Set([
  'accept',
  'accept-language',
  'content-type',
  'idempotency-key',
  'x-cart-token',
  'x-request-id',
  'x-requested-with',
  'x-csrf',
]);

function rejectUnsafePath(segments: string[]): string | null {
  if (segments.length === 0) return 'Empty path';
  for (const raw of segments) {
    let decoded = raw;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      return 'Malformed path segment';
    }
    if (
      decoded === '..' ||
      decoded === '.' ||
      decoded.includes('..') ||
      decoded.includes('/') ||
      decoded.includes('\\') ||
      decoded.includes('\0')
    ) {
      return 'Path traversal rejected';
    }
  }
  return null;
}

function assertTargetOrigin(target: string): boolean {
  try {
    const allowed = new URL(getBackendBaseUrl()).origin;
    return new URL(target).origin === allowed;
  } catch {
    return false;
  }
}

function assertStorefrontOrigin(req: NextRequest): string | null {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return null;
  const origin = req.headers.get('origin');
  const referer = req.headers.get('referer');
  const allowed = req.nextUrl.origin;
  const candidate = origin || (referer ? (() => {
    try {
      return new URL(referer).origin;
    } catch {
      return null;
    }
  })() : null);
  if (!candidate) {
    // Browsers send Origin on cross-site XHR; require it (or Referer) for cookie-auth mutations.
    return 'Origin required';
  }
  try {
    if (new URL(candidate).origin !== allowed) return 'Forbidden origin';
  } catch {
    return 'Forbidden origin';
  }
  return null;
}

async function proxy(req: NextRequest, pathSegments: string[]): Promise<NextResponse> {
  const bad = rejectUnsafePath(pathSegments);
  if (bad) {
    return NextResponse.json({ message: bad }, { status: 400 });
  }

  const originBad = assertStorefrontOrigin(req);
  if (originBad) {
    return NextResponse.json({ message: originBad }, { status: 403 });
  }

  const subPath = pathSegments.map((s) => encodeURIComponent(decodeURIComponent(s))).join('/');
  const search = req.nextUrl.search;
  const target = getApiUrl(`/${subPath}${search}`);

  if (!assertTargetOrigin(target)) {
    return NextResponse.json({ message: 'Proxy target rejected' }, { status: 400 });
  }

  const headers = new Headers();
  req.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (FORWARD_REQUEST_HEADERS.has(lower)) {
      headers.set(key, value);
    }
  });

  const access = req.cookies.get(ACCESS_COOKIE)?.value;
  const refresh = req.cookies.get(REFRESH_COOKIE)?.value;
  if (access) {
    headers.set('Authorization', `Bearer ${access}`);
  }

  // Anonymous session probe: do not forward GET /me without cookies (avoids a
  // noisy upstream 401 in the browser console for every guest page load).
  if (
    req.method.toUpperCase() === 'GET' &&
    pathSegments.length === 1 &&
    pathSegments[0] === 'me' &&
    !access &&
    !refresh
  ) {
    return NextResponse.json({ data: null, meta: null }, { status: 200 });
  }

  const init: RequestInit = {
    method: req.method,
    headers,
    body: req.method !== 'GET' && req.method !== 'HEAD' ? await req.text() : undefined,
    cache: 'no-store',
    redirect: 'manual',
  };

  let upstream: Response;
  try {
    upstream = await fetch(target, init);
  } catch {
    return NextResponse.json({ message: 'Upstream API unreachable' }, { status: 502 });
  }

  const resHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (
      lower === 'connection' ||
      lower === 'transfer-encoding' ||
      lower === 'content-encoding' ||
      lower === 'keep-alive'
    ) {
      return;
    }
    resHeaders.set(key, value);
  });

  const body = await upstream.arrayBuffer();
  return new NextResponse(body, { status: upstream.status, headers: resHeaders });
}

type RouteCtx = { params: Promise<{ path: string[] }> };

export async function GET(req: NextRequest, ctx: RouteCtx) {
  const { path } = await ctx.params;
  return proxy(req, path);
}
export async function POST(req: NextRequest, ctx: RouteCtx) {
  const { path } = await ctx.params;
  return proxy(req, path);
}
export async function PATCH(req: NextRequest, ctx: RouteCtx) {
  const { path } = await ctx.params;
  return proxy(req, path);
}
export async function PUT(req: NextRequest, ctx: RouteCtx) {
  const { path } = await ctx.params;
  return proxy(req, path);
}
export async function DELETE(req: NextRequest, ctx: RouteCtx) {
  const { path } = await ctx.params;
  return proxy(req, path);
}
