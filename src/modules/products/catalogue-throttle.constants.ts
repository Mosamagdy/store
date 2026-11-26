/**
 * FIN-0005 — public catalogue rate tiers (per client IP / minute unless noted).
 * Mutations and auth routes use stricter per-route keys in their controllers.
 */
export const PUBLIC_CATALOGUE_THROTTLE = {
  default: { limit: 600, ttl: 60_000 },
} as const;

export const PUBLIC_DETAIL_THROTTLE = {
  default: { limit: 1200, ttl: 60_000 },
} as const;

/**
 * Moderate tier for search-shaped traffic (admin header search implements this;
 * public GET /products?q= currently shares {@link PUBLIC_CATALOGUE_THROTTLE} on list).
 */
export const PUBLIC_SEARCH_THROTTLE = {
  default: { limit: 300, ttl: 60_000 },
} as const;

/** Admin global search — moderate; see admin-search.controller.ts (60 / 10s). */