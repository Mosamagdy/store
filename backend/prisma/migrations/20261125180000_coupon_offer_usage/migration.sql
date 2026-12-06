-- Additive: guest coupon fingerprints + offer redemption rows for atomic maxUses.
-- No drops/renames.

ALTER TABLE "CouponRedemption"
  ADD COLUMN IF NOT EXISTS "guestEmail" TEXT,
  ADD COLUMN IF NOT EXISTS "guestPhone" TEXT;

CREATE INDEX IF NOT EXISTS "CouponRedemption_couponId_guestEmail_idx"
  ON "CouponRedemption"("couponId", "guestEmail");

CREATE INDEX IF NOT EXISTS "CouponRedemption_couponId_guestPhone_idx"
  ON "CouponRedemption"("couponId", "guestPhone");

CREATE TABLE IF NOT EXISTS "OfferRedemption" (
  "id"        UUID NOT NULL DEFAULT gen_random_uuid(),
  "offerId"   UUID NOT NULL,
  "orderId"   UUID NOT NULL,
  "released"  BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OfferRedemption_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "OfferRedemption_offerId_orderId_key"
  ON "OfferRedemption"("offerId", "orderId");

CREATE INDEX IF NOT EXISTS "OfferRedemption_orderId_idx"
  ON "OfferRedemption"("orderId");

CREATE INDEX IF NOT EXISTS "OfferRedemption_offerId_released_idx"
  ON "OfferRedemption"("offerId", "released");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'OfferRedemption_offerId_fkey'
  ) THEN
    ALTER TABLE "OfferRedemption"
      ADD CONSTRAINT "OfferRedemption_offerId_fkey"
      FOREIGN KEY ("offerId") REFERENCES "Offer"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
