-- A CSV, an assigned ticket and a dashboard read follow the same cutoff.
create function service_passport.is_live_equipment(equipment uuid)
returns boolean language sql stable set search_path = '' as $$
  select not exists (
    select 1 from service_passport.custody c
    where c.equipment_id=equipment and (c.released_at is not null or c.scheduled_at<=now() or c.abandoned_at is not null)
  )
$$;
revoke execute on function service_passport.is_live_equipment(uuid) from public, anon, authenticated;

create or replace function service_passport.service_tag_team_access(org uuid, team uuid, equipment uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_org_operational_admin(auth.uid(), org)
    or (public.is_org_member(auth.uid(), org)
      and exists (select 1 from public.team_members m join public.teams t on t.id=m.team_id
                  where m.user_id=auth.uid() and t.organization_id=org and t.id=team)
      and service_passport.is_live_equipment(equipment))
$$;

CREATE OR REPLACE FUNCTION "public"."can_access_work_order_costs"("p_work_order_id" "uuid", "p_user_id" "uuid" DEFAULT "auth"."uid"()) RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.work_orders wo
    LEFT JOIN public.equipment e ON e.id = wo.equipment_id
    WHERE wo.id = p_work_order_id
      AND (
        public.is_org_operational_admin(p_user_id, wo.organization_id)
        OR (
          public.is_org_member(p_user_id, wo.organization_id)
          AND service_passport.is_live_equipment(wo.equipment_id)
          AND (
            wo.assignee_id = p_user_id
            OR (
              e.team_id IS NOT NULL
              AND EXISTS (
                SELECT 1
                FROM public.team_members tm
                WHERE tm.team_id = e.team_id
                  AND tm.user_id = p_user_id
                  AND tm.role::text IN ('owner', 'manager', 'technician')
              )
            )
          )
        )
      )
  );
$$;

-- Replace the old signature so existing named/defaulted calls remain unambiguous.
drop function public.export_work_orders_csv_rows(uuid,text[],text,uuid,text,timestamptz,timestamptz,uuid[],integer);
CREATE OR REPLACE FUNCTION "public"."export_work_orders_csv_rows"("p_organization_id" "uuid", "p_columns" "text"[] DEFAULT ARRAY['title'::"text", 'status'::"text", 'priority'::"text", 'assignee_name'::"text", 'team_name'::"text", 'equipment_name'::"text", 'created_date'::"text"], "p_status" "text" DEFAULT NULL::"text", "p_team_id" "uuid" DEFAULT NULL::"uuid", "p_priority" "text" DEFAULT NULL::"text", "p_date_from" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_date_to" timestamp with time zone DEFAULT NULL::timestamp with time zone, "p_accessible_team_ids" "uuid"[] DEFAULT NULL::"uuid"[], "p_limit" integer DEFAULT 50000, "p_export_job_id" uuid DEFAULT NULL) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 50000), 1), 50000);
  v_actor uuid := auth.uid();
  v_is_admin boolean;
  v_team_ids uuid[];
  v_rows jsonb;
BEGIN
  -- The queue worker has no user session. Resolve the original requester
  -- from a running job and recheck their membership at execution time.
  IF p_export_job_id IS NOT NULL THEN
    IF auth.role() IS DISTINCT FROM 'service_role' THEN
      RAISE EXCEPTION 'Worker access required' USING ERRCODE = '42501';
    END IF;
    SELECT j.user_id INTO v_actor FROM public.export_request_log j
    WHERE j.id=p_export_job_id AND j.organization_id=p_organization_id
      AND j.job_mode='async' AND j.report_type='work-orders' AND j.status='processing';
  END IF;

  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_org_member(v_actor, p_organization_id) THEN
    RAISE EXCEPTION 'Access denied: not an active organization member'
      USING ERRCODE = '42501';
  END IF;

  v_is_admin := public.is_org_admin(v_actor, p_organization_id);

  IF NOT v_is_admin THEN
    -- Scoped exporters (requestor/viewer) — intersect client team list with
    -- real memberships so callers cannot widen scope.
    SELECT COALESCE(array_agg(tm.team_id), ARRAY[]::uuid[])
    INTO v_team_ids
    FROM public.team_members tm
    JOIN public.teams t ON t.id = tm.team_id
    WHERE tm.user_id = v_actor
      AND t.organization_id = p_organization_id
      AND tm.role IN ('requestor'::public.team_member_role, 'viewer'::public.team_member_role);

    IF p_accessible_team_ids IS NOT NULL THEN
      v_team_ids := ARRAY(
        SELECT unnest(v_team_ids)
        INTERSECT
        SELECT unnest(p_accessible_team_ids)
      );
    END IF;

    IF cardinality(v_team_ids) = 0 THEN
      RETURN '[]'::jsonb;
    END IF;
  ELSE
    v_team_ids := p_accessible_team_ids;
  END IF;

  SELECT COALESCE(jsonb_agg(row_to_json(shaped)::jsonb ORDER BY shaped.created_date DESC), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT
      wo.id,
      wo.title,
      wo.description,
      wo.status,
      wo.priority,
      wo.assignee_name,
      t.name AS team_name,
      eq.name AS equipment_name,
      wo.created_date,
      wo.due_date,
      wo.completed_date,
      wo.estimated_hours,
      wo.has_pm
    FROM public.work_orders wo
    LEFT JOIN public.equipment eq ON eq.id = wo.equipment_id
    LEFT JOIN public.teams t ON t.id = eq.team_id
    WHERE wo.organization_id = p_organization_id
      AND eq.organization_id = p_organization_id
      AND (v_is_admin OR service_passport.is_live_equipment(eq.id))
      AND (v_team_ids IS NULL OR eq.team_id = ANY (v_team_ids))
      AND (p_status IS NULL OR wo.status::text = p_status)
      AND (p_team_id IS NULL OR eq.team_id = p_team_id)
      AND (p_priority IS NULL OR wo.priority::text = p_priority)
      AND (p_date_from IS NULL OR wo.created_date >= p_date_from)
      AND (p_date_to IS NULL OR wo.created_date <= p_date_to)
    ORDER BY wo.created_date DESC
    LIMIT v_limit
  ) shaped;

  RETURN (
    SELECT COALESCE(jsonb_agg(
      (
        SELECT jsonb_object_agg(key, value)
        FROM jsonb_each(row_obj)
        WHERE key = ANY (p_columns || ARRAY['id']::text[])
      )
    ), '[]'::jsonb)
    FROM jsonb_array_elements(v_rows) AS row_obj
  );
END;
$$;

revoke all on function public.export_work_orders_csv_rows(uuid,text[],text,uuid,text,timestamptz,timestamptz,uuid[],integer,uuid) from public, anon, authenticated;
-- rpc-authenticated-grant-allowed: export_work_orders_csv_rows
GRANT EXECUTE ON FUNCTION public.export_work_orders_csv_rows(uuid,text[],text,uuid,text,timestamptz,timestamptz,uuid[],integer,uuid) TO authenticated;
grant execute on function public.export_work_orders_csv_rows(uuid,text[],text,uuid,text,timestamptz,timestamptz,uuid[],integer,uuid) to service_role;
comment on function public.export_work_orders_csv_rows(uuid,text[],text,uuid,text,timestamptz,timestamptz,uuid[],integer,uuid) is 'Exports authorized work orders. Queued exports recheck the request owner and current custody.';
notify pgrst, 'reload schema';
