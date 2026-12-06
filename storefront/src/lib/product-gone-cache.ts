/**
 * Short-TTL cache for product document lookups used by proxy.ts (QA-0003 / R4-0001).
 */

export type ProductDocState = 'ok' | 'gone' | 'missing';

type Entry = { state: ProductDocState; expiresAt: number };

const TTL_MS = 30_000;
const cache = new Map<string, Entry>();

export function getCachedProductDoc(slug: string): ProductDocState | undefined {
  const hit = cache.get(slug);
  if (!hit) return undefined;
  if (Date.now() > hit.expiresAt) {
    cache.delete(slug);
    return undefined;
  }
  return hit.state;
}

export function setCachedProductDoc(slug: string, state: ProductDocState): void {
  cache.set(slug, { state, expiresAt: Date.now() + TTL_MS });
}

/** @deprecated use getCachedProductDoc */
export function getCachedGone(slug: string): boolean | undefined {
  const state = getCachedProductDoc(slug);
  if (state === undefined) return undefined;
  return state === 'gone';
}

/** @deprecated use setCachedProductDoc */
export function setCachedGone(slug: string, gone: boolean): void {
  setCachedProductDoc(slug, gone ? 'gone' : 'ok');
}

export function clearGoneCacheForTests(): void {
  cache.clear();
}
