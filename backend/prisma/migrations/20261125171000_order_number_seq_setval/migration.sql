-- QA-0023: always reseed order_number_seq from MAX after restore/clone.
-- CREATE SEQUENCE IF NOT EXISTS ignores START when the sequence already exists;
-- setval keeps nextval ahead of any existing EX-##### order numbers.

DO $$
DECLARE
  max_n bigint;
BEGIN
  SELECT COALESCE(
           MAX(CASE WHEN "orderNumber" ~ '^EX-[0-9]+'
                    THEN NULLIF(regexp_replace("orderNumber", '^EX-([0-9]+).*$', '\1'), '')::bigint
                    END),
           0
         )
    INTO max_n
    FROM "Order";

  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE relname = 'order_number_seq' AND relkind = 'S') THEN
    EXECUTE format('CREATE SEQUENCE order_number_seq START WITH %s', max_n + 1);
  ELSE
    PERFORM setval('order_number_seq', GREATEST(max_n, 1), true);
  END IF;
END $$;
