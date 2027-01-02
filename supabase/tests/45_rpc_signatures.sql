BEGIN;
SELECT plan(12);

-- Pair by name and all input types. The 16-argument implementation has
-- a separate name because the final parameter of the other overload defaults.
CREATE TEMP VIEW rpc_pairs AS
SELECT impl.oid AS body, api.oid AS api
FROM pg_proc impl
LEFT JOIN pg_proc api ON api.pronamespace = 'public'::regnamespace
 AND api.proname = CASE WHEN impl.proname = 'create_historical_work_order_with_pm_legacy'
                         THEN 'create_historical_work_order_with_pm' ELSE impl.proname END
 AND api.proargtypes = impl.proargtypes
WHERE impl.pronamespace = 'rpc_private'::regnamespace;

SELECT is_empty($$
  SELECT p.oid::regprocedure FROM pg_proc p
  WHERE p.pronamespace IN ('public'::regnamespace, 'pgmq_public'::regnamespace)
    AND p.prosecdef AND (has_function_privilege('anon',p.oid,'EXECUTE')
                     OR has_function_privilege('authenticated',p.oid,'EXECUTE'))
$$, 'no privileged implementation is callable in the exposed schemas');
SELECT is((SELECT count(*) FROM rpc_pairs), 95::bigint, 'all reviewed implementations moved');
SELECT is_empty($$
  SELECT impl.oid::regprocedure FROM rpc_pairs x
  JOIN pg_proc impl ON impl.oid = x.body LEFT JOIN pg_proc api ON api.oid = x.api
  WHERE api.oid IS NULL OR api.prosecdef OR NOT impl.prosecdef
     OR pg_get_function_arguments(api.oid) IS DISTINCT FROM pg_get_function_arguments(impl.oid)
     OR pg_get_function_result(api.oid) IS DISTINCT FROM pg_get_function_result(impl.oid)
     OR api.provolatile <> impl.provolatile OR api.proisstrict <> impl.proisstrict
     OR NOT api.proconfig @> ARRAY['search_path=public, pg_temp'] OR api.proconfig IS NULL
     OR position('rpc_private.' || impl.proname || '(' IN api.prosrc) = 0
$$, 'invokers preserve the complete call contract and delegate to their paired implementation');
SELECT is_empty($$
  SELECT x.body::regprocedure, r.rolname FROM rpc_pairs x CROSS JOIN pg_roles r
  WHERE r.rolname IN ('anon','authenticated','service_role') AND (
    NOT has_schema_privilege(r.oid,'rpc_private','USAGE')
    OR has_function_privilege(r.oid,x.api,'EXECUTE') IS DISTINCT FROM has_function_privilege(r.oid,x.body,'EXECUTE')
    OR (r.rolname = 'service_role' AND NOT has_function_privilege(r.oid,x.api,'EXECUTE'))
    OR has_function_privilege('public',x.api,'EXECUTE'))
$$, 'public and private grants match for each role without universal execute');

