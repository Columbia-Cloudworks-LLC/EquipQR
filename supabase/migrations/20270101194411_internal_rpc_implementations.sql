-- Preserve the existing PostgREST contracts, including overloads and defaults.
-- Move the original functions (and their OIDs) so policies and views keep
-- calling the same checked implementations without an extra call per row.
-- Only the reviewed signatures in tests/45_rpc_signatures.sql move.
CREATE SCHEMA rpc_private AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA rpc_private FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA rpc_private TO anon, authenticated, service_role;
COMMENT ON SCHEMA rpc_private IS 'Internal implementations. Keep out of Data API schemas and search paths.';

DO $move_rpc$
DECLARE
  signatures constant text[] := ARRAY[
    'public.accept_invitation_atomic(uuid, uuid)',
    'public.adjust_inventory_quantity(uuid, integer, text, uuid)',
    'public.adjust_inventory_quantity_once(uuid, uuid, uuid, integer, text, uuid)',
    'public.apply_pending_admin_grants_for_user(uuid)',
    'public.can_access_work_order_costs(uuid, uuid)',
    'public.can_manage_invitation_atomic(uuid, uuid)',
    'public.can_manage_manual_external_customer_contact(uuid, uuid)',
    'public.can_user_manage_quickbooks(uuid, uuid)',
    'public.cancel_ownership_transfer(uuid)',
    'public.check_admin_permission_safe(uuid, uuid)',
    'public.check_org_access_secure(uuid, uuid)',
    'public.check_storage_limit(uuid, bigint, numeric)',
    'public.complete_product_onboarding(uuid)',
    'public.convert_work_order_to_historical(uuid, uuid, jsonb, boolean)',
    'public.create_google_workspace_oauth_session(uuid, text, text)',
    'public.create_historical_work_order_with_pm(uuid, uuid, text, text, work_order_priority, work_order_status, timestamp with time zone, text, uuid, timestamp with time zone, timestamp with time zone, boolean, text, timestamp with time zone, text, jsonb)',
    'public.create_historical_work_order_with_pm(uuid, uuid, text, text, work_order_priority, work_order_status, timestamp with time zone, text, uuid, timestamp with time zone, timestamp with time zone, boolean, text, timestamp with time zone, text, jsonb, jsonb)',
    'public.create_inventory_item_once(uuid, uuid, jsonb, uuid[], jsonb)',
    'public.create_invitation_atomic(uuid, text, text, text, uuid)',
    'public.create_manual_external_customer_contact(uuid, uuid, text, text, text, text, text)',
    'public.create_operator_checkin_assignment(uuid, uuid, uuid, boolean)',
    'public.create_quick_form(uuid, text, text, jsonb)',
    'public.create_quickbooks_oauth_session(uuid, text, text)',
    'public.create_workspace_organization_for_domain(text, text)',
    'public.delete_equipment_atomic(uuid, uuid)',
    'public.delete_equipment_note(uuid, uuid, uuid)',
    'public.delete_equipment_note_image_audited(uuid, uuid, uuid)',
    'public.delete_manual_external_customer_contact(uuid, uuid)',
    'public.delete_operator_checklist_template(uuid)',
    'public.delete_organization(uuid, text, boolean)',
    'public.delete_work_order_cascade(uuid)',
    'public.delete_work_order_note(uuid, uuid, uuid)',
    'public.delete_work_order_note_image_audited(uuid, uuid, uuid)',
    'public.disconnect_google_workspace(uuid, boolean)',
    'public.disconnect_quickbooks(uuid, text)',
    'public.enqueue_export_job(uuid, text, jsonb)',
    'public.export_equipment_csv_rows(uuid, text[], text, uuid, text, integer)',
    'public.export_work_orders_csv_rows(uuid, text[], text, uuid, text, timestamp with time zone, timestamp with time zone, uuid[], integer, uuid)',
    'public.get_audit_log_timeline(uuid, text, timestamp with time zone, timestamp with time zone, text, text, uuid, text)',
    'public.get_dashboard_trends(uuid, integer, uuid, boolean)',
    'public.get_equipment_pm_status(uuid)',
    'public.get_export_job_status(uuid)',
    'public.get_google_workspace_connection_status(uuid)',
    'public.get_invitation_by_token_secure(uuid)',
    'public.get_invitations_atomic(uuid, uuid)',
    'public.get_org_equipment_pm_statuses(uuid)',
    'public.get_organization_deletion_stats(uuid)',
    'public.get_organization_storage_mb(uuid)',
    'public.get_pending_transfer_requests()',
    'public.get_pending_workspace_personal_org_merge_requests()',
    'public.get_personal_org_merge_preview(uuid)',
    'public.get_product_onboarding_status(uuid)',
    'public.get_quickbooks_connection_status(uuid)',
    'public.get_support_access_status(uuid)',
    'public.get_user_invitations_safe(uuid, uuid)',
    'public.get_user_org_role_direct(uuid, uuid)',
    'public.get_user_quickbooks_permission(uuid)',
    'public.get_user_team_memberships(uuid, uuid)',
    'public.get_user_teams_for_notifications(uuid)',
    'public.get_workspace_onboarding_state(uuid)',
    'public.initiate_ownership_transfer(uuid, uuid, text)',
    'public.is_org_admin(uuid, uuid)',
    'public.is_org_member(uuid, uuid)',
    'public.is_org_operational_admin(uuid, uuid)',
    'public.leave_organization(uuid)',
    'public.list_operator_checkin_restorable_template_ids(uuid, uuid[])',
    'public.log_audit_export_notification(uuid, integer)',
    'public.log_equipment_location_change(uuid, text, double precision, double precision, text, text, text, text, text, jsonb)',
    'public.log_invitation_performance(text, numeric, boolean, text)',
    'public.log_work_order_service_hours(uuid, numeric, text)',
    'public.refresh_quickbooks_tokens_manual()',
    'public.replace_historical_work_order_timeline(uuid, uuid, jsonb, boolean)',
    'public.request_workspace_personal_org_merge(uuid, uuid, text)',
    'public.reserve_slot_for_invitation(uuid, uuid)',
    'public.resolve_operator_checkin_by_token(text)',
    'public.resolve_quick_form_by_token(text)',
    'public.respond_to_ownership_transfer(uuid, boolean, text, text)',
    'public.respond_to_workspace_personal_org_merge(uuid, boolean, text)',
    'public.restore_operator_checklist_template(uuid)',
    'public.revert_pm_completion(uuid, text)',
    'public.revert_work_order_status(uuid, text)',
    'public.revoke_provisioned_member(uuid)',
    'public.revoke_support_access(uuid)',
    'public.rotate_operator_checkin_token(uuid)',
    'public.rotate_quick_form_token(uuid)',
    'public.select_google_workspace_members(uuid, text[], text[])',
    'public.support_grant_is_live(uuid)',
    'public.update_equipment_note(uuid, uuid, uuid, text, boolean)',
    'public.update_equipment_working_hours(uuid, numeric, text, uuid, text)',
    'public.update_historical_work_order_note_timestamp(uuid, uuid, uuid, timestamp with time zone)',
    'public.update_manual_external_customer_contact(uuid, uuid, text, text, text, text, text)',
    'public.update_member_quickbooks_permission(uuid, uuid, boolean)',
    'public.update_work_order_note(uuid, uuid, uuid, text, boolean)',
    'public.user_is_org_admin(uuid, uuid)',
    'public.user_is_org_member(uuid, uuid)'
  ];
  signature text;
  fn record;
  target name;
  args text;
  statement text;
  caller name;
  pre_auth boolean;
