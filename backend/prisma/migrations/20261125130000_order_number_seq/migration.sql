-- Monotonic order numbers via PostgreSQL SEQUENCE (keeps EX-##### format).
-- Seed from current max so existing rows stay unique.
DO $$
DECLARE
  start_val bigint;
BEGIN
  SELECT COALESCE(
           MAX(CASE WHEN "orderNumber" ~ '^EX-[0-9]+$'
                    THEN substring("orderNumber" FROM 4)::bigint END),
           0
         ) + 1
    INTO start_val
    FROM "Order";

  EXECUTE format('CREATE SEQUENCE IF NOT EXISTS order_number_seq START WITH %s', start_val);
END $$;
