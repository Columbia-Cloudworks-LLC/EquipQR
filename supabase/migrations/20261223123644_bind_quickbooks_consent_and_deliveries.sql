BEGIN;
REVOKE ALL ON public.quickbooks_oauth_sessions FROM PUBLIC, anon, authenticated;
DROP POLICY quickbooks_oauth_sessions_insert_policy ON public.quickbooks_oauth_sessions;
DROP POLICY quickbooks_oauth_sessions_select_policy ON public.quickbooks_oauth_sessions;
-- Creation remains the user RPC. Only the verified callback consumes state.
DROP FUNCTION public.validate_quickbooks_oauth_session(text);
CREATE FUNCTION public.consume_quickbooks_consent(p_session_token text, p_nonce text)
RETURNS TABLE (id uuid, organization_id uuid, user_id uuid, nonce text, redirect_url text, origin_url text, is_valid boolean)
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  UPDATE public.quickbooks_oauth_sessions s SET used_at=clock_timestamp()
  WHERE s.session_token=p_session_token AND s.nonce=p_nonce AND s.used_at IS NULL
    AND s.expires_at > clock_timestamp() AND public.can_user_manage_quickbooks(s.user_id,s.organization_id)
  RETURNING s.id, s.organization_id, s.user_id, s.nonce, s.redirect_url, s.origin_url, true;
$$;

-- Recheck after exchanging the code. The binding and final consumption
-- share a transaction, so a replay cannot replace an existing connection.
CREATE FUNCTION public.bind_quickbooks_consent(p_consent uuid, p_org uuid, p_realm text,
  p_access text, p_refresh text, p_access_until timestamptz, p_refresh_until timestamptz, p_scopes text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  actor uuid;
BEGIN
  SELECT user_id INTO actor FROM public.quickbooks_oauth_sessions
  WHERE id=p_consent AND organization_id=p_org AND used_at IS NOT NULL AND expires_at > clock_timestamp()
  FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM 1 FROM public.organization_members WHERE organization_id=p_org AND user_id=actor AND status='active' FOR SHARE;
  IF NOT FOUND OR public.can_user_manage_quickbooks(actor,p_org) IS NOT TRUE THEN RETURN false; END IF;
  DELETE FROM public.quickbooks_oauth_sessions WHERE id=p_consent;
  RETURN public.save_quickbooks_pair(p_org,p_realm,NULL,p_access,p_refresh,p_access_until,p_refresh_until,p_scopes);
END;
$$;
REVOKE ALL ON FUNCTION public.consume_quickbooks_consent(text,text),
  public.bind_quickbooks_consent(uuid,uuid,text,text,text,timestamptz,timestamptz,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_quickbooks_consent(text,text),
  public.bind_quickbooks_consent(uuid,uuid,text,text,text,timestamptz,timestamptz,text) TO service_role;

-- Existing events keep a null key and retain their original audit history.
ALTER TABLE public.quickbooks_invoice_status_events ADD COLUMN delivery_key text,
  ADD CONSTRAINT qbo_delivery_per_binding UNIQUE (organization_id, realm_id, delivery_key);
COMMIT;
