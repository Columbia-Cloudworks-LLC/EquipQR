-- ID-014. Match the reviewed grant and record the grant, reason and receipt
-- atomically. Serializing on the organization also covers the first grant.
CREATE OR REPLACE FUNCTION "public"."grant_support_access"("p_organization_id" "uuid", "p_granted_by" "uuid", "p_operator_ids" "uuid"[], "p_duration_hours" integer, "p_source" "text", "p_ticket_ref" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_grant_id uuid;
  v_expires_at timestamptz;
  v_open record;
  v_extended boolean := false;
  v_operator uuid;
  v_granted_count integer := 0;
BEGIN
  IF p_duration_hours NOT IN (24, 72, 168) THEN
    RAISE EXCEPTION 'Duration must be 24, 72, or 168 hours' USING ERRCODE = '22023';
  END IF;

  IF p_operator_ids IS NULL OR cardinality(p_operator_ids) = 0 THEN
    RAISE EXCEPTION 'No EquipQR Support accounts are configured' USING ERRCODE = '22023';
  END IF;

  PERFORM 1 FROM public.organizations o WHERE o.id = p_organization_id FOR UPDATE;

  IF NOT EXISTS (
    SELECT 1 FROM public.organization_members om
    WHERE om.organization_id = p_organization_id
      AND om.user_id = p_granted_by
      AND om.role = 'owner'
      AND om.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Only the organization owner can grant support access' USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.organization_members om
    WHERE om.organization_id = p_organization_id
      AND om.user_id = ANY (p_operator_ids)
      AND om.status = 'active'
      AND om.role NOT IN ('owner', 'admin')
  ) THEN
    RAISE EXCEPTION 'Configured support operator already has a non-admin active membership in this organization'
      USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = ANY (p_operator_ids)
  ) THEN
    RAISE EXCEPTION 'No configured EquipQR Support accounts have an active profile'
      USING ERRCODE = '22023';
  END IF;

  v_expires_at := now() + make_interval(hours => p_duration_hours);

  SELECT g.id, g.expires_at INTO v_open
  FROM public.organization_support_grants g
  WHERE g.organization_id = p_organization_id
    AND g.revoked_at IS NULL
  FOR UPDATE;

  IF v_open.id IS NOT NULL AND v_open.expires_at > now() THEN
    v_expires_at := GREATEST(v_open.expires_at, v_expires_at);
    UPDATE public.organization_support_grants
    SET expires_at = v_expires_at,
        granted_at = now(),
        granted_by = p_granted_by,
        source = p_source,
        ticket_ref = COALESCE(p_ticket_ref, ticket_ref)
    WHERE id = v_open.id;
    v_grant_id := v_open.id;
    v_extended := true;
  ELSE
    IF v_open.id IS NOT NULL THEN
      UPDATE public.organization_support_grants
      SET revoked_at = expires_at
      WHERE id = v_open.id;
    END IF;

    INSERT INTO public.organization_support_grants (
      organization_id, granted_by, expires_at, source, ticket_ref
    )
    VALUES (p_organization_id, p_granted_by, v_expires_at, p_source, p_ticket_ref)
    RETURNING id INTO v_grant_id;
  END IF;

  PERFORM set_config('equipqr.support_access_write', 'on', true);

  DELETE FROM public.organization_members om
  WHERE (
    om.status = 'support'
    AND NOT (om.user_id = ANY (p_operator_ids))
  ) OR (
    om.organization_id = p_organization_id
    AND (
      (om.status = 'support' AND om.support_grant_id IS DISTINCT FROM v_grant_id)
      OR (om.user_id = ANY (p_operator_ids) AND om.status NOT IN ('active', 'support'))
    )
  );

  FOREACH v_operator IN ARRAY p_operator_ids
  LOOP
    INSERT INTO public.organization_members (
      organization_id, user_id, role, status, access_source, support_grant_id
    )
    SELECT p_organization_id, v_operator, 'admin', 'support', 'support', v_grant_id
    WHERE EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = v_operator)
    ON CONFLICT (organization_id, user_id) DO UPDATE
      SET role = 'admin',
          status = 'support',
          access_source = 'support',
          support_grant_id = EXCLUDED.support_grant_id,
          can_manage_quickbooks = false
      WHERE public.organization_members.status <> 'active';
  END LOOP;

  PERFORM set_config('equipqr.support_access_write', 'off', true);

  PERFORM public.reconcile_support_operators(p_operator_ids);

  SELECT count(*)::integer INTO v_granted_count
  FROM public.organization_members om
  WHERE om.organization_id = p_organization_id
    AND om.user_id = ANY (p_operator_ids)
    AND (
      (om.status = 'support' AND om.support_grant_id = v_grant_id)
      OR (om.status = 'active' AND om.role IN ('owner', 'admin'))
    );

  IF v_granted_count = 0 THEN
    RAISE EXCEPTION 'No configured EquipQR Support accounts could be granted access'
      USING ERRCODE = '22023';
  END IF;

  RETURN jsonb_build_object(
    'grant_id', v_grant_id,
    'expires_at', v_expires_at,
    'extended', v_extended
  );
END;
$$;

CREATE OR REPLACE FUNCTION "public"."grant_support_with_reason"("p_organization_id" "uuid", "p_granted_by" "uuid", "p_operator_ids" "uuid"[], "p_duration_hours" integer, "p_source" "text", "p_ticket_ref" "text", "p_reason" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  result jsonb;
  h jsonb := current_setting('request.headers',true)::jsonb;
  k uuid := (h->>'idempotency-key')::uuid;
  expected text := h->>'x-expected-version';
  version_at timestamptz;
  digest text := md5(jsonb_build_array(p_duration_hours,p_source,p_ticket_ref,p_reason,p_operator_ids)::text);
  prior public.mutation_receipts;
BEGIN
  IF coalesce(length(btrim(p_reason)),0) NOT BETWEEN 3 AND 240 THEN RAISE EXCEPTION 'Reason required'; END IF;
  IF k IS NULL OR expected IS NULL THEN
    RAISE EXCEPTION 'Request key and reviewed grant version required' USING ERRCODE='22023';
  END IF;
  PERFORM 1 FROM public.organizations WHERE id=p_organization_id FOR UPDATE;
  SELECT * INTO prior FROM public.mutation_receipts WHERE kind='support'
    AND scope_id=p_organization_id AND actor_id=p_granted_by AND request_key=k::text;
  IF FOUND THEN
    IF prior.fingerprint <> digest THEN RAISE EXCEPTION 'Conflicting grant request' USING ERRCODE='PT409'; END IF;
    RETURN prior.result || '{"replayed":true}'::jsonb;
  END IF;
  SELECT granted_at INTO version_at FROM public.organization_support_grants
    WHERE organization_id=p_organization_id AND revoked_at IS NULL AND expires_at>now() FOR UPDATE;
  IF version_at IS DISTINCT FROM nullif(expected,'none')::timestamptz THEN
    RAISE EXCEPTION 'Support grant changed' USING ERRCODE='PT409';
  END IF;
  result := public.grant_support_access(p_organization_id,p_granted_by,p_operator_ids,p_duration_hours,p_source,p_ticket_ref);
  INSERT INTO public.support_access_events(grant_id,organization_id,actor_id,operator_ids,event,reason)
  VALUES ((result->>'grant_id')::uuid,p_organization_id,p_granted_by,p_operator_ids,
    CASE WHEN (result->>'extended')::boolean THEN 'extend' ELSE 'grant' END,btrim(p_reason));
  INSERT INTO public.mutation_receipts(kind,scope_id,actor_id,request_key,fingerprint,result)
    VALUES ('support',p_organization_id,p_granted_by,k::text,digest,result);
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION "public"."revoke_support_access"("p_organization_id" "uuid") RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_revoked integer;
BEGIN
  IF v_user_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.organization_members om
    WHERE om.organization_id = p_organization_id
      AND om.user_id = v_user_id
      AND om.role = 'owner'
      AND om.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Only the organization owner can revoke support access' USING ERRCODE = '42501';
  END IF;

  PERFORM 1 FROM public.organizations WHERE id=p_organization_id FOR UPDATE;
  UPDATE public.organization_support_grants
  SET revoked_at = now(),
      revoked_by = v_user_id
  WHERE organization_id = p_organization_id
    AND revoked_at IS NULL
    AND granted_at=(current_setting('request.headers',true)::jsonb->>'x-expected-version')::timestamptz;
  GET DIAGNOSTICS v_revoked = ROW_COUNT;

  IF v_revoked=0 THEN RETURN false; END IF;
  DELETE FROM public.organization_members
  WHERE organization_id = p_organization_id
    AND status = 'support';

  RETURN v_revoked > 0;
END;
$$;

-- ID-026. Recheck permissions before reading receipts. Count quota only for
-- the winning job. Keep the receipt even after the job/log has been cleaned up.
CREATE OR REPLACE FUNCTION "public"."enqueue_export_job"("p_organization_id" "uuid", "p_report_type" "text", "p_payload" "jsonb" DEFAULT '{}'::"jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $_$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_log_id uuid;
  v_msg_id bigint;
  v_allowed boolean;
  v_is_admin boolean;
  v_team_ids uuid[];
  v_client_team_ids uuid[];
  v_sanitized_payload jsonb;
  k uuid := (p_payload->>'requestId')::uuid;
  digest text := md5(jsonb_build_array(p_report_type,p_payload)::text);
  prior public.mutation_receipts;
  result jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_org_member(v_user_id, p_organization_id) THEN
    RAISE EXCEPTION 'Access denied: not an active organization member'
      USING ERRCODE = '42501';
  END IF;

  IF p_report_type NOT IN ('equipment', 'work-orders') THEN
    RAISE EXCEPTION 'Unsupported async report type: %', p_report_type
      USING ERRCODE = '22023';
  END IF;

  v_is_admin := public.is_org_admin(v_user_id, p_organization_id);

  IF p_report_type = 'equipment' AND NOT v_is_admin THEN
    RAISE EXCEPTION 'Access denied: organization admin required for equipment export'
      USING ERRCODE = '42501';
  END IF;

  v_sanitized_payload := COALESCE(p_payload, '{}'::jsonb);

  IF p_report_type = 'work-orders' THEN
    IF v_is_admin THEN
      IF jsonb_typeof(v_sanitized_payload -> 'accessibleTeamIds') = 'array' THEN
        SELECT COALESCE(array_agg(value::uuid), ARRAY[]::uuid[])
        INTO v_client_team_ids
        FROM jsonb_array_elements_text(v_sanitized_payload -> 'accessibleTeamIds') AS value
        WHERE value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

        v_sanitized_payload := jsonb_set(
          v_sanitized_payload,
          '{accessibleTeamIds}',
          to_jsonb(v_client_team_ids),
          true
        );
      ELSE
        v_sanitized_payload := v_sanitized_payload - 'accessibleTeamIds';
      END IF;
    ELSE
      SELECT COALESCE(array_agg(tm.team_id), ARRAY[]::uuid[])
      INTO v_team_ids
      FROM public.team_members tm
      JOIN public.teams t ON t.id = tm.team_id
      WHERE tm.user_id = v_user_id
        AND t.organization_id = p_organization_id
        AND tm.role IN (
          'requestor'::public.team_member_role,
          'viewer'::public.team_member_role
        );

      IF jsonb_typeof(v_sanitized_payload -> 'accessibleTeamIds') = 'array' THEN
        SELECT COALESCE(array_agg(value::uuid), ARRAY[]::uuid[])
        INTO v_client_team_ids
        FROM jsonb_array_elements_text(v_sanitized_payload -> 'accessibleTeamIds') AS value
        WHERE value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

        v_team_ids := ARRAY(
          SELECT unnest(v_team_ids)
          INTERSECT
          SELECT unnest(v_client_team_ids)
        );
      END IF;

      IF cardinality(v_team_ids) = 0 THEN
        RETURN jsonb_build_object(
          'success', false,
          'code', 'forbidden',
          'error', 'Access denied: no team-scoped work order export permission'
        );
      END IF;

      v_sanitized_payload := jsonb_set(
        v_sanitized_payload,
        '{accessibleTeamIds}',
        to_jsonb(v_team_ids),
        true
      );
    END IF;
  END IF;

  IF k IS NULL THEN RAISE EXCEPTION 'Export request key required' USING ERRCODE='22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('exports:'||p_organization_id||':'||v_user_id,0));
  SELECT * INTO prior FROM public.mutation_receipts
  WHERE kind='export' AND scope_id=p_organization_id AND actor_id=v_user_id AND request_key=k::text;
  IF FOUND THEN
    IF prior.fingerprint <> digest THEN RAISE EXCEPTION 'Conflicting export request' USING ERRCODE='PT409'; END IF;
    RETURN prior.result;
  END IF;
  SELECT public.check_export_rate_limit(v_user_id, p_organization_id) INTO v_allowed;
  IF NOT COALESCE(v_allowed, false) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'rate_limited',
      'error', 'Rate limit exceeded. Please wait before requesting another export.'
    );
  END IF;

  INSERT INTO public.export_request_log (
    user_id,
    organization_id,
    report_type,
    row_count,
    status,
    job_mode,
    delivery,
    request_payload
  ) VALUES (
    v_user_id,
    p_organization_id,
    p_report_type,
    0,
    'pending',
    'async',
    'storage',
    v_sanitized_payload
  )
  RETURNING id INTO v_log_id;

  SELECT send INTO v_msg_id
  FROM pgmq_public.send(
    'exports',
    jsonb_build_object(
      'export_log_id', v_log_id,
      'organization_id', p_organization_id,
      'user_id', v_user_id,
      'report_type', p_report_type
    ),
    0
  ) AS send
  LIMIT 1;

  UPDATE public.export_request_log
  SET pgmq_msg_id = v_msg_id
  WHERE id = v_log_id;

  result := jsonb_build_object(
    'success', true,
    'jobId', v_log_id,
    'status', 'pending',
    'pgmqMsgId', v_msg_id
  );
  INSERT INTO public.mutation_receipts(kind,scope_id,actor_id,request_key,fingerprint,result)
    VALUES ('export',p_organization_id,v_user_id,k::text,digest,result);
  RETURN result;
END;
$_$;
