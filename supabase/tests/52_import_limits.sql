BEGIN;
SELECT plan(5);
CREATE TEMP TABLE ctx AS SELECT user_id actor, organization_id org FROM public.organization_members
  WHERE role='owner' AND status='active' LIMIT 1;
GRANT SELECT ON ctx TO service_role;
SET LOCAL ROLE service_role;
SELECT ok(public.reserve_import_chunk(org,'first',actor,NULL,0,500,5242780,1000),'first chunk') FROM ctx;
SELECT ok(NOT public.reserve_import_chunk(org,'first',actor,NULL,0,1,1,1),'repeated chunk denied') FROM ctx;
SELECT ok(NOT public.reserve_import_chunk(org,'first',actor,NULL,1,1,101,1),'one byte over limit denied') FROM ctx;
SELECT ok(public.reserve_import_chunk(org,'first',actor,NULL,1,1,100,1),'remaining bytes still available') FROM ctx;
SELECT ok(NOT public.reserve_import_chunk(org,'second',actor,gen_random_uuid(),0,1,1,1),'unrelated team denied') FROM ctx;
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
