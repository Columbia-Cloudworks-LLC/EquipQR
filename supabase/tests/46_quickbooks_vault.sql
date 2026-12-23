BEGIN;
SELECT plan(13);
CREATE TEMP TABLE qbo AS SELECT gen_random_uuid() org, gen_random_uuid() other_org;
INSERT INTO public.organizations(id,name) SELECT org,'Test connection' FROM qbo;
SELECT ok(NOT has_table_privilege('authenticated','public.quickbooks_credentials','SELECT'), 'metadata RPC only');
SELECT ok(NOT has_function_privilege('authenticated','public.checkout_quickbooks_pair(uuid,uuid,text,integer)','EXECUTE'),'no browser token access');
SELECT hasnt_column('public','quickbooks_credentials','access_token','no raw access token column');
SELECT hasnt_column('public','quickbooks_credentials','refresh_token','no raw refresh token column');
SELECT ok(public.save_quickbooks_pair(org,'test',null,'one','old',now()+interval '3 minutes',now()+interval '1 day',null),'save pair') FROM qbo;
CREATE TEMP TABLE claimed AS
SELECT id,organization_id AS org,secret_id,public.checkout_quickbooks_pair(id,organization_id,'test',5) AS pair
FROM public.quickbooks_credentials WHERE organization_id=(SELECT org FROM qbo);
SELECT is(pair->>'refresh','old','claim receives matching refresh only') FROM claimed;
SELECT is(public.checkout_quickbooks_pair(id,org,'test',15)->>'state','busy','other worker waits') FROM claimed;
SELECT is(public.checkout_quickbooks_pair(id,(SELECT other_org FROM qbo),'test',5)->>'state','reconnect','no other tenant access') FROM claimed;
SELECT ok(public.save_quickbooks_pair(org,'test',(pair->>'claim')::uuid,'two','next',now()+interval '1 hour',now()+interval '2 days',null),'winner commits') FROM claimed;
SELECT ok(NOT public.save_quickbooks_pair(org,'test',(pair->>'claim')::uuid,'three','stale',now()+interval '1 hour',now()+interval '2 days',null),'late writer denied') FROM claimed;
SELECT is_empty($$SELECT 1 FROM vault.secrets WHERE id=(SELECT secret_id FROM claimed)$$,'previous version retired');
SELECT is(public.checkout_quickbooks_pair(id,org,'test',5)->>'access','two','committed pair wins') FROM claimed;
UPDATE claimed SET secret_id=(SELECT secret_id FROM public.quickbooks_credentials WHERE organization_id=claimed.org);
DELETE FROM public.quickbooks_credentials WHERE organization_id=(SELECT org FROM qbo);
SELECT is_empty($$SELECT 1 FROM vault.secrets WHERE id=(SELECT secret_id FROM claimed)$$,'disconnect retires current version');
SELECT * FROM finish();
ROLLBACK;
