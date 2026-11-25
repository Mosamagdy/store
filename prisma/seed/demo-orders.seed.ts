import type { SeedClient } from './seed-utils.js';
import { seedLog } from './seed-utils.js';

/**
 * Demo orders are deliberately NOT fabricated by raw inserts.
 *
 * An order row implies coordinated side effects that a plain `create` cannot
 * produce safely: stock reservations through StockReservationService, coupon
 * redemptions through CouponRedemptionService, status history, and the
 * append-only stock ledger. Bypassing those owners would break the exact
 * invariants this project forbids breaking (rules #1–#3).
 *
 * The supported way to generate demo orders is the real API flow:
 *   POST /api/v1/checkout  (guest or authenticated, COD or ONLINE)
 * which runs the full transaction. This hook stays a no-op so `npm run seed`
 * never writes inconsistent order data; replace it with an idempotent
 * service-level creator only together with e2e fixtures (Phase 10,
 * test/setup/factories/order.factory.ts).
 */
export async function seedDemoOrders(client: SeedClient): Promise<void> {
  void client;
  seedLog(
    'demo-orders',
    'skipped by design — orders must be created through checkout (see file header)',
  );
}
