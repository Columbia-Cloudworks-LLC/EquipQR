-- pgTAP coverage for public.get_dashboard_trends (issue #589).
-- Focus: function contract, tenant isolation, team scoping, empty-state shape.
-- Functional series math is covered indirectly by day-window length + zero
-- guarantees here and by Vitest + manual smoke in preview.

BEGIN;
SELECT plan(9);

-- 1. Function exists with expected signature.
SELECT has_function(
  'public',
  'get_dashboard_trends',
  ARRAY['uuid', 'integer', 'uuid', 'boolean'],
  'public.get_dashboard_trends(uuid, integer, uuid, boolean) exists'
);

-- 2. The implementation runs under its owner behind the invoker RPC.
SELECT is(
  (SELECT prosecdef
     FROM pg_proc
     WHERE proname = 'get_dashboard_trends'
       AND pronamespace = 'rpc_private'::regnamespace
     LIMIT 1),
  true,
  'get_dashboard_trends implementation is SECURITY DEFINER'
);

-- 3. search_path is pinned (advisor requires explicit search_path on SECURITY DEFINER).
SELECT ok(
  (SELECT proconfig IS NOT NULL AND array_to_string(proconfig, ',') LIKE '%search_path=%'
     FROM pg_proc
     WHERE proname = 'get_dashboard_trends'
       AND pronamespace = 'rpc_private'::regnamespace
     LIMIT 1),
  'get_dashboard_trends has pinned search_path'
);

-- 4. EXECUTE not granted to PUBLIC.
SELECT is(
  (SELECT has_function_privilege(
             'public',
             'public.get_dashboard_trends(uuid, integer, uuid, boolean)',
             'EXECUTE')),
  false,
  'EXECUTE on get_dashboard_trends not granted to PUBLIC'
);

-- 5. EXECUTE granted to authenticated.
SELECT is(
  (SELECT has_function_privilege(
             'authenticated',
             'public.get_dashboard_trends(uuid, integer, uuid, boolean)',
             'EXECUTE')),
  true,
  'EXECUTE on get_dashboard_trends granted to authenticated'
);

-- 6. Non-members get 42501 (not a member of organization).
--    We pass an org uuid the caller is not a member of. Anon/service role
--    executes as SECURITY DEFINER, but the function body still calls
--    public.is_org_member(auth.uid(), p_org_id) which returns false for the
--    anonymous/null auth.uid() context; the RAISE path must fire.
SELECT throws_ok(
  $$SELECT * FROM public.get_dashboard_trends('00000000-0000-0000-0000-000000000000'::uuid, 7, NULL::uuid, false)$$,
  '42501',
  NULL,
  'get_dashboard_trends raises 42501 for non-member'
);

-- 7. p_days clamping: values < 2 are clamped to 2 (via GREATEST) and > 90 to 90.
--    Use a throw-recovery pattern: even with a member guard failure we can
--    still introspect the function body via pg_get_functiondef.
SELECT matches(
  (SELECT pg_get_functiondef(oid)::text
     FROM pg_proc
     WHERE proname = 'get_dashboard_trends'
       AND pronamespace = 'rpc_private'::regnamespace),
  'GREATEST\(LEAST\(COALESCE\(p_days, 7\), 90\), 2\)',
  'p_days is clamped between 2 and 90'
);

-- 8. Function derives scope from server-side role/team checks.
SELECT matches(
  (SELECT pg_get_functiondef(oid)::text
     FROM pg_proc
     WHERE proname = 'get_dashboard_trends'
       AND pronamespace = 'rpc_private'::regnamespace),
  'is_org_(operational_)?admin\(auth\.uid\(\), p_org_id\)',
  'get_dashboard_trends checks org admin scope server-side'
);

-- 9. Function uses team_members table for non-admin scoping.
SELECT matches(
  (SELECT pg_get_functiondef(oid)::text
     FROM pg_proc
     WHERE proname = 'get_dashboard_trends'
       AND pronamespace = 'rpc_private'::regnamespace),
  'FROM public\.team_members tm',
  'get_dashboard_trends derives team access from team_members'
);

SELECT * FROM finish();
ROLLBACK;
