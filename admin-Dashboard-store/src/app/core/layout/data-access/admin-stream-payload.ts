/** Resolve product id whether the backend sent `productId` or `id` (QA-0035). */
export function productIdFromPayload(
  payload: Record<string, unknown> | undefined,
): string {
  if (!payload) return '';
  const raw = payload['productId'] ?? payload['id'];
  return raw == null ? '' : String(raw);
}
