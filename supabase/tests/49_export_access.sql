BEGIN;
SELECT plan(8);
SELECT ok(NOT (SELECT prosecdef FROM pg_proc
  WHERE oid='public.authorized_export_path(uuid,uuid,boolean)'::regprocedure),
  'Download authorization executes with caller RLS');
SELECT ok(NOT has_function_privilege('anon','public.authorized_export_path(uuid,uuid,boolean)','EXECUTE'),
  'Download authorization is unavailable before login');
CREATE TEMP TABLE ctx AS SELECT user_id actor, gen_random_uuid() org,gen_random_uuid() job
FROM public.organization_members WHERE role='owner' AND status='active' LIMIT 1;
GRANT SELECT ON ctx TO authenticated,service_role;
INSERT INTO public.organizations(id,name) SELECT org,'Export' FROM ctx;
INSERT INTO public.organization_members(user_id,organization_id,role,status) SELECT actor,org,'admin','active' FROM ctx;
INSERT INTO public.export_request_log(id,organization_id,user_id,report_type,status,job_mode,delivery,result_storage_path)
SELECT job,org,actor,'equipment','completed','async','storage',org||'/'||actor||'/'||job||'.csv' FROM ctx;
SELECT set_config('request.jwt.claim.sub',(SELECT actor::text FROM ctx),true);
SET LOCAL ROLE authenticated;
SELECT is(public.authorized_export_path(job,actor,true),org||'/'||actor||'/'||job||'.csv','only the canonical path') FROM ctx;
SELECT is(public.authorized_export_path(job,gen_random_uuid(),true),NULL,'another requester denied') FROM ctx;
SELECT ok(NOT (public.get_export_job_status(job) ?| ARRAY['resultUrl','resultStoragePath']),'no download in status') FROM ctx;
RESET ROLE;
UPDATE public.organization_members SET role='member' WHERE organization_id=(SELECT org FROM ctx);
SET LOCAL ROLE authenticated;
SELECT is(public.authorized_export_path(job,actor,true),NULL,'admin downgrade denies renewal') FROM ctx;
RESET ROLE;
DELETE FROM public.organization_members WHERE organization_id=(SELECT org FROM ctx);
SET LOCAL ROLE service_role;
SELECT is(public.authorized_export_path(job,actor,false),NULL,'worker rechecks revocation') FROM ctx;
SET LOCAL ROLE authenticated;
SELECT is(public.get_export_job_status(job)->>'code','not_found','revocation hides job') FROM ctx;
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
