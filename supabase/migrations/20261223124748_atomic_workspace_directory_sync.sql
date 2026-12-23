BEGIN;
CREATE TABLE public.workspace_directory_runs (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  run_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  actor uuid NOT NULL,
  domain text NOT NULL,
  credential_id uuid NOT NULL,
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  completed_at timestamptz
);
ALTER TABLE public.workspace_directory_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.workspace_directory_runs FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.workspace_directory_runs TO service_role;
CREATE INDEX workspace_directory_runs_actor ON public.workspace_directory_runs(actor,started_at);

CREATE FUNCTION public.begin_directory_run(p_org uuid,p_actor uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  run uuid;
BEGIN
  IF NOT public.is_org_admin(p_actor,p_org) THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_actor::text, 18));
  IF EXISTS (SELECT FROM public.workspace_directory_runs WHERE actor=p_actor AND started_at>now()-interval '30 seconds')
    THEN RETURN NULL; END IF;
  INSERT INTO public.workspace_directory_runs AS r (organization_id,actor,domain,credential_id)
    SELECT p_org,p_actor,lower(c.domain),c.id FROM public.google_workspace_credentials c WHERE c.organization_id=p_org
    ON CONFLICT (organization_id) DO UPDATE SET
      run_id=excluded.run_id,actor=excluded.actor,started_at=excluded.started_at,domain=excluded.domain,
      credential_id=excluded.credential_id,completed_at=NULL
    WHERE r.completed_at IS NOT NULL OR r.started_at<now()-interval '120 seconds'
    RETURNING run_id INTO run;
  RETURN run;
END;
$$;

-- The worker stages a bounded snapshot in memory. A failed page has no DB
-- side effects. Replace and reconcile only the complete run in one transaction.
CREATE FUNCTION public.finish_directory_run(p_run uuid,p_actor uuid,p_org uuid,p_domain text,p_users jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  r public.workspace_directory_runs%ROWTYPE;
  stamp timestamptz := clock_timestamp();
  result jsonb;
BEGIN
  SELECT * INTO r FROM public.workspace_directory_runs
    WHERE run_id=p_run AND actor=p_actor AND organization_id=p_org AND domain=lower(p_domain)
      AND completed_at IS NULL AND started_at>clock_timestamp()-interval '120 seconds' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Inactive directory run'; END IF;
  PERFORM 1 FROM public.organization_members WHERE user_id=p_actor AND organization_id=p_org
    AND role IN ('owner','admin') AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Directory permission changed'; END IF;
  PERFORM 1 FROM public.google_workspace_credentials WHERE id=r.credential_id
    AND organization_id=p_org AND lower(domain)=r.domain FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Directory domain changed'; END IF;
  IF p_users IS NULL OR jsonb_array_length(p_users) NOT BETWEEN 1 AND 10000 OR
    EXISTS (SELECT FROM jsonb_array_elements(p_users) u WHERE
      nullif(u->>'id','') IS NULL OR lower(split_part(u->>'primaryEmail','@',2)) IS DISTINCT FROM r.domain)
    THEN RAISE EXCEPTION 'Invalid directory snapshot'; END IF;
  INSERT INTO public.google_workspace_directory_users
    (organization_id,google_user_id,primary_email,full_name,given_name,family_name,suspended,org_unit_path,last_synced_at,updated_at)
  SELECT p_org,u->>'id',u->>'primaryEmail',u#>>'{name,fullName}',u#>>'{name,givenName}',u#>>'{name,familyName}',
    coalesce((u->>'suspended')::boolean,false),u->>'orgUnitPath',stamp,stamp
  FROM jsonb_array_elements(p_users) u
  ON CONFLICT (organization_id,google_user_id) DO UPDATE SET primary_email=excluded.primary_email,
    full_name=excluded.full_name,given_name=excluded.given_name,family_name=excluded.family_name,
    suspended=excluded.suspended,org_unit_path=excluded.org_unit_path,last_synced_at=stamp,updated_at=stamp;
  result := public.reconcile_google_workspace_directory(p_org,stamp);
  UPDATE public.workspace_directory_runs SET completed_at=clock_timestamp() WHERE run_id=p_run;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.begin_directory_run(uuid,uuid),public.finish_directory_run(uuid,uuid,uuid,text,jsonb)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.begin_directory_run(uuid,uuid),public.finish_directory_run(uuid,uuid,uuid,text,jsonb)
  TO service_role;
COMMIT;
