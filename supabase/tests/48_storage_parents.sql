BEGIN;
SELECT plan(7);
CREATE TEMP TABLE storage_ctx AS
SELECT user_id actor, gen_random_uuid() org,gen_random_uuid() other_org,gen_random_uuid() team,
  gen_random_uuid() other_team, gen_random_uuid() part
FROM public.organization_members WHERE role='owner' AND status='active' LIMIT 1;
GRANT SELECT ON storage_ctx TO authenticated;
INSERT INTO public.organizations(id,name) SELECT org,'Storage A' FROM storage_ctx UNION ALL SELECT other_org,'Storage B' FROM storage_ctx;
INSERT INTO public.organization_members(user_id,organization_id,role,status) SELECT actor,org,'owner','active' FROM storage_ctx;
INSERT INTO public.teams(id,organization_id,name)
  SELECT team,org,'Alpha' FROM storage_ctx UNION ALL SELECT other_team,other_org,'Beta' FROM storage_ctx;
INSERT INTO public.inventory_items(id,organization_id,name,created_by) SELECT part,other_org,'Part',actor FROM storage_ctx;
SELECT set_config('request.jwt.claim.sub',(SELECT actor::text FROM storage_ctx),true);
SET LOCAL ROLE authenticated;
SELECT lives_ok($$INSERT INTO storage.objects(bucket_id,name) SELECT 'team-images',org||'/'||team||'/image.png' FROM storage_ctx$$,'valid parent');
SELECT throws_ok($$INSERT INTO storage.objects(bucket_id,name) SELECT 'team-images',org||'/'||other_team||'/image.png' FROM storage_ctx$$,'42501',NULL,'prefix cannot confer team rights');
SELECT throws_ok($$INSERT INTO storage.objects(bucket_id,name) SELECT 'inventory-item-images',org||'/'||part||'/part.png' FROM storage_ctx$$,'42501',NULL,'part belongs to another organization');
SELECT throws_ok($$UPDATE storage.objects SET name=org||'/'||other_team||'/image.png' FROM storage_ctx WHERE bucket_id='team-images' AND name=org||'/'||team||'/image.png'$$,'42501',NULL,'rename checks destination');
SELECT throws_ok($$INSERT INTO storage.objects(bucket_id,name) SELECT 'work-order-images',actor||'/invalid/image.png' FROM storage_ctx$$,'42501',NULL,'malformed work order id');
SELECT throws_ok($$INSERT INTO storage.objects(bucket_id,name) SELECT 'equipment-note-images',actor||'/'||gen_random_uuid()||'/image.png' FROM storage_ctx$$,'42501',NULL,'unknown equipment');
RESET ROLE;
DELETE FROM public.organization_members WHERE organization_id=(SELECT org FROM storage_ctx);
SET LOCAL ROLE authenticated;
SELECT is_empty($$SELECT 1 FROM storage.objects,storage_ctx WHERE bucket_id='team-images' AND name=org||'/'||team||'/image.png'$$,'revocation removes object read access');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
