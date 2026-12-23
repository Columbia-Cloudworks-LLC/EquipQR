BEGIN;
SELECT plan(6);
CREATE TEMP TABLE ctx AS SELECT user_id actor,gen_random_uuid() org,NULL::uuid run FROM public.organization_members WHERE role='owner' AND status='active' LIMIT 1;
GRANT ALL ON ctx TO service_role;
INSERT INTO public.organizations(id,name) SELECT org,'Directory run' FROM ctx;
INSERT INTO public.organization_members(user_id,organization_id,role,status) SELECT actor,org,'owner','active' FROM ctx;
INSERT INTO public.google_workspace_credentials(organization_id,domain,refresh_token,access_token_expires_at)
SELECT org,'example.test','fixture',now() FROM ctx;
INSERT INTO public.google_workspace_directory_users(organization_id,google_user_id,primary_email)
SELECT org,'old','old@example.test' FROM ctx;
SET LOCAL ROLE service_role;
UPDATE ctx SET run=public.begin_directory_run(org,actor);
SELECT ok(run IS NOT NULL,'starts run') FROM ctx;
SELECT is(public.begin_directory_run(org,actor),NULL,'overlap denied') FROM ctx;
UPDATE public.google_workspace_credentials SET domain='another.test' WHERE organization_id=(SELECT org FROM ctx);
SELECT throws_ok($$SELECT public.finish_directory_run(run,actor,org,'example.test','[]') FROM ctx$$,'P0001','Directory domain changed','domain rechecked');
SELECT is((SELECT suspended FROM public.google_workspace_directory_users WHERE organization_id=(SELECT org FROM ctx)),false,'interruption preserves previous snapshot');
UPDATE public.google_workspace_credentials SET domain='example.test' WHERE organization_id=(SELECT org FROM ctx);
SELECT lives_ok($$SELECT public.finish_directory_run(run,actor,org,'example.test','[{"id":"new","primaryEmail":"n@example.test"}]') FROM ctx$$,'complete snapshot applied');
SELECT ok((SELECT suspended FROM public.google_workspace_directory_users WHERE organization_id=(SELECT org FROM ctx) AND google_user_id='old'),'missing user suspended only after a complete run');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
