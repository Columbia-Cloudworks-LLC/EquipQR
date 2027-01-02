BEGIN;
SELECT plan(9);
CREATE TEMP TABLE ctx AS SELECT user_id AS actor, gen_random_uuid() org, gen_random_uuid() other_org,
  gen_random_uuid() consent FROM public.organization_members WHERE role='owner' AND status='active' LIMIT 1;
INSERT INTO public.organizations(id,name) SELECT org,'Consent' FROM ctx UNION ALL SELECT other_org,'Shared' FROM ctx;
INSERT INTO public.organization_members(user_id,organization_id,role,status) SELECT actor,org,'admin','active' FROM ctx;
INSERT INTO public.quickbooks_oauth_sessions(id,session_token,organization_id,user_id,nonce,expires_at)
  SELECT consent,'unit',org,actor,'nonce',now()+interval '5 minutes' FROM ctx;
GRANT SELECT ON ctx TO service_role;
SELECT is_empty($$SELECT * FROM public.consume_quickbooks_consent('unit','nonce')$$,'admin needs delegated permission');
UPDATE public.organization_members SET can_manage_quickbooks=true WHERE organization_id=(SELECT org FROM ctx);
SET LOCAL ROLE service_role;
SELECT is_empty($$SELECT * FROM public.consume_quickbooks_consent('unit','incorrect')$$,'bad nonce does not burn state');
SELECT is((SELECT count(*) FROM public.consume_quickbooks_consent('unit','nonce')),1::bigint,'matching nonce wins');
SELECT is_empty($$SELECT * FROM public.consume_quickbooks_consent('unit','nonce')$$,'no second checkout');
RESET ROLE;
DELETE FROM public.organization_members WHERE organization_id=(SELECT org FROM ctx);
SET LOCAL ROLE service_role;
SELECT ok(NOT public.bind_quickbooks_consent(consent,org,'123','x','y',now()+interval '1 hour',now()+interval '1 day',null,'Demo','sandbox'),'revocation blocks binding') FROM ctx;
RESET ROLE;
INSERT INTO public.organization_members(user_id,organization_id,role,status) SELECT actor,org,'admin','active' FROM ctx;
UPDATE public.organization_members SET can_manage_quickbooks=true WHERE organization_id=(SELECT org FROM ctx);
SET LOCAL ROLE service_role;
SELECT ok(public.bind_quickbooks_consent(consent,org,'123','x','y',now()+interval '1 hour',now()+interval '1 day',null,'Demo','sandbox'),'authorized binding') FROM ctx;
SELECT ok(NOT public.bind_quickbooks_consent(consent,org,'123','x','y',now()+interval '1 hour',now()+interval '1 day',null,'Demo','sandbox'),'cannot repeat binding') FROM ctx;
INSERT INTO public.quickbooks_invoice_status_events(organization_id,realm_id,entity_name,entity_id,operation,event_time,raw_event,delivery_key)
SELECT id,'shared','Invoice','item','Update',now(),'{}','event' FROM ctx, LATERAL unnest(ARRAY[org,org,other_org,other_org]) id
ON CONFLICT (organization_id,realm_id,delivery_key) DO NOTHING;
SELECT is((SELECT count(*) FROM public.quickbooks_invoice_status_events WHERE delivery_key='event'),2::bigint,'one result per binding');
RESET ROLE;
SELECT ok(NOT has_function_privilege('authenticated','public.consume_quickbooks_consent(text,text)','EXECUTE'),'callback only');
SELECT * FROM finish();
ROLLBACK;
