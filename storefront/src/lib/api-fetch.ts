import { getApiUrl, getBffApiUrl } from '@/lib/api-config';
import { mocksAllowed } from '@/lib/api-config';

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: unknown;
  /** Seconds from Retry-After when present (R4-0002). */
  readonly retryAfter?: string;

  constructor(
    message: string,
    status: number,
    code?: string,
    details?: unknown,
    retryAfter?: string,
  ) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfter = retryAfter;
  }
}

export interface ApiFetchOptions extends RequestInit {
  /** @deprecated prefer tags + optional revalidate */
  revalidate?: number | false;
  tags?: string[];
  cartToken?: string | null;
  authToken?: string | null;
  idempotencyKey?: string | null;
  throwOnError?: boolean;
  /** When true, returns envelope meta alongside data (product detail status checks). */
  returnResponse?: boolean;
  /** Force direct backend URL (server-side). */
  serverDirect?: boolean;
}

async function resolveAccessToken(explicit?: string | null): Promise<string | null> {
  if (explicit !== undefined) return explicit;
  if (typeof window !== 'undefined') return null;
  try {
    const { cookies } = await import('next/headers');
    const jar = await cookies();
    return jar.get('sf_at')?.value ?? null;
  } catch {
    return null;
  }
}

function resolveUrl(path: string, serverDirect?: boolean): string {
  if (typeof window !== 'undefined' && !serverDirect) {
    return getBffApiUrl(path);
  }
  return getApiUrl(path);
}

export async function apiFetch<T>(
  path: string,
  fallback: T,
  options?: ApiFetchOptions
): Promise<T> {
  const url = resolveUrl(path, options?.serverDirect);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  if (options?.cartToken) {
    headers['x-cart-token'] = options.cartToken;
  }

  const effectiveAuthToken = await resolveAccessToken(options?.authToken);
  if (effectiveAuthToken) {
    headers.Authorization = `Bearer ${effectiveAuthToken}`;
  }

  if (options?.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }

  const fetchOptions: RequestInit = {
    method: options?.method || 'GET',
    headers: { ...headers, ...(options?.headers as Record<string, string> | undefined) },
    credentials: typeof window !== 'undefined' ? 'include' : options?.credentials,
  };

  if (options?.body) {
    fetchOptions.body = options.body;
  }

  const method = (options?.method || 'GET').toUpperCase();
  if (method === 'GET') {
    const next: { tags?: string[]; revalidate?: number | false } = {};
    if (options?.tags?.length) {
      next.tags = options.tags;
    }
    if (options?.revalidate !== undefined) {
      next.revalidate = options.revalidate;
    }
    if (Object.keys(next).length > 0) {
      (fetchOptions as RequestInit & { next?: typeof next }).next = next;
    }
  }

  try {
    const res = await fetch(url, fetchOptions);
    if (!res.ok) {
      let errMessage = `Request failed with status ${res.status}`;
      let code: string | undefined;
      let details: unknown;
      try {
        const errBody = (await res.json()) as {
          message?: string | string[];
          code?: string;
          details?: unknown;
          error?: { code?: string; message?: string };
        };
        const msg = errBody.message ?? errBody.error?.message;
        if (msg) {
          errMessage = Array.isArray(msg) ? msg.join(', ') : msg;
        }
        code = errBody.code ?? errBody.error?.code;
        details = errBody.details;
      } catch {
        // keep generic
      }

      if (options?.throwOnError) {
        throw new ApiRequestError(
          errMessage,
          res.status,
          code,
          details,
          res.headers.get('retry-after') ?? undefined,
        );
      }
      if (!mocksAllowed()) {
        return fallback;
      }
      return fallback;
    }

    const json = await res.json();

    if (json && typeof json === 'object' && 'data' in json) {
      return json.data as T;
    }

    return json as T;
  } catch (error) {
    if (options?.throwOnError) {
      throw error;
    }
    if (!mocksAllowed()) {
      return fallback;
    }
    return fallback;
  }
}

/** Raw fetch for product detail — exposes HTTP status (404 vs future 410). */
export async function apiFetchWithStatus<T>(
  path: string,
  options?: Omit<ApiFetchOptions, 'throwOnError'>
): Promise<{ status: number; data: T | null; code?: string; details?: unknown }> {
  const url = resolveUrl(path, options?.serverDirect ?? typeof window === 'undefined');

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (options?.cartToken) {
    headers['x-cart-token'] = options.cartToken;
  }

  const effectiveAuthToken = await resolveAccessToken(options?.authToken);
  if (effectiveAuthToken) {
    headers.Authorization = `Bearer ${effectiveAuthToken}`;
  }

  const fetchOptions: RequestInit = {
    method: options?.method || 'GET',
    headers: { ...headers, ...(options?.headers as Record<string, string> | undefined) },
    credentials: typeof window !== 'undefined' ? 'include' : options?.credentials,
  };

  const method = (options?.method || 'GET').toUpperCase();
  if (method === 'GET' && options?.tags?.length) {
    const next: { tags?: string[]; revalidate?: number | false } = { tags: options.tags };
    if (options.revalidate !== undefined) next.revalidate = options.revalidate;
    (fetchOptions as RequestInit & { next?: typeof next }).next = next;
  }

  const res = await fetch(url, fetchOptions);
  if (!res.ok) {
    let code: string | undefined;
    let details: unknown;
    try {
      const errBody = await res.json();
      code = errBody?.code ?? errBody?.error?.code;
      details = errBody?.details;
    } catch {
      // ignore
    }
    return { status: res.status, data: null, code, details };
  }

  const json = await res.json();
  const data =
    json && typeof json === 'object' && 'data' in json ? (json.data as T) : (json as T);
  return { status: res.status, data };
}