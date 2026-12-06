-- =============================================================================
-- DATA CLEANUP SCRIPT — DELETE ALL ROWS, PRESERVE SCHEMA
-- =============================================================================
-- Purpose : Remove all existing records so the app can be populated from scratch.
-- Safety  : Does NOT drop tables, columns, enums, indexes, constraints, or sequences
--           beyond RESTART IDENTITY (sequence counters reset; sequence objects remain).
--           Does NOT modify migrations or connection configuration.
--
-- CRITICAL: Do NOT run this until explicitly approved.
-- Target  : Application PostgreSQL database (Supabase / Prisma public schema).
--
-- Tables are quoted exactly as Prisma model names (no @@map in schema.prisma).
-- TRUNCATE ... CASCADE clears FK-dependent rows regardless of statement order.
-- =============================================================================

BEGIN;

TRUNCATE TABLE
  "AdminNotification",
  "NotifyMeItem",
  "NewsletterSubscriber",
  "WishlistItem",
  "Review",
  "StockMovement",
  "WebhookEvent",
  "Payment",
  "OrderStatusHistory",
  "OrderItem",
  "Order",
  "CartItem",
  "Cart",
  "AuditLog",
  "Setting",
  "ShippingZone",
  "CouponRedemption",
  "Coupon",
  "OfferRedemption",
  "OfferRule",
  "Offer",
  "DiscountProduct",
  "Discount",
  "ProductImage",
  "Product",
  "Category",
  "AuthToken",
  "Address",
  "User"
RESTART IDENTITY CASCADE;

COMMIT;

-- Optional verification (read-only):
-- SELECT relname AS table, n_live_tup AS approx_rows
-- FROM pg_stat_user_tables
-- WHERE schemaname = 'public'
-- ORDER BY relname;
