-- Bind Idempotency-Key replay to the original caller (user id or cart-token hash).
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "idempotencyActorHash" TEXT;
