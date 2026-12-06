import type { Request } from 'express';

const CSRF_HEADERS = ['x-requested-with', 'x-csrf', 'x-csrf-token'] as const;

/**
 * QA-0038: cookie-authenticated mutating requests need a custom header PLUS
 * Origin/Referer on the allowlist (SameSite=lax alone is insufficient for
 * same-site subdomain attackers).
 */
export function hasCsrfCustomHeader(req: Request): boolean {
  for (const name of CSRF_HEADERS) {
    const value = req.headers[name];
    if (typeof value === 'string' && value.trim() !== '') return true;
  }
  return false;
}

export function requestOrigin(req: Request): string | null {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.trim()) {
    try {
      return new URL(origin).origin;
    } catch {
      return null;
    }
  }
  const referer = req.headers.referer;
  if (typeof referer === 'string' && referer.trim()) {
    try {
      return new URL(referer).origin;
    } catch {
      return null;
    }
  }
  return null;
}

export function isOriginAllowed(origin: string | null, allowlist: string[]): boolean {
  if (!origin) return false;
  const normalized = allowlist
    .map((o) => {
      try {
        return new URL(o).origin;
      } catch {
        return o.replace(/\/$/, '');
      }
    })
    .filter(Boolean);
  return normalized.includes(origin);
}
