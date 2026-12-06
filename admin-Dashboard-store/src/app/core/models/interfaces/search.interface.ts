/** The four entities `GET /admin/search` looks in, in the order it returns them. */
export type SearchEntityType = 'PRODUCT' | 'CATEGORY' | 'CUSTOMER' | 'ORDER';

/**
 * One dropdown row. The backend already decided where the hit lives — `route` is
 * produced by `SearchService`, so the client navigates instead of guessing how
 * to build a deep link per entity.
 */
export interface SearchHit {
  id: string;
  type: SearchEntityType;
  title: string;
  /** SKU / masked phone / total. Never a secret. */
  subtitle: string;
  route: string;
}

/** `meta` of `GET /admin/search`. */
export interface SearchMeta {
  query: string;
  total: number;
  perType: number;
}
