import { NextRequest, NextResponse } from 'next/server';

/**
 * QA-0038: cookie-authenticated BFF mutations require a custom header and a
 * same-site Origin/Referer when those headers are present.
 */
export function assertCsrf(req: NextRequest): NextResponse | null {
  const requestedWith = req.headers.get('x-requested-with');
  const csrf = req.headers.get('x-csrf');
  if (requestedWith !== 'XMLHttpRequest' && csrf !== '1') {
    return NextResponse.json(
      { message: 'Missing CSRF header (X-Requested-With or X-CSRF)' },
      { status: 403 },
    );
  }

  const origin = req.headers.get('origin');
  const referer = req.headers.get('referer');
  if (!origin && !referer) {
    // Non-browser clients with the custom header are allowed.
    return null;
  }

  const allowed = new Set<string>();
  try {
    allowed.add(req.nextUrl.origin);
  } catch {
    /* ignore */
  }
  const site = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (site) {
    try {
      allowed.add(new URL(site).origin);
    } catch {
      /* ignore */
    }
  }

  const candidate = origin || (referer ? safeOrigin(referer) : null);
  if (candidate && !allowed.has(candidate)) {
    return NextResponse.json({ message: 'Origin not allowed' }, { status: 403 });
  }
  return null;
}

function safeOrigin(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}