-- Intentionally freeze fully typed overloads here. The name-based policy
-- allowlist in 13 remains the source of the business role classifications.
SELECT set_eq(
  $$SELECT format('%s:public.%s(%s)', r.rolname, p.proname, oidvectortypes(p.proargtypes)) AS signature
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  CROSS JOIN pg_roles r
  WHERE n.nspname = 'public' AND NOT p.prosecdef
    AND EXISTS (SELECT FROM rpc_pairs x WHERE x.api = p.oid)
    AND r.rolname IN ('authenticated','anon') AND has_function_privilege(r.oid,p.oid,'EXECUTE')$$,
  ARRAY[
    'anon:public.get_invitation_by_token_secure(uuid)',
    'anon:public.resolve_operator_checkin_by_token(text)',
    'anon:public.resolve_quick_form_by_token(text)',
    'authenticated:public.adjust_inventory_quantity_once(uuid, uuid, uuid, integer, text, uuid)',
    'authenticated:public.create_inventory_item_once(uuid, uuid, jsonb, uuid[], jsonb)',
    'authenticated:public.accept_invitation_atomic(uuid, uuid)',
    'authenticated:public.adjust_inventory_quantity(uuid, integer, text, uuid)',
    'authenticated:public.apply_pending_admin_grants_for_user(uuid)',
    'authenticated:public.can_access_work_order_costs(uuid, uuid)',
    'authenticated:public.can_manage_invitation_atomic(uuid, uuid)',
    'authenticated:public.can_manage_manual_external_customer_contact(uuid, uuid)',
    'authenticated:public.can_user_manage_quickbooks(uuid, uuid)',
    'authenticated:public.cancel_ownership_transfer(uuid)',
    'authenticated:public.check_admin_permission_safe(uuid, uuid)',
    'authenticated:public.check_org_access_secure(uuid, uuid)',
    'authenticated:public.check_storage_limit(uuid, bigint, numeric)',
    'authenticated:public.complete_product_onboarding(uuid)',
    'authenticated:public.convert_work_order_to_historical(uuid, uuid, jsonb, boolean)',
    'authenticated:public.create_google_workspace_oauth_session(uuid, text, text)',
    'authenticated:public.create_historical_work_order_with_pm(uuid, uuid, text, text, work_order_priority, work_order_status, timestamp with time zone, text, uuid, timestamp with time zone, timestamp with time zone, boolean, text, timestamp with time zone, text, jsonb)',
    'authenticated:public.create_historical_work_order_with_pm(uuid, uuid, text, text, work_order_priority, work_order_status, timestamp with time zone, text, uuid, timestamp with time zone, timestamp with time zone, boolean, text, timestamp with time zone, text, jsonb, jsonb)',
    'authenticated:public.create_invitation_atomic(uuid, text, text, text, uuid)',
    'authenticated:public.create_manual_external_customer_contact(uuid, uuid, text, text, text, text, text)',
    'authenticated:public.create_operator_checkin_assignment(uuid, uuid, uuid, boolean)',
    'authenticated:public.create_quick_form(uuid, text, text, jsonb)',
    'authenticated:public.create_quickbooks_oauth_session(uuid, text, text)',
    'authenticated:public.create_workspace_organization_for_domain(text, text)',
    'authenticated:public.delete_equipment_note(uuid, uuid, uuid)',
    'authenticated:public.delete_equipment_note_image_audited(uuid, uuid, uuid)',
    'authenticated:public.delete_manual_external_customer_contact(uuid, uuid)',
    'authenticated:public.delete_operator_checklist_template(uuid)',
    'authenticated:public.delete_organization(uuid, text, boolean)',
    'authenticated:public.delete_equipment_atomic(uuid, uuid)',
    'authenticated:public.delete_work_order_cascade(uuid)',
    'authenticated:public.delete_work_order_note(uuid, uuid, uuid)',
    'authenticated:public.delete_work_order_note_image_audited(uuid, uuid, uuid)',
    'authenticated:public.disconnect_google_workspace(uuid, boolean)',
    'authenticated:public.disconnect_quickbooks(uuid, text)',
    'authenticated:public.enqueue_export_job(uuid, text, jsonb)',
    'authenticated:public.export_equipment_csv_rows(uuid, text[], text, uuid, text, integer)',
    'authenticated:public.export_work_orders_csv_rows(uuid, text[], text, uuid, text, timestamp with time zone, timestamp with time zone, uuid[], integer, uuid)',
    'authenticated:public.get_audit_log_timeline(uuid, text, timestamp with time zone, timestamp with time zone, text, text, uuid, text)',
    'authenticated:public.get_dashboard_trends(uuid, integer, uuid, boolean)',
    'authenticated:public.get_equipment_pm_status(uuid)',
    'authenticated:public.get_export_job_status(uuid)',
    'authenticated:public.get_google_workspace_connection_status(uuid)',
    'authenticated:public.get_invitation_by_token_secure(uuid)',
    'authenticated:public.get_invitations_atomic(uuid, uuid)',
    'authenticated:public.get_org_equipment_pm_statuses(uuid)',
    'authenticated:public.get_organization_deletion_stats(uuid)',
    'authenticated:public.get_organization_storage_mb(uuid)',
    'authenticated:public.get_pending_transfer_requests()',
    'authenticated:public.get_pending_workspace_personal_org_merge_requests()',
    'authenticated:public.get_personal_org_merge_preview(uuid)',
    'authenticated:public.get_product_onboarding_status(uuid)',
    'authenticated:public.get_quickbooks_connection_status(uuid)',
    'authenticated:public.get_support_access_status(uuid)',
    'authenticated:public.get_user_invitations_safe(uuid, uuid)',
    'authenticated:public.get_user_org_role_direct(uuid, uuid)',
    'authenticated:public.get_user_quickbooks_permission(uuid)',
    'authenticated:public.get_user_team_memberships(uuid, uuid)',
    'authenticated:public.get_user_teams_for_notifications(uuid)',
    'authenticated:public.get_workspace_onboarding_state(uuid)',
    'authenticated:public.initiate_ownership_transfer(uuid, uuid, text)',
    'authenticated:public.is_org_admin(uuid, uuid)',
    'authenticated:public.is_org_member(uuid, uuid)',
    'authenticated:public.is_org_operational_admin(uuid, uuid)',
    'authenticated:public.leave_organization(uuid)',
    'authenticated:public.list_operator_checkin_restorable_template_ids(uuid, uuid[])',
    'authenticated:public.log_audit_export_notification(uuid, integer)',
    'authenticated:public.log_equipment_location_change(uuid, text, double precision, double precision, text, text, text, text, text, jsonb)',
    'authenticated:public.log_invitation_performance(text, numeric, boolean, text)',
    'authenticated:public.log_work_order_service_hours(uuid, numeric, text)',
    'authenticated:public.refresh_quickbooks_tokens_manual()',
    'authenticated:public.replace_historical_work_order_timeline(uuid, uuid, jsonb, boolean)',
    'authenticated:public.request_workspace_personal_org_merge(uuid, uuid, text)',
    'authenticated:public.reserve_slot_for_invitation(uuid, uuid)',
    'authenticated:public.resolve_operator_checkin_by_token(text)',
    'authenticated:public.resolve_quick_form_by_token(text)',
    'authenticated:public.respond_to_ownership_transfer(uuid, boolean, text, text)',
    'authenticated:public.respond_to_workspace_personal_org_merge(uuid, boolean, text)',
    'authenticated:public.restore_operator_checklist_template(uuid)',
    'authenticated:public.revert_pm_completion(uuid, text)',
    'authenticated:public.revert_work_order_status(uuid, text)',
    'authenticated:public.revoke_provisioned_member(uuid)',
    'authenticated:public.revoke_support_access(uuid)',
    'authenticated:public.rotate_operator_checkin_token(uuid)',
    'authenticated:public.rotate_quick_form_token(uuid)',
    'authenticated:public.select_google_workspace_members(uuid, text[], text[])',
    'authenticated:public.support_grant_is_live(uuid)',
    'authenticated:public.update_equipment_note(uuid, uuid, uuid, text, boolean)',
    'authenticated:public.update_equipment_working_hours(uuid, numeric, text, uuid, text)',
    'authenticated:public.update_historical_work_order_note_timestamp(uuid, uuid, uuid, timestamp with time zone)',
    'authenticated:public.update_manual_external_customer_contact(uuid, uuid, text, text, text, text, text)',
    'authenticated:public.update_member_quickbooks_permission(uuid, uuid, boolean)',
    'authenticated:public.update_work_order_note(uuid, uuid, uuid, text, boolean)',
    'authenticated:public.user_is_org_admin(uuid, uuid)',
    'authenticated:public.user_is_org_member(uuid, uuid)'
  ]::text[], 'every invoker for a privileged implementation has the exact approved roles and signature'
);
SELECT is_empty($$
  SELECT p.oid::regprocedure FROM pg_proc p
  WHERE p.pronamespace IN ('public'::regnamespace, 'pgmq_public'::regnamespace, 'rpc_private'::regnamespace)
    AND p.prosecdef AND (p.proowner <> 'postgres'::regrole OR NOT EXISTS (
      SELECT FROM pg_options_to_table(p.proconfig)
      WHERE option_name = 'search_path'
        AND option_value IN ('""', 'public, pg_temp', 'public, extensions, pg_temp')
    ))
$$, 'definers have a trusted creator and a pinned path');
SELECT is(
  (SELECT count(*) FROM pg_proc
   WHERE oid IN (
     'public.can_access_work_order_costs(uuid,uuid)'::regprocedure,
     'public.get_equipment_pm_status(uuid)'::regprocedure,
     'public.get_effective_pm_interval_policy_for_equipment(uuid)'::regprocedure,
     'public.get_latest_completed_pm(uuid)'::regprocedure
   ) AND proconfig @> ARRAY['search_path=public, pg_temp']),
  4::bigint, 'work order and PM paths stay pinned across fresh installs and release upgrades'
);
SELECT is_empty($$
  SELECT n.nspname FROM pg_namespace n CROSS JOIN pg_roles r
  WHERE n.nspname IN ('public', 'pgmq_public', 'extensions', 'rpc_private')
    AND r.rolname IN ('anon','authenticated') AND has_schema_privilege(r.oid,n.oid,'CREATE')
$$, 'clients cannot create objects on trusted paths');
CREATE FUNCTION public.rpc_default_probe() RETURNS boolean LANGUAGE sql AS 'SELECT true';
SELECT ok(NOT has_function_privilege('anon','public.rpc_default_probe()','EXECUTE')
      AND NOT has_function_privilege('authenticated','public.rpc_default_probe()','EXECUTE'),
  'new application functions require explicit client grants');
SELECT is_empty($$
  SELECT p.oid::regprocedure FROM pg_proc p,
    LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
  WHERE p.prosecdef AND p.pronamespace IN ('public'::regnamespace,'pgmq_public'::regnamespace,'rpc_private'::regnamespace)
    AND a.grantee=0
$$, 'no public execute grant on definers');

CREATE TEMP TABLE rpc_member AS
SELECT user_id, organization_id FROM public.organization_members
WHERE status='active' AND role <> 'owner' ORDER BY user_id LIMIT 1;
GRANT SELECT ON rpc_member TO authenticated;
SELECT set_config('request.jwt.claim.sub',(SELECT user_id::text FROM rpc_member),true);
SET LOCAL ROLE authenticated;
SELECT ok(public.is_org_member(auth.uid(), (SELECT organization_id FROM rpc_member)), 'current membership is active');
RESET ROLE;
DELETE FROM public.organization_members m USING rpc_member t
WHERE t.user_id=m.user_id AND t.organization_id=m.organization_id;
SET LOCAL ROLE authenticated;
SELECT ok(NOT public.is_org_member(auth.uid(), (SELECT organization_id FROM rpc_member)),
 'revocation takes effect without refreshing JWT');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