BEGIN
  PERFORM set_config('search_path', 'pg_catalog, public, pg_temp', true);
  FOREACH signature IN ARRAY signatures LOOP
    SELECT p.*, pg_get_function_arguments(p.oid) AS arguments,
           pg_get_function_result(p.oid) AS result,
           obj_description(p.oid, 'pg_proc') AS description
      INTO STRICT fn FROM pg_proc p WHERE p.oid = signature::regprocedure;

    pre_auth := signature IN (
      'public.get_invitation_by_token_secure(uuid)',
      'public.resolve_operator_checkin_by_token(text)',
      'public.resolve_quick_form_by_token(text)'
    );
    -- Fail closed on drift. Never copy unknown grants to a new endpoint.
    IF NOT fn.prosecdef OR fn.proowner <> 'postgres'::regrole
       OR fn.prokind <> 'f' OR fn.provariadic <> 0 OR fn.proisstrict
       OR fn.proparallel <> 'u' OR fn.procost <> 100
       OR fn.prorows <> (CASE WHEN fn.proretset THEN 1000 ELSE 0 END)
       OR NOT has_function_privilege('authenticated', fn.oid, 'EXECUTE')
       OR NOT has_function_privilege('service_role', fn.oid, 'EXECUTE')
       OR has_function_privilege('anon', fn.oid, 'EXECUTE') <> pre_auth
       OR EXISTS (
         SELECT FROM aclexplode(coalesce(fn.proacl, acldefault('f',fn.proowner))) a
          WHERE a.grantee NOT IN ('postgres'::regrole, 'authenticated'::regrole,
                                  'anon'::regrole, 'service_role'::regrole)
       )
    THEN
      RAISE EXCEPTION 'Unexpected function contract for %', signature;
    END IF;

    EXECUTE format('ALTER FUNCTION %s SET SCHEMA rpc_private', signature);
    target := fn.proname;
    -- The timeline overload has one more defaulted argument. Give the
    -- legacy implementation a distinct name to disambiguate positional calls.
    IF fn.proname = 'create_historical_work_order_with_pm' AND fn.pronargs = 16 THEN
      target := 'create_historical_work_order_with_pm_legacy';
      EXECUTE format('ALTER FUNCTION %s RENAME TO %I', fn.oid::regprocedure, target);
    END IF;

    SELECT coalesce(string_agg('$' || n, ', ' ORDER BY n), '') INTO args
      FROM generate_series(1, fn.pronargs) AS a(n);
    statement := format('SELECT %srpc_private.%I(%s)',
                        CASE WHEN fn.proretset THEN '* FROM ' ELSE '' END, target, args);
    EXECUTE format(
      'CREATE FUNCTION public.%I(%s) RETURNS %s LANGUAGE sql SECURITY INVOKER %s
       SET search_path = public, pg_temp AS %L',
      fn.proname, fn.arguments, fn.result,
      CASE fn.provolatile WHEN 's' THEN 'STABLE' WHEN 'i' THEN 'IMMUTABLE' ELSE 'VOLATILE' END,
      statement
    );
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', signature);
    FOREACH caller IN ARRAY ARRAY['authenticated','service_role','anon'] LOOP
      IF caller <> 'anon' OR pre_auth THEN
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I', signature, caller);
      END IF;
    END LOOP;
    IF fn.description IS NOT NULL THEN
      EXECUTE format('COMMENT ON FUNCTION %s IS %L', signature, fn.description);
    END IF;
  END LOOP;
END
$move_rpc$;

NOTIFY pgrst, 'reload schema';
