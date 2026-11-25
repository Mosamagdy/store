-- Trigram indexes for catalogue search (additive).

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS "Product_nameEn_trgm_idx"
  ON "Product" USING gin ("nameEn" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "Product_nameAr_trgm_idx"
  ON "Product" USING gin ("nameAr" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "Product_brand_trgm_idx"
  ON "Product" USING gin ("brand" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "Product_sku_trgm_idx"
  ON "Product" USING gin ("sku" gin_trgm_ops);