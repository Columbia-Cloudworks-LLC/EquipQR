BEGIN;
CREATE TABLE public.support_access_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grant_id uuid NOT NULL,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  actor_id uuid,
  operator_ids uuid[],
  reason text,
  event text NOT NULL CHECK (event IN ('grant','extend','revoke','expire','export_completed','export_denied')),
  job_id uuid,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX support_access_events_grant_idx ON public.support_access_events(grant_id,recorded_at);
ALTER TABLE public.support_access_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.support_access_events FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.support_access_events TO service_role;

CREATE FUNCTION public.grant_support_with_reason(p_organization_id uuid,p_granted_by uuid,p_operator_ids uuid[],
  p_duration_hours integer,p_source text,p_ticket_ref text,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  result jsonb;
BEGIN
  IF coalesce(length(btrim(p_reason)),0) NOT BETWEEN 3 AND 240 THEN RAISE EXCEPTION 'Reason required'; END IF;
  result := public.grant_support_access(p_organization_id,p_granted_by,p_operator_ids,p_duration_hours,p_source,p_ticket_ref);
  INSERT INTO public.support_access_events(grant_id,organization_id,actor_id,operator_ids,event,reason)
  VALUES ((result->>'grant_id')::uuid,p_organization_id,p_granted_by,p_operator_ids,
    CASE WHEN (result->>'extended')::boolean THEN 'extend' ELSE 'grant' END,btrim(p_reason));
  RETURN result;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.grant_support_access(uuid,uuid,uuid[],integer,text,text) FROM service_role;
REVOKE ALL ON FUNCTION public.grant_support_with_reason(uuid,uuid,uuid[],integer,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.grant_support_with_reason(uuid,uuid,uuid[],integer,text,text,text) TO service_role;

ALTER TABLE public.export_request_log ADD COLUMN support_grant_id uuid;
CREATE FUNCTION public.record_support_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_TABLE_NAME='organization_support_grants' THEN
    IF OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL THEN
      INSERT INTO public.support_access_events(grant_id,organization_id,actor_id,event)
      VALUES(NEW.id,NEW.organization_id,NEW.revoked_by,
        CASE WHEN NEW.revoked_at=NEW.expires_at THEN 'expire' ELSE 'revoke' END);
    END IF;
  ELSIF TG_OP='INSERT' THEN
    SELECT support_grant_id INTO NEW.support_grant_id FROM public.organization_members
    WHERE organization_id=NEW.organization_id AND user_id=NEW.user_id AND status='support';
  ELSIF NEW.support_grant_id IS NOT NULL AND NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('completed','failed') THEN
    IF NEW.status='completed' AND NOT public.support_grant_is_live(NEW.support_grant_id) THEN
      RAISE EXCEPTION 'Support access expired' USING ERRCODE='42501';
    END IF;
    INSERT INTO public.support_access_events(grant_id,organization_id,actor_id,event,job_id)
    VALUES(NEW.support_grant_id,NEW.organization_id,NEW.user_id,
      CASE WHEN NEW.status='completed' THEN 'export_completed' ELSE 'export_denied' END,NEW.id);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.record_support_event() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER record_support_end AFTER UPDATE OF revoked_at ON public.organization_support_grants
  FOR EACH ROW EXECUTE FUNCTION public.record_support_event();
CREATE TRIGGER track_support_export BEFORE INSERT OR UPDATE OF status ON public.export_request_log
  FOR EACH ROW EXECUTE FUNCTION public.record_support_event();
CREATE OR REPLACE FUNCTION public.authorized_export_path(p_job_id uuid, p_user_id uuid, p_download boolean)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  job public.export_request_log%ROWTYPE;
  team_ids jsonb;
  path text;
BEGIN
  IF current_user <> 'service_role' AND (auth.uid() IS DISTINCT FROM p_user_id OR p_download IS NOT TRUE) THEN
    RETURN NULL;
  END IF;
  SELECT * INTO job FROM public.export_request_log
    WHERE id=p_job_id AND user_id=p_user_id AND job_mode='async' AND delivery='storage'
      AND report_type IN ('equipment','work-orders');
  IF NOT FOUND OR NOT public.is_org_member(p_user_id,job.organization_id) THEN RETURN NULL; END IF;
  IF job.support_grant_id IS NOT NULL AND NOT EXISTS (
    SELECT FROM public.organization_members m WHERE m.user_id=p_user_id AND m.organization_id=job.organization_id
      AND m.status='support' AND m.support_grant_id=job.support_grant_id AND public.support_grant_is_live(m.support_grant_id)
  ) THEN RETURN NULL; END IF;
  path := job.organization_id||'/'||job.user_id||'/'||job.id||'.csv';
  IF p_download AND (job.status <> 'completed' OR job.result_storage_path IS DISTINCT FROM path) THEN
    RETURN NULL;
  END IF;
  IF public.is_org_admin(p_user_id,job.organization_id) THEN RETURN path; END IF;
  team_ids := job.request_payload->'accessibleTeamIds';
  IF job.report_type <> 'work-orders' OR jsonb_typeof(team_ids) IS DISTINCT FROM 'array' THEN RETURN NULL; END IF;
  IF jsonb_array_length(team_ids)=0 OR EXISTS (
    SELECT FROM jsonb_array_elements_text(team_ids) requested(team)
    WHERE NOT EXISTS (
      SELECT FROM public.team_members tm JOIN public.teams t ON t.id=tm.team_id
      WHERE t.organization_id=job.organization_id AND tm.user_id=p_user_id
        AND tm.role IN ('requestor','viewer') AND tm.team_id::text=requested.team
    )
  ) THEN RETURN NULL; END IF;
  RETURN path;
END;
$$;
COMMIT;
