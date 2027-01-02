BEGIN;
SET LOCAL lock_timeout = '5s';
-- The only creator of application definers is postgres. Per-schema
-- revokes cannot subtract the built-in global EXECUTE grant to PUBLIC.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
REVOKE CREATE ON SCHEMA public, pgmq_public FROM PUBLIC, anon, authenticated;
-- An empty path is already qualified. In other paths make sure the temp
-- namespace can never be implicitly searched before trusted relations.
DO $$
DECLARE
  fn record;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS signature, opt.option_value
    FROM pg_proc p
    CROSS JOIN LATERAL pg_options_to_table(p.proconfig) AS opt
    WHERE p.pronamespace IN ('public'::regnamespace, 'pgmq_public'::regnamespace)
      AND p.proowner = 'postgres'::regrole AND p.prosecdef
      AND opt.option_name = 'search_path' AND opt.option_value IN ('public', 'public, extensions')
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = %s, pg_temp', fn.signature, fn.option_value);
  END LOOP;
END;
$$;
COMMIT;
