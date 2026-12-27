-- Public intake only. Keep account deletion and other internal workflows separate.
BEGIN;

CREATE OR REPLACE FUNCTION public.submit_privacy_intake(
  p_email text, p_name text, p_type text, p_details text,
  p_user_id uuid, p_organization_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_email text := lower(btrim(p_email));
  v_now timestamptz;
  v_id uuid;
  v_due_at timestamptz;
  v_daily integer;
  v_duplicate boolean;
BEGIN
  -- Serialize just this address. A fresh read after waiting sees the prior commit.
  PERFORM pg_advisory_xact_lock(hashtextextended('privacy-intake:' || v_email, 0));
  v_now := clock_timestamp();
  SELECT count(*), bool_or(r.request_type = p_type AND r.created_at >= v_now - interval '1 hour')
    INTO v_daily, v_duplicate
    FROM public.dsr_requests r
    WHERE r.requester_email = v_email AND r.created_at >= v_now - interval '24 hours';
  IF v_daily >= 3 OR v_duplicate THEN
    RETURN jsonb_build_object('limited', true);
  END IF;

  IF p_organization_id IS NOT NULL THEN
    PERFORM 1 FROM public.organization_members
      WHERE organization_id = p_organization_id AND user_id = p_user_id AND status = 'active'
      FOR SHARE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('forbidden', true);
    END IF;
  END IF;

  INSERT INTO public.dsr_requests (
    requester_email, requester_name, request_type, details, user_id, organization_id, status
  ) VALUES (
    v_email, p_name, p_type, p_details, p_user_id, p_organization_id,
    CASE WHEN p_user_id IS NULL THEN 'received' ELSE 'verifying' END
  ) RETURNING id, due_at INTO v_id, v_due_at;
  RETURN jsonb_build_object('id', v_id, 'due_at', v_due_at);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_privacy_intake(text, text, text, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_privacy_intake(text, text, text, text, uuid, uuid) TO service_role;

COMMIT;
