-- Migration: clear the fixable Supabase security advisor warnings (2026-11-28)
-- Purpose: resolve the two groups of WARN-level security lints that are not
--   part of the intentional RPC surface documented in
--   docs/ops/security-definer-rpc-policy.md. No grants on public functions or
--   tables change.
--
--   1. function_search_path_mutable (0011) on datadog.explain_statement
--      (production only). Datadog is being removed from the project, so its
--      database footprint goes with it rather than being hardened:
--        - function datadog.explain_statement (SECURITY DEFINER, owned by
--          postgres, search_path never pinned: migration 20260719214316
--          matched on the wrong identity arguments and changed nothing)
--        - schema datadog
--        - login roles datadog and datadog_1 (members of pg_monitor, with
--          USAGE on schemas public and extensions; they own nothing)
--      Every step is a no-op where the object is absent (local, preview).
--      DROP SCHEMA has no CASCADE on purpose: if the schema holds anything
--      other than explain_statement the migration stops instead of deleting
--      it.
--   2. pg_graphql_anon_table_exposed (0026) and
--      pg_graphql_authenticated_table_exposed (0027), 164 rows on preview.
--      The baseline migration installs pg_graphql, which publishes every
--      table anon/authenticated can SELECT in the /graphql/v1 introspection
--      schema. The app only uses PostgREST and Edge Functions, and production
--      already has the extension removed. Dropping it here makes preview,
--      local, and any rebuilt database match production.
-- Affected objects: schema datadog, roles datadog and datadog_1, extension
--   pg_graphql
--
-- Down:
--   CREATE EXTENSION IF NOT EXISTS pg_graphql WITH SCHEMA graphql;
--   Datadog: re-run Datadog's Postgres setup (new roles, new passwords). The
--   old role passwords cannot be restored.

-- ============================================================================
-- 1. Remove Datadog's database footprint
-- ============================================================================

DO $datadog$
DECLARE
  fn regprocedure;
  role_name text;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'datadog'
      AND p.proname = 'explain_statement'
  LOOP
    EXECUTE format('DROP FUNCTION %s', fn);
  END LOOP;

  DROP SCHEMA IF EXISTS datadog;

  FOREACH role_name IN ARRAY ARRAY['datadog', 'datadog_1']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA public, extensions FROM %I', role_name);
      EXECUTE format('REVOKE pg_monitor FROM %I', role_name);
      EXECUTE format('DROP ROLE %I', role_name);
    END IF;
  END LOOP;
END;
$datadog$;

-- ============================================================================
-- 2. Remove the unused GraphQL API
-- ============================================================================

DROP EXTENSION IF EXISTS pg_graphql;
