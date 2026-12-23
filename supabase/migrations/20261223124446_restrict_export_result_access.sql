BEGIN;
-- Only the signing service reads objects. A user-scoped Storage SELECT
-- would also let the browser choose an arbitrary signing lifetime.
DROP POLICY IF EXISTS export_results_select_own ON storage.objects;
UPDATE public.export_request_log SET result_url=NULL WHERE delivery='storage' AND result_url IS NOT NULL;
UPDATE public.notifications SET data=data-'result_storage_path'-'result_url'
  WHERE type='export_ready' AND (data ? 'result_storage_path' OR data ? 'result_url');

CREATE FUNCTION public.authorized_export_path(p_job_id uuid, p_user_id uuid, p_download boolean)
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
REVOKE ALL ON FUNCTION public.authorized_export_path(uuid,uuid,boolean) FROM PUBLIC,anon;
-- User downloads execute under the caller's RLS. The worker rechecks the job owner.
-- rpc-authenticated-grant-allowed: authorized_export_path
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.authorized_export_path(uuid,uuid,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.authorized_export_path(uuid,uuid,boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.get_export_job_status(p_job_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := auth.uid();
  job public.export_request_log%ROWTYPE;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  SELECT * INTO job FROM public.export_request_log WHERE id=p_job_id AND user_id=actor;
  IF NOT FOUND OR NOT public.is_org_member(actor,job.organization_id) THEN
    RETURN jsonb_build_object('success',false,'code','not_found');
  END IF;
  RETURN jsonb_build_object(
    'success',true,'jobId',job.id,'status',job.status,'reportType',job.report_type,
    'rowCount',job.row_count,'errorMessage',job.error_message,'requestedAt',job.requested_at,
    'startedAt',job.started_at,'completedAt',job.completed_at,'jobMode',job.job_mode,'delivery',job.delivery
  );
END;
$$;
COMMIT;
