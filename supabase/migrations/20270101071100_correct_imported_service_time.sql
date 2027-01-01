-- rpc-authenticated-grant-allowed: replace_historical_work_order_timeline
-- Preserve the existing function signature, permissions and validation for other timelines.
CREATE OR REPLACE FUNCTION "public"."replace_historical_work_order_timeline"("p_work_order_id" "uuid", "p_organization_id" "uuid", "p_events" "jsonb", "p_skip_audit" boolean DEFAULT false) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_work_order public.work_orders%ROWTYPE;
  v_event jsonb;
  v_event_count integer;
  v_index integer;
  v_previous_status public.work_order_status;
  v_old_status public.work_order_status;
  v_new_status public.work_order_status;
  v_changed_at timestamptz;
  v_reason text;
  v_assignee_id uuid;
  v_allowed public.work_order_status[];
  v_last_changed_at timestamptz;
  v_acceptance_date timestamptz;
  v_completed_date timestamptz;
  v_assignee public.work_orders.assignee_id%TYPE;
  v_metadata jsonb;
BEGIN
  IF p_organization_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Organization is required');
  END IF;

  IF NOT public.is_org_operational_admin(auth.uid(), p_organization_id) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Permission denied');
  END IF;

  SELECT *
  INTO v_work_order
  FROM public.work_orders
  WHERE id = p_work_order_id
    AND organization_id = p_organization_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Work order not found');
  END IF;

  IF NOT v_work_order.is_historical THEN
    RETURN jsonb_build_object('success', false, 'error', 'Timeline editing is only allowed for historical work orders');
  END IF;

  IF p_events IS NULL OR jsonb_typeof(p_events) <> 'array' OR jsonb_array_length(p_events) = 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Timeline events are required');
  END IF;

  v_event_count := jsonb_array_length(p_events);

  -- Paper imports have one completion, no submission or assignment event.
  -- Correct only the service time, preserving the original actor, performer,
  -- reason, entry date and history row. Ordinary transition rules stay intact.
  IF v_event_count = 1 AND p_events->0->>'new_status' = 'completed'
     AND v_work_order.status = 'completed'
     AND v_work_order.is_historical IS TRUE
     AND p_skip_audit IS FALSE
     AND p_events->0->>'old_status' IS NULL
     AND p_events->0->>'assignee_id' IS NULL THEN
    v_changed_at := NULLIF(p_events->0->>'changed_at', '')::timestamptz;
    IF v_changed_at IS NULL OR NOT isfinite(v_changed_at) THEN
      RETURN jsonb_build_object('success', false, 'error', 'A valid service date is required');
    END IF;

    UPDATE public.work_order_status_history AS h
       SET changed_at = v_changed_at
     WHERE h.work_order_id = p_work_order_id
       AND h.old_status IS NULL AND h.new_status = 'completed'
       AND h.is_historical_creation IS TRUE
       AND NOT EXISTS (
         SELECT 1 FROM public.work_order_status_history other
         WHERE other.work_order_id = h.work_order_id AND other.id <> h.id
       );

    IF NOT FOUND THEN
      RETURN jsonb_build_object('success', false, 'error', 'The timeline changed. Reload the work order and try again.');
    END IF;

    UPDATE public.work_orders
       SET historical_start_date = v_changed_at, completed_date = v_changed_at
     WHERE id = p_work_order_id AND organization_id = p_organization_id;

    -- The normal equipment trigger only handles a transition to completed.
    -- A correction can move this PM behind another qualifying work order.
    IF v_work_order.has_pm OR v_work_order.pm_required THEN
      PERFORM 1 FROM public.equipment
       WHERE id = v_work_order.equipment_id AND organization_id = p_organization_id
       FOR UPDATE;

      UPDATE public.equipment AS e
         SET last_maintenance = latest.serviced,
             last_maintenance_work_order_id = latest.id,
             updated_at = now()
        FROM (
          SELECT w.id, w.completed_date::date AS serviced
            FROM public.work_orders AS w
           WHERE w.organization_id = p_organization_id
             AND w.equipment_id = v_work_order.equipment_id
             AND w.status = 'completed' AND w.completed_date IS NOT NULL
             AND (w.has_pm OR w.pm_required)
           ORDER BY w.completed_date DESC, w.id
           LIMIT 1
        ) AS latest
       WHERE e.id = v_work_order.equipment_id AND e.organization_id = p_organization_id
         -- Leave a newer, independently entered maintenance date intact.
         AND (e.last_maintenance_work_order_id = p_work_order_id
              OR e.last_maintenance IS NULL OR latest.serviced > e.last_maintenance)
         AND (e.last_maintenance, e.last_maintenance_work_order_id)
             IS DISTINCT FROM (latest.serviced, latest.id);
    END IF;

    PERFORM public.log_audit_entry(
      p_organization_id, 'work_order', p_work_order_id, v_work_order.title, 'UPDATE',
      jsonb_build_object('completed_date', jsonb_build_object(
        'old', v_work_order.completed_date, 'new', v_changed_at
      )),
      jsonb_build_object('source', 'historical_timeline_editor', 'service_date_corrected', true)
    );

    RETURN jsonb_build_object(
      'success', true, 'work_order_id', p_work_order_id, 'event_count', 1, 'status', 'completed'
    );
  END IF;

  v_previous_status := NULL;
  v_last_changed_at := NULL;
  v_acceptance_date := NULL;
  v_completed_date := NULL;
  v_assignee := NULL;

  FOR v_index IN 0..(v_event_count - 1) LOOP
    v_event := p_events -> v_index;
    v_old_status := NULLIF(v_event ->> 'old_status', '')::public.work_order_status;
    v_new_status := NULLIF(v_event ->> 'new_status', '')::public.work_order_status;
    v_changed_at := NULLIF(v_event ->> 'changed_at', '')::timestamptz;
    v_reason := NULLIF(v_event ->> 'reason', '');
    v_assignee_id := NULLIF(v_event ->> 'assignee_id', '')::uuid;

    IF v_new_status IS NULL OR v_changed_at IS NULL THEN
      RETURN jsonb_build_object('success', false, 'error', 'Each timeline event requires new_status and changed_at');
    END IF;

    IF v_index = 0 AND v_new_status <> 'submitted' THEN
      RETURN jsonb_build_object('success', false, 'error', 'Timeline must begin with submitted');
    END IF;

    IF v_old_status IS DISTINCT FROM v_previous_status THEN
      RETURN jsonb_build_object('success', false, 'error', 'Timeline event chain is inconsistent');
    END IF;

    IF v_previous_status IS NULL THEN
      IF v_old_status IS NOT NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'First timeline event must start from created state');
      END IF;
    ELSE
      v_allowed := public.historical_timeline_allowed_next_statuses(v_previous_status);
      IF NOT (v_new_status = ANY (v_allowed)) THEN
        RETURN jsonb_build_object(
          'success', false,
          'error', format('Invalid transition from %s to %s', v_previous_status, v_new_status)
        );
      END IF;
    END IF;

    IF v_new_status = 'assigned' AND v_assignee_id IS NULL THEN
      RETURN jsonb_build_object('success', false, 'error', 'Assigned events require an assignee');
    END IF;

    IF v_assignee_id IS NOT NULL
       AND NOT public.is_valid_work_order_assignee(
         v_work_order.equipment_id,
         v_work_order.organization_id,
         v_assignee_id
       ) THEN
      RETURN jsonb_build_object('success', false, 'error', 'Assignee is not valid for this work order');
    END IF;

    IF v_last_changed_at IS NOT NULL AND v_changed_at < v_last_changed_at THEN
      RETURN jsonb_build_object('success', false, 'error', 'Timeline events must be in chronological order');
    END IF;

    IF v_new_status = 'accepted'
       OR (v_new_status IN ('assigned', 'in_progress') AND v_assignee_id IS NOT NULL) THEN
      v_acceptance_date := COALESCE(v_acceptance_date, v_changed_at);
    END IF;

    IF v_new_status = 'assigned' AND v_assignee_id IS NOT NULL THEN
      v_assignee := v_assignee_id;
    END IF;

    IF v_new_status = 'completed' THEN
      v_completed_date := v_changed_at;
    ELSIF v_new_status IN ('submitted', 'accepted', 'assigned', 'in_progress', 'on_hold') THEN
      v_completed_date := NULL;
    END IF;

    v_previous_status := v_new_status;
    v_last_changed_at := v_changed_at;
  END LOOP;

  DELETE FROM public.work_order_status_history
  WHERE work_order_id = p_work_order_id;

  v_previous_status := NULL;

  FOR v_index IN 0..(v_event_count - 1) LOOP
    v_event := p_events -> v_index;
    v_old_status := NULLIF(v_event ->> 'old_status', '')::public.work_order_status;
    v_new_status := NULLIF(v_event ->> 'new_status', '')::public.work_order_status;
    v_changed_at := NULLIF(v_event ->> 'changed_at', '')::timestamptz;
    v_reason := COALESCE(NULLIF(v_event ->> 'reason', ''), 'Historical status recorded');
    v_assignee_id := NULLIF(v_event ->> 'assignee_id', '')::uuid;

    v_metadata := '{}'::jsonb;
    IF v_new_status = 'assigned' AND v_assignee_id IS NOT NULL THEN
      v_metadata := jsonb_build_object('assignee_id', v_assignee_id);
    END IF;

    INSERT INTO public.work_order_status_history (
      work_order_id,
      old_status,
      new_status,
      changed_by,
      changed_at,
      reason,
      metadata,
      is_historical_creation
    ) VALUES (
      p_work_order_id,
      v_old_status,
      v_new_status,
      auth.uid(),
      v_changed_at,
      v_reason,
      v_metadata,
      true
    );

    v_previous_status := v_new_status;
  END LOOP;

  PERFORM set_config('equipqr.skip_work_order_status_log', 'true', true);

  UPDATE public.work_orders
  SET
    status = v_previous_status,
    assignee_id = v_assignee,
    created_date = (p_events -> 0 ->> 'changed_at')::timestamptz,
    historical_start_date = (p_events -> 0 ->> 'changed_at')::timestamptz,
    acceptance_date = v_acceptance_date,
    completed_date = v_completed_date,
    updated_at = NOW()
  WHERE id = p_work_order_id;

  PERFORM set_config('equipqr.skip_work_order_status_log', 'false', true);

  IF NOT p_skip_audit THEN
    PERFORM public.log_audit_entry(
      v_work_order.organization_id,
      'work_order',
      p_work_order_id,
      v_work_order.title,
      'UPDATE',
      jsonb_build_object(
        'timeline', jsonb_build_object(
          'old', NULL,
          'new', jsonb_build_object('event_count', v_event_count)
        )
      ),
      jsonb_build_object(
        'timeline_replaced', true,
        'event_count', v_event_count,
        'source', 'historical_timeline_editor'
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'work_order_id', p_work_order_id,
    'event_count', v_event_count,
    'status', v_previous_status
  );

EXCEPTION WHEN OTHERS THEN
  PERFORM set_config('equipqr.skip_work_order_status_log', 'false', true);
  RETURN jsonb_build_object(
    'success', false,
    'error', 'Failed to replace historical timeline: ' || SQLERRM
  );
END;
$$;
