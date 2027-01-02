BEGIN;
SET LOCAL lock_timeout = '5s';

-- Vault owns encryption keys. A new random secret ID versions each complete
-- token pair. Only connection metadata is exposed by the existing status RPC.
REVOKE ALL ON public.quickbooks_credentials FROM PUBLIC, anon, authenticated;
DROP POLICY quickbooks_credentials_delete_policy ON public.quickbooks_credentials;
DROP POLICY quickbooks_credentials_insert_policy ON public.quickbooks_credentials;
DROP POLICY quickbooks_credentials_select_policy ON public.quickbooks_credentials;
DROP POLICY quickbooks_credentials_update_policy ON public.quickbooks_credentials;
ALTER TABLE public.quickbooks_credentials
  ADD COLUMN secret_id uuid,
  ADD COLUMN refresh_claim uuid,
  ADD COLUMN claimed_until timestamptz;
UPDATE public.quickbooks_credentials
SET secret_id = vault.create_secret(jsonb_build_object(
  'version', 1, 'access', access_token, 'refresh', refresh_token)::text);
-- Verify every pair before removing the old columns. A failed copy rolls back
-- the Vault writes, metadata and privileges in the same transaction.
DO $$
BEGIN
  IF EXISTS (
    SELECT FROM public.quickbooks_credentials AS c
    LEFT JOIN vault.decrypted_secrets AS s ON s.id = c.secret_id
    WHERE (s.decrypted_secret::jsonb ->> 'access') IS DISTINCT FROM c.access_token
       OR (s.decrypted_secret::jsonb ->> 'refresh') IS DISTINCT FROM c.refresh_token
  ) THEN
    RAISE EXCEPTION 'QuickBooks credential migration verification failed';
  END IF;
END;
$$;
-- safe-drop: both original values match the organization-bound Vault copy above.
ALTER TABLE public.quickbooks_credentials
  ALTER COLUMN secret_id SET NOT NULL,
  ADD UNIQUE (secret_id),
  DROP COLUMN access_token,
  DROP COLUMN refresh_token;
COMMENT ON TABLE public.quickbooks_credentials IS 'QuickBooks connection metadata. One versioned Vault secret per organization and realm.';

CREATE FUNCTION public.retire_quickbooks_pair() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.secret_id IS DISTINCT FROM NEW.secret_id THEN
    DELETE FROM vault.secrets WHERE id = OLD.secret_id;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.retire_quickbooks_pair() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER retire_quickbooks_pair AFTER UPDATE OF secret_id OR DELETE ON public.quickbooks_credentials
  FOR EACH ROW EXECUTE FUNCTION public.retire_quickbooks_pair();

-- One atomic checkout. The caller never receives a refresh token unless
-- it holds the matching lease. A crash with an ambiguous outcome requires
-- reconnecting, never another attempt with a possibly retired token.
CREATE FUNCTION public.checkout_quickbooks_pair(p_id uuid, p_org uuid, p_realm text, p_window integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  c public.quickbooks_credentials%ROWTYPE;
  pair jsonb;
  claim uuid;
BEGIN
  SELECT * INTO c FROM public.quickbooks_credentials
    WHERE id=p_id AND organization_id=p_org AND realm_id=p_realm FOR UPDATE;
  IF NOT FOUND OR c.refresh_token_expires_at <= now() THEN
    RETURN jsonb_build_object('state','reconnect');
  END IF;
  IF c.refresh_claim IS NOT NULL THEN
    IF c.claimed_until > clock_timestamp() THEN RETURN jsonb_build_object('state','busy'); END IF;
    UPDATE public.quickbooks_credentials SET access_token_expires_at=now(), refresh_token_expires_at=now() WHERE id=p_id;
    RETURN jsonb_build_object('state','reconnect');
  END IF;
  SELECT s.decrypted_secret::jsonb INTO pair FROM vault.decrypted_secrets s WHERE s.id=c.secret_id;
  IF pair->>'version' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'Unsupported credential version'; END IF;
  IF c.access_token_expires_at > now() + make_interval(mins=>least(15,greatest(5,p_window))) THEN
    RETURN jsonb_build_object('state','ready','access',pair->>'access','expires',c.access_token_expires_at);
  END IF;
  claim := gen_random_uuid();
  UPDATE public.quickbooks_credentials SET refresh_claim=claim, claimed_until=clock_timestamp()+interval '2 minutes'
  WHERE id=p_id;
  RETURN jsonb_build_object('state','refresh','claim',claim,'refresh',pair->>'refresh');
END;
$$;

-- A new authorization can replace a connection. Refreshes require the exact
-- claim and cannot create connections or overwrite a later authorization.
CREATE FUNCTION public.save_quickbooks_pair(p_org uuid, p_realm text, p_claim uuid, p_access text, p_refresh text,
  p_access_until timestamptz, p_refresh_until timestamptz, p_scopes text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  secret uuid;
BEGIN
  IF coalesce(length(p_access),0) NOT BETWEEN 1 AND 8192 OR coalesce(length(p_refresh),0) NOT BETWEEN 1 AND 8192
    OR p_access_until IS NULL OR p_refresh_until IS NULL OR p_access_until <= now() OR p_refresh_until <= now() THEN
    RAISE EXCEPTION 'Invalid QuickBooks response';
  END IF;
  IF p_claim IS NOT NULL THEN
    PERFORM 1 FROM public.quickbooks_credentials WHERE organization_id=p_org AND realm_id=p_realm
      AND refresh_claim=p_claim AND claimed_until > clock_timestamp() FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
  END IF;
  secret := vault.create_secret(jsonb_build_object('version',1,'access',p_access,'refresh',p_refresh)::text);
  INSERT INTO public.quickbooks_credentials AS c
    (organization_id,realm_id,secret_id,access_token_expires_at,refresh_token_expires_at,scopes)
  VALUES (p_org,p_realm,secret,p_access_until,p_refresh_until,coalesce(p_scopes,'com.intuit.quickbooks.accounting'))
  ON CONFLICT (organization_id,realm_id) DO UPDATE SET
    secret_id=excluded.secret_id, access_token_expires_at=excluded.access_token_expires_at,
    refresh_token_expires_at=excluded.refresh_token_expires_at, scopes=coalesce(p_scopes,c.scopes),
    refresh_claim=NULL, claimed_until=NULL;
  RETURN true;
END;
$$;
CREATE FUNCTION public.release_quickbooks_claim(p_org uuid, p_realm text, p_claim uuid, p_reconnect boolean)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  UPDATE public.quickbooks_credentials SET refresh_claim=NULL, claimed_until=NULL,
    access_token_expires_at=CASE WHEN p_reconnect THEN now() ELSE access_token_expires_at END,
    refresh_token_expires_at=CASE WHEN p_reconnect THEN now() ELSE refresh_token_expires_at END
  WHERE organization_id=p_org AND realm_id=p_realm AND refresh_claim=p_claim;
$$;
REVOKE ALL ON FUNCTION public.checkout_quickbooks_pair(uuid,uuid,text,integer),
  public.save_quickbooks_pair(uuid,text,uuid,text,text,timestamptz,timestamptz,text),
  public.release_quickbooks_claim(uuid,text,uuid,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.checkout_quickbooks_pair(uuid,uuid,text,integer),
  public.save_quickbooks_pair(uuid,text,uuid,text,text,timestamptz,timestamptz,text),
  public.release_quickbooks_claim(uuid,text,uuid,boolean) TO service_role;
COMMIT;
