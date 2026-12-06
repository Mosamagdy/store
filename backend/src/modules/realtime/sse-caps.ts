/**
 * FIN-0006A: SSE connection caps from env (shared-IP / carrier NAT safe defaults).
 * Values are never logged.
 */

function positiveInt(raw: string | undefined, fallback: number): number {
  const n = Number.parseInt(String(raw ?? '').trim(), 10);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return n;
}

/** Public catalogue EventSource — default 40/IP (NAT-friendly), 2000 global. */
export function catalogSseCaps(env: NodeJS.ProcessEnv = process.env): {
  maxPerIp: number;
  maxGlobal: number;
} {
  return {
    maxPerIp: positiveInt(env.SSE_MAX_PER_IP, 40),
    maxGlobal: positiveInt(env.SSE_MAX_GLOBAL, 2000),
  };
}

/** Admin SSE — tighter per-IP; global falls back to SSE_MAX_GLOBAL then 500. */
export function adminSseCaps(env: NodeJS.ProcessEnv = process.env): {
  maxPerIp: number;
  maxGlobal: number;
} {
  const sharedGlobal = positiveInt(env.SSE_MAX_GLOBAL, 2000);
  return {
    maxPerIp: positiveInt(env.SSE_ADMIN_MAX_PER_IP, 20),
    maxGlobal: positiveInt(env.SSE_ADMIN_MAX_GLOBAL, Math.min(500, sharedGlobal)),
  };
}
