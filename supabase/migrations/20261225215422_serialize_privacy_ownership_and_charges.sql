-- Retain request receipts past entity deletion. External delivery claims use
-- the same tenant/actor/kind namespace, never a caller-supplied result.
create table public.mutation_receipts (
  kind text not null,
  scope_id uuid not null,
  actor_id uuid not null,
  request_key text not null check (length(request_key) between 1 and 512),
  fingerprint text not null,
  result jsonb not null default '{}',
  created_at timestamptz not null default now(),
  primary key (kind, scope_id, actor_id, request_key)
);
alter table public.mutation_receipts enable row level security;
revoke all on public.mutation_receipts from public, anon, authenticated;
grant select, insert, update, delete on public.mutation_receipts to service_role;

-- ID-001. Lock and check the exact version authorized by the caller before
-- deleting anything. Every SQL step, event and status change commits together.
CREATE OR REPLACE FUNCTION "public"."fulfill_dsr_deletion"("p_dsr_request_id" "uuid", "p_admin_user_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_dsr record;
  v_admin_email text;
  v_step_count integer := 0;
  v_rows integer;
  v_results jsonb := '[]'::jsonb;
  v_prep jsonb;
BEGIN
  SELECT * INTO v_dsr
  FROM public.dsr_requests
  WHERE id = p_dsr_request_id
    AND organization_id = (current_setting('request.headers',true)::jsonb->>'x-organization-id')::uuid
    AND updated_at = (current_setting('request.headers',true)::jsonb->>'x-expected-version')::timestamptz
    FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'DSR version conflict' USING ERRCODE = 'PT409';
  END IF;

  IF v_dsr.status != 'processing' THEN
    RAISE EXCEPTION 'DSR request must be in processing state, current: %', v_dsr.status;
  END IF;

  IF v_dsr.request_type != 'deletion' THEN
    RAISE EXCEPTION 'Fulfillment engine only handles deletion requests, got: %', v_dsr.request_type;
  END IF;

  SELECT email INTO v_admin_email FROM auth.users WHERE id = p_admin_user_id;

  -- Step 1: Anonymize audit log entries (email redaction)
  SELECT public.anonymize_audit_log_for_user(v_dsr.requester_email) INTO v_rows;
  v_step_count := v_step_count + 1;
  v_results := v_results || jsonb_build_object(
    'step', v_step_count, 'domain', 'audit_log', 'action', 'anonymized', 'rows_affected', v_rows
  );
  INSERT INTO public.dsr_request_events (
    dsr_request_id, event_type, actor_id, actor_email, summary, details
  ) VALUES (
    p_dsr_request_id, 'fulfillment_step_completed', p_admin_user_id, v_admin_email,
    'Audit log entries anonymized',
    jsonb_build_object('domain', 'audit_log', 'rows_anonymized', v_rows)
  );

  -- Step 2: SQL prep via prepare_account_deletion when user_id is known
  IF v_dsr.user_id IS NOT NULL THEN
    v_prep := public.prepare_account_deletion(v_dsr.user_id, p_dsr_request_id, p_admin_user_id);
    v_step_count := v_step_count + 1;
    v_results := v_results || jsonb_build_object(
      'step', v_step_count,
      'domain', 'account_deletion_prep',
      'action', 'prepared',
      'details', v_prep
    );
  ELSE
    -- Email-only DSR without linked auth user
    DELETE FROM public.organization_invitations WHERE email = v_dsr.requester_email;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_step_count := v_step_count + 1;
    v_results := v_results || jsonb_build_object(
      'step', v_step_count, 'domain', 'organization_invitations', 'action', 'deleted', 'rows_affected', v_rows
    );
    INSERT INTO public.dsr_request_events (
      dsr_request_id, event_type, actor_id, actor_email, summary, details
    ) VALUES (
      p_dsr_request_id, 'fulfillment_step_completed', p_admin_user_id, v_admin_email,
      'Invitation records deleted',
      jsonb_build_object('domain', 'organization_invitations', 'rows_deleted', v_rows)
    );
  END IF;

  -- Step 3: export_request_log cleanup by user_id or org scope when unlinked
  IF v_dsr.user_id IS NOT NULL THEN
    DELETE FROM public.export_request_log WHERE user_id = v_dsr.user_id;
  ELSIF v_dsr.organization_id IS NOT NULL THEN
    DELETE FROM public.export_request_log
    WHERE organization_id = v_dsr.organization_id
      AND user_id IS NULL;
  END IF;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  v_step_count := v_step_count + 1;
  v_results := v_results || jsonb_build_object(
    'step', v_step_count, 'domain', 'export_request_log', 'action', 'deleted', 'rows_affected', v_rows
  );
  INSERT INTO public.dsr_request_events (
    dsr_request_id, event_type, actor_id, actor_email, summary, details
  ) VALUES (
    p_dsr_request_id, 'fulfillment_step_completed', p_admin_user_id, v_admin_email,
    'Export request log records deleted',
    jsonb_build_object('domain', 'export_request_log', 'rows_deleted', v_rows)
  );

  INSERT INTO public.dsr_request_events (
    dsr_request_id, event_type, actor_id, actor_email, summary, details
  ) VALUES (
    p_dsr_request_id, 'fulfillment_step_completed', p_admin_user_id, v_admin_email,
    'All automated SQL fulfillment steps completed',
    jsonb_build_object(
      'total_steps', v_step_count,
      'results', v_results,
      'note', 'Storage cleanup and Auth user deletion require delete-account edge function or manual operator steps.'
    )
  );

  UPDATE public.dsr_requests
  SET status = 'completed', completed_at = now(), completed_by = p_admin_user_id,
      checklist_progress = checklist_progress || jsonb_build_object('fulfill_request',
        jsonb_build_object('completed_at',now(),'actor_id',p_admin_user_id,
          'actor_email',v_admin_email,'summary','Deletion fulfillment executed'))
  WHERE id = p_dsr_request_id;

  RETURN jsonb_build_object(
    'success', true,
    'steps_executed', v_step_count,
    'results', v_results,
    'requires_storage_and_auth_completion', v_dsr.user_id IS NOT NULL
  );
END;
$$;

-- ID-002. The request UUID also survives rejection, cancellation and expiry.
create unique index ownership_one_pending on public.ownership_transfer_requests(organization_id)
  where status = 'pending';

CREATE OR REPLACE FUNCTION "public"."initiate_ownership_transfer"("p_organization_id" "uuid", "p_to_user_id" "uuid", "p_transfer_reason" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_from_user_id UUID;
  v_from_user_name TEXT;
  v_to_user_name TEXT;
  v_org_name TEXT;
  v_transfer_id UUID;
  v_existing_pending UUID;
BEGIN
  -- Get current user
  v_from_user_id := auth.uid();

  IF v_from_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not authenticated');
  END IF;

  v_transfer_id := (current_setting('request.headers',true)::jsonb->>'idempotency-key')::uuid;
  IF v_transfer_id IS NULL THEN
    RAISE EXCEPTION 'Transfer request key required';
  END IF;
  PERFORM 1 FROM public.organizations WHERE id = p_organization_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.ownership_transfer_requests
    WHERE id = v_transfer_id AND from_user_id = v_from_user_id AND organization_id = p_organization_id
    AND to_user_id = p_to_user_id AND transfer_reason IS NOT DISTINCT FROM p_transfer_reason) THEN
    RETURN jsonb_build_object('success',true,'transfer_id',v_transfer_id,'message','Transfer already recorded');
  END IF;

  -- Validate caller is the current owner
  IF NOT EXISTS (
    SELECT 1 FROM organization_members
    WHERE organization_id = p_organization_id
      AND user_id = v_from_user_id
      AND role = 'owner'
      AND status = 'active'
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only the current owner can transfer ownership');
  END IF;

  -- Validate target is an active admin in the org
  IF NOT EXISTS (
    SELECT 1 FROM organization_members
    WHERE organization_id = p_organization_id
      AND user_id = p_to_user_id
      AND role = 'admin'
      AND status = 'active'
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Target user must be an active admin in the organization');
  END IF;

  -- Check for existing pending transfer
  UPDATE public.ownership_transfer_requests SET status='expired'
  WHERE organization_id=p_organization_id AND status='pending' AND expires_at <= now();
  SELECT id INTO v_existing_pending
  FROM ownership_transfer_requests
  WHERE organization_id = p_organization_id
    AND status = 'pending'
    AND expires_at > NOW()
  LIMIT 1;

  IF v_existing_pending IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'There is already a pending transfer request for this organization');
  END IF;

  -- Get user names
  SELECT name INTO v_from_user_name
  FROM profiles WHERE id = v_from_user_id;

  SELECT name INTO v_to_user_name
  FROM profiles WHERE id = p_to_user_id;

  -- Get organization name
  SELECT name INTO v_org_name
  FROM organizations WHERE id = p_organization_id;

  -- Create transfer request
  INSERT INTO ownership_transfer_requests (
    id,
    organization_id,
    from_user_id,
    to_user_id,
    from_user_name,
    to_user_name,
    transfer_reason,
    status,
    expires_at
  ) VALUES (
    v_transfer_id,
    p_organization_id,
    v_from_user_id,
    p_to_user_id,
    COALESCE(v_from_user_name, 'Unknown'),
    COALESCE(v_to_user_name, 'Unknown'),
    p_transfer_reason,
    'pending',
    NOW() + INTERVAL '7 days'
  )
  RETURNING id INTO v_transfer_id;

  -- Create notification for target user (GLOBAL - visible across all orgs)
  INSERT INTO notifications (
    organization_id,
    user_id,
    type,
    title,
    message,
    data,
    is_global
  ) VALUES (
    p_organization_id,
    p_to_user_id,
    'ownership_transfer_request',
    'Ownership Transfer Request',
    v_from_user_name || ' wants to transfer ownership of ' || v_org_name || ' to you.',
    jsonb_build_object(
      'transfer_id', v_transfer_id,
      'organization_id', p_organization_id,
      'organization_name', v_org_name,
      'from_user_id', v_from_user_id,
      'from_user_name', v_from_user_name
    ),
    true  -- Mark as global notification
  );

  RETURN jsonb_build_object(
    'success', true,
    'transfer_id', v_transfer_id,
    'message', 'Transfer request sent to ' || v_to_user_name
  );

EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;

CREATE OR REPLACE FUNCTION "public"."respond_to_ownership_transfer"("p_transfer_id" "uuid", "p_accept" boolean, "p_departing_owner_role" "text" DEFAULT 'admin'::"text", "p_response_reason" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_transfer RECORD;
  v_current_user_id UUID;
  v_org_name TEXT;
  v_new_org_id UUID;
  v_from_user_email TEXT;
BEGIN
  v_current_user_id := auth.uid();

  IF v_current_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not authenticated');
  END IF;

  -- Get transfer request
  -- Match the initiation lock order to avoid a race with expiry.
  PERFORM 1 FROM public.organizations o
  JOIN public.ownership_transfer_requests t ON t.organization_id=o.id
  WHERE t.id=p_transfer_id FOR UPDATE OF o;
  SELECT * INTO v_transfer
  FROM ownership_transfer_requests
  WHERE id = p_transfer_id FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Transfer request not found');
  END IF;

  -- Validate caller is the target user
  IF v_transfer.to_user_id != v_current_user_id THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only the target user can respond to this transfer request');
  END IF;

  -- Validate request is still pending
  IF v_transfer.status != 'pending' THEN
    RETURN jsonb_build_object('success', false, 'error', 'This transfer request has already been processed');
  END IF;

  -- Check if expired
  IF v_transfer.expires_at < NOW() THEN
    UPDATE ownership_transfer_requests
    SET status = 'expired'
    WHERE id = p_transfer_id;

    RETURN jsonb_build_object('success', false, 'error', 'This transfer request has expired');
  END IF;

  -- Get organization name
  SELECT name INTO v_org_name
  FROM organizations WHERE id = v_transfer.organization_id;

  IF p_accept THEN
    PERFORM 1 FROM public.organization_members
    WHERE organization_id=v_transfer.organization_id AND status='active'
    AND ((user_id=v_transfer.from_user_id AND role='owner') OR
         (user_id=v_transfer.to_user_id AND role='admin')) ORDER BY user_id FOR UPDATE;
    IF (SELECT count(*) FROM public.organization_members
        WHERE organization_id=v_transfer.organization_id AND status='active'
        AND ((user_id=v_transfer.from_user_id AND role='owner') OR
             (user_id=v_transfer.to_user_id AND role='admin'))) <> 2 THEN
      RAISE EXCEPTION 'Ownership or recipient role changed';
    END IF;
    -- === ACCEPT TRANSFER ===

    -- Check if departing owner needs a new personal org
    -- (if they don't own any other organization)
    IF NOT EXISTS (
      SELECT 1 FROM organization_members om
      WHERE om.user_id = v_transfer.from_user_id
        AND om.role = 'owner'
        AND om.status = 'active'
        AND om.organization_id != v_transfer.organization_id
    ) THEN
      -- Get departing owner's email for org name
      SELECT email INTO v_from_user_email
      FROM profiles WHERE id = v_transfer.from_user_id;

      -- Create new personal organization for departing owner
      INSERT INTO organizations (name, plan, member_count, max_members, features)
      VALUES (
        v_transfer.from_user_name || '''s Organization',
        'free',
        1,
        5,
        ARRAY['Equipment Management', 'Work Orders', 'Team Management']
      )
      RETURNING id INTO v_new_org_id;

      -- Add departing owner as owner of new org
      INSERT INTO organization_members (organization_id, user_id, role, status)
      VALUES (v_new_org_id, v_transfer.from_user_id, 'owner', 'active');
    END IF;

    -- Update departing owner's role (or remove them)
    IF p_departing_owner_role = 'remove' THEN
      DELETE FROM organization_members
      WHERE organization_id = v_transfer.organization_id
        AND user_id = v_transfer.from_user_id;
    ELSE
      UPDATE organization_members
      SET role = p_departing_owner_role
      WHERE organization_id = v_transfer.organization_id
        AND user_id = v_transfer.from_user_id;
    END IF;

    -- Promote new owner
    UPDATE organization_members
    SET role = 'owner'
    WHERE organization_id = v_transfer.organization_id
      AND user_id = v_transfer.to_user_id;

    -- Update transfer request
    UPDATE ownership_transfer_requests
    SET
      status = 'accepted',
      departing_owner_role = p_departing_owner_role,
      response_reason = p_response_reason,
      responded_at = NOW(),
      completed_at = NOW()
    WHERE id = p_transfer_id;

    -- Notify original owner (GLOBAL - visible across all orgs)
    INSERT INTO notifications (
      organization_id,
      user_id,
      type,
      title,
      message,
      data,
      is_global
    ) VALUES (
      v_transfer.organization_id,
      v_transfer.from_user_id,
      'ownership_transfer_accepted',
      'Ownership Transfer Accepted',
      v_transfer.to_user_name || ' has accepted ownership of ' || v_org_name || '.',
      jsonb_build_object(
        'transfer_id', p_transfer_id,
        'organization_id', v_transfer.organization_id,
        'organization_name', v_org_name,
        'new_org_id', v_new_org_id
      ),
      true  -- Mark as global notification
    );

    RETURN jsonb_build_object(
      'success', true,
      'message', 'You are now the owner of ' || v_org_name,
      'new_personal_org_id', v_new_org_id
    );

  ELSE
    -- === REJECT TRANSFER ===

    UPDATE ownership_transfer_requests
    SET
      status = 'rejected',
      response_reason = p_response_reason,
      responded_at = NOW()
    WHERE id = p_transfer_id;

    -- Notify original owner (GLOBAL - visible across all orgs)
    INSERT INTO notifications (
      organization_id,
      user_id,
      type,
      title,
      message,
      data,
      is_global
    ) VALUES (
      v_transfer.organization_id,
      v_transfer.from_user_id,
      'ownership_transfer_rejected',
      'Ownership Transfer Declined',
      v_transfer.to_user_name || ' has declined the ownership transfer for ' || v_org_name || '.',
      jsonb_build_object(
        'transfer_id', p_transfer_id,
        'organization_id', v_transfer.organization_id,
        'organization_name', v_org_name,
        'reason', p_response_reason
      ),
      true  -- Mark as global notification
    );

    RETURN jsonb_build_object(
      'success', true,
      'message', 'Transfer request declined'
    );
  END IF;

EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;

CREATE OR REPLACE FUNCTION "public"."cancel_ownership_transfer"("p_transfer_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_transfer RECORD;
  v_current_user_id UUID;
  v_org_name TEXT;
BEGIN
  v_current_user_id := auth.uid();

  IF v_current_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not authenticated');
  END IF;

  -- Get transfer request
  -- Match the initiation lock order to avoid a race with expiry.
  PERFORM 1 FROM public.organizations o
  JOIN public.ownership_transfer_requests t ON t.organization_id=o.id
  WHERE t.id=p_transfer_id FOR UPDATE OF o;
  SELECT * INTO v_transfer
  FROM ownership_transfer_requests
  WHERE id = p_transfer_id FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Transfer request not found');
  END IF;

  -- Validate caller is the initiator (from_user)
  IF v_transfer.from_user_id != v_current_user_id THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only the initiator can cancel this transfer request');
  END IF;

  -- Validate request is still pending
  IF v_transfer.status != 'pending' THEN
    RETURN jsonb_build_object('success', false, 'error', 'This transfer request has already been processed');
  END IF;

  -- Get organization name
  SELECT name INTO v_org_name
  FROM organizations WHERE id = v_transfer.organization_id;

  -- Cancel the transfer
  UPDATE ownership_transfer_requests
  SET status = 'cancelled', responded_at = NOW()
  WHERE id = p_transfer_id;

  -- Notify target user (GLOBAL - visible across all orgs)
  INSERT INTO notifications (
    organization_id,
    user_id,
    type,
    title,
    message,
    data,
    is_global
  ) VALUES (
    v_transfer.organization_id,
    v_transfer.to_user_id,
    'ownership_transfer_cancelled',
    'Ownership Transfer Cancelled',
    v_transfer.from_user_name || ' has cancelled the ownership transfer request for ' || v_org_name || '.',
    jsonb_build_object(
      'transfer_id', p_transfer_id,
      'organization_id', v_transfer.organization_id,
      'organization_name', v_org_name
    ),
    true  -- Mark as global notification
  );

  RETURN jsonb_build_object(
    'success', true,
    'message', 'Transfer request cancelled'
  );

EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;

-- ID-005. Retain validation and the existing signature for older clients.
-- Unkeyed writes are rejected. Keyed calls share the stock transaction ledger.
CREATE OR REPLACE FUNCTION "public"."adjust_inventory_quantity"("p_item_id" "uuid", "p_delta" integer, "p_reason" "text", "p_work_order_id" "uuid" DEFAULT NULL::"uuid") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_current_quantity INTEGER;
  v_organization_id UUID;
  v_work_order_org_id UUID;
  v_user_id UUID;
BEGIN
  v_user_id := auth.uid();

  IF p_delta IS NULL THEN
    RAISE EXCEPTION 'Inventory adjustment delta cannot be null';
  END IF;

  IF p_delta = 0 THEN
    RAISE EXCEPTION 'Inventory adjustment delta cannot be zero';
  END IF;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'User must be authenticated';
  END IF;

  SELECT quantity_on_hand, organization_id
  INTO v_current_quantity, v_organization_id
  FROM public.inventory_items
  WHERE id = p_item_id
  FOR UPDATE;

  IF v_current_quantity IS NULL THEN
    RAISE EXCEPTION 'Inventory item not found: %', p_item_id;
  END IF;

  IF p_work_order_id IS NOT NULL THEN
    SELECT organization_id
    INTO v_work_order_org_id
    FROM public.work_orders
    WHERE id = p_work_order_id;

    IF v_work_order_org_id IS NULL OR v_work_order_org_id <> v_organization_id THEN
      RAISE EXCEPTION 'Work order does not belong to the inventory item organization';
    END IF;
  END IF;

  -- Parts Managers (and org owners/admins) may adjust freely. Parts Consumers
  -- may only make work-order-scoped adjustments (consume/restore) on work
  -- orders they hold operational cost access to.
  IF NOT public.can_manage_inventory(v_organization_id, v_user_id) THEN
    IF p_work_order_id IS NULL
       OR NOT public.can_access_inventory(v_organization_id, v_user_id)
       OR NOT public.can_access_work_order_costs(p_work_order_id, v_user_id) THEN
      RAISE EXCEPTION 'User does not have permission to adjust inventory';
    END IF;
  END IF;

  IF current_setting('request.headers',true)::jsonb->>'idempotency-key' IS NULL THEN
    RAISE EXCEPTION 'Inventory idempotency key required' USING ERRCODE = '22023';
  END IF;
  RETURN public.adjust_inventory_quantity_once(v_organization_id,
    (current_setting('request.headers',true)::jsonb->>'idempotency-key')::uuid,
    p_item_id, p_delta, p_reason, p_work_order_id);
END;
$$;

-- ID-009. Keep a non-PII tombstone, including for direct and cascading deletes.
create table public.retired_costs (id uuid primary key);
alter table public.retired_costs enable row level security;
revoke all on public.retired_costs from public, anon, authenticated;
create function public.guard_retired_cost() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op='DELETE' then
    insert into public.retired_costs values (old.id) on conflict do nothing;
    return old;
  end if;
  if exists (select from public.retired_costs where id=new.id) then
    raise exception 'Charge already removed' using errcode='PT409';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_retired_cost() from public, anon, authenticated;
create trigger guard_retired_cost after insert or delete on public.work_order_costs
for each row execute function public.guard_retired_cost();

-- ID-015. Terminal invitations cannot be reopened or overwritten.
create function public.guard_invitation_transition() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status <> 'pending' and (new.status,new.expires_at) is distinct from (old.status,old.expires_at) then
    raise exception 'Invitation already processed' using errcode='PT409';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_invitation_transition() from public, anon, authenticated;
create trigger guard_invitation_transition before update of status,expires_at on public.organization_invitations
for each row execute function public.guard_invitation_transition();

CREATE OR REPLACE FUNCTION "public"."accept_invitation_atomic"("p_invitation_token" "uuid", "p_user_id" "uuid" DEFAULT "auth"."uid"()) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    SET "row_security" TO 'off'
    AS $$
DECLARE
  invitation_record RECORD;
  org_name TEXT;
  result jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not authenticated');
  END IF;

  IF p_user_id IS DISTINCT FROM auth.uid() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthorized');
  END IF;

  SELECT id, organization_id, email, role, status, expires_at, accepted_by
  INTO invitation_record
  FROM organization_invitations
  WHERE invitation_token = p_invitation_token FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invitation not found');
  END IF;

  IF invitation_record.status != 'pending' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invitation has already been processed');
  END IF;

  IF invitation_record.expires_at < now() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invitation has expired');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM auth.users
    WHERE id = p_user_id
      AND lower(trim(email)) = lower(trim(invitation_record.email))
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'User email does not match invitation email');
  END IF;

  IF EXISTS (
    SELECT 1 FROM organization_members
    WHERE user_id = p_user_id
      AND organization_id = invitation_record.organization_id
      AND status = 'active'
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'User is already a member of this organization');
  END IF;

  UPDATE organization_invitations
  SET
    status = 'accepted',
    accepted_at = now(),
    accepted_by = p_user_id,
    updated_at = now()
  WHERE id = invitation_record.id;

  INSERT INTO organization_members (
    organization_id,
    user_id,
    role,
    status,
    access_source
  ) VALUES (
    invitation_record.organization_id,
    p_user_id,
    invitation_record.role,
    'active',
    'invitation'
  );

  SELECT name INTO org_name
  FROM organizations
  WHERE id = invitation_record.organization_id;

  result := jsonb_build_object(
    'success', true,
    'organization_id', invitation_record.organization_id,
    'organization_name', COALESCE(org_name, 'Unknown Organization'),
    'role', invitation_record.role
  );

  RETURN result;

EXCEPTION
  WHEN unique_violation THEN
    RETURN jsonb_build_object('success', false, 'error', 'User is already a member of this organization');
  WHEN OTHERS THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Failed to accept invitation. Please try again or contact support.'
    );
END;
$$;
