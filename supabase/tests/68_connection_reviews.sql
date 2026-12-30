begin;
select no_plan();
select user_id as manager, gen_random_uuid() as org from public.organization_members
  where role='owner' and status='active' limit 1 \gset
select id as recipient, email as address from auth.users
  where email_confirmed_at is not null and deleted_at is null and id<>:'manager' limit 1 \gset
insert into public.organizations(id,name) values (:'org','Connection review');
insert into public.organization_members(user_id,organization_id,role,status)
  values(:'manager',:'org','owner','active');
insert into public.organization_invitations(email,role,invited_by,organization_id)
  values(:'address','admin',:'manager',:'org') returning id as invite \gset
select set_config('request.jwt.claim.sub',:'recipient',true);
select is((select role from public.get_invitations_atomic(:'recipient',null) where id=:'invite'),'admin','verified recipient sees role');
select is_empty(format('select * from public.get_invitations_atomic(%L,%L)',:'recipient',:'org'),'inbox grants no roster access');
select set_config('request.jwt.claim.sub',:'manager',true);
select is((select count(*) from public.get_invitations_atomic(:'manager',null) where id=:'invite'),0::bigint,'only addressed inbox');
select ok(public.claim_invitation_delivery(:'invite',:'manager',:'org') is not null,'delivery claimed');
update public.invitation_deliveries set outcome='failed' where invitation_id=:'invite';
select is((select delivery_status from public.get_invitations_atomic(:'manager',:'org') where id=:'invite'),'failed','failure persists');
update public.invitation_deliveries set outcome='in_app',sent_at=now() where invitation_id=:'invite';
select is((select delivery_status from public.get_invitations_atomic(:'manager',:'org') where id=:'invite'),'in_app','reserved domain outcome');
update public.organization_invitations set status='expired' where id=:'invite';
select set_config('request.jwt.claim.sub',:'recipient',true);
select is((select count(*) from public.get_invitations_atomic(:'recipient',null) where id=:'invite'),0::bigint,'expired hidden');
select set_config('request.jwt.claim.sub',:'manager',true);

create function pg_temp.stage(org uuid,actor uuid,realm text) returns boolean language plpgsql as $$
declare consent uuid := gen_random_uuid();
begin
  insert into public.quickbooks_oauth_sessions(id,session_token,organization_id,user_id,nonce,expires_at,used_at)
    values(consent,consent::text,org,actor,'fixture',now()+interval '5 minutes',now());
  return public.bind_quickbooks_consent(consent,org,realm,'access-fixture','refresh-fixture',
    now()+interval '1 hour',now()+interval '1 day',null,'Company '||realm,'sandbox');
end;
$$;

select ok(not has_table_privilege('authenticated','public.quickbooks_connection_reviews','select'),'private reviews');
select ok(not has_function_privilege('authenticated','public.begin_quickbooks_revoke(uuid,uuid,uuid)','execute'),'provider worker only');
select ok(pg_temp.stage(:'org',:'manager','101'),'first authorization');
select ok(not pg_temp.stage(:'org',:'manager','102'),'simultaneous review refused');
select connection_id as review from public.get_quickbooks_connection_status(:'org') \gset
select secret_id as saved from public.quickbooks_connection_reviews where id=:'review' \gset
select ok(can_confirm and not is_connected and company_name='Company 101' and environment='sandbox',
  'identified but inactive') from public.get_quickbooks_connection_status(:'org');
select ok(public.begin_quickbooks_revoke(:'org',:'review',null) is null,'worker cannot cancel a fresh review');
select ok(not public.confirm_quickbooks_company(:'org',:'review',:'recipient',true),'wrong actor cannot approve');
select ok(not public.confirm_quickbooks_company(gen_random_uuid(),:'review',:'manager',true),'wrong organization cannot approve');
select ok(public.confirm_quickbooks_company(:'org',:'review',:'manager',false),'confirmed');
select ok(not public.confirm_quickbooks_company(:'org',:'review',:'manager',false),'stale review refused');
select ok(not pg_temp.stage(:'org',:'manager','103'),'active company prevents a second authorization');
select id as active from public.quickbooks_credentials where organization_id=:'org' \gset
select ok(exists(select from vault.secrets where id=:'saved'),'vault pair transferred to active connection');
insert into public.customers(organization_id,name,quickbooks_customer_id) values(:'org','Existing customer','cust-1');
select ok(public.begin_quickbooks_revoke(:'org',:'active',null) is null,'worker cannot disconnect active companies');
select public.begin_quickbooks_revoke(:'org',:'active',:'manager')->>'claim' as first_attempt \gset
select ok(not is_connected and review_state='revoking','disabled locally before provider call')
  from public.get_quickbooks_connection_status(:'org');
select ok(public.begin_quickbooks_revoke(:'org',:'active',:'manager') is null,'concurrent revoke refused');
select ok(public.finish_quickbooks_revoke(:'active',:'first_attempt',false),'provider outage');
select ok(not pg_temp.stage(:'org',:'manager','102'),'pending revoke prevents reauthorization');
select public.begin_quickbooks_revoke(:'org',:'active',:'manager')->>'claim' as retry \gset
select ok(not public.finish_quickbooks_revoke(:'active',:'first_attempt',true),'stale lease refused');
select ok(public.finish_quickbooks_revoke(:'active',:'retry',true),'retry succeeded');
select ok(not exists(select from vault.secrets where id=:'saved'),'vault cleanup');
select ok(pg_temp.stage(:'org',:'manager','101'),'reconnect');
select ok(not switching and mapping_count=1 and public.confirm_quickbooks_company(:'org',connection_id,:'manager',false),
  'same company keeps mapping') from public.get_quickbooks_connection_status(:'org');
select id as active from public.quickbooks_credentials where organization_id=:'org' \gset
select ok(success,'legacy disconnect queues provider revoke') from public.disconnect_quickbooks(:'org','101');
select public.begin_quickbooks_revoke(:'org',:'active',null)->>'claim' as scheduled \gset
select ok(public.finish_quickbooks_revoke(:'active',:'scheduled',true),'scheduled cleanup');
select ok(pg_temp.stage(:'org',:'manager','102'),'different company');
select connection_id as review from public.get_quickbooks_connection_status(:'org') \gset
select ok(not public.confirm_quickbooks_company(:'org',:'review',:'manager',false),'mapping reset requires separate consent');
select ok(exists(select from public.customers where organization_id=:'org' and quickbooks_customer_id='cust-1'),'preserved before approval');
select ok(public.confirm_quickbooks_company(:'org',:'review',:'manager',true),'switch with explicit reset');
select ok(exists(select from public.customers where organization_id=:'org' and quickbooks_customer_id is null),'customer preserved without stale link');
select id as active from public.quickbooks_credentials where organization_id=:'org' \gset
select public.begin_quickbooks_revoke(:'org',:'active',:'manager')->>'claim' as claim \gset
select ok(public.finish_quickbooks_revoke(:'active',:'claim',true),'switch back allowed');
select ok(pg_temp.stage(:'org',:'manager','101'),'new review');
update public.quickbooks_connection_reviews set review_deadline=now()-interval '1 minute' where organization_id=:'org'
  returning id as review \gset
select ok(not public.confirm_quickbooks_company(:'org',:'review',:'manager',true),'expired confirmation fails');
select public.begin_quickbooks_revoke(:'org',:'review',null)->>'claim' as claim \gset
select ok(public.finish_quickbooks_revoke(:'review',:'claim',true),'expired cleanup');
select ok(exists(select from public.audit_log where organization_id=:'org' and actor_id=:'manager' and entity_name='QuickBooks connected'),'connection actor');
select ok(exists(select from public.audit_log where organization_id=:'org' and entity_name='Invitation email failed'),'failure audited');
select ok(not exists(select from public.audit_log where organization_id=:'org' and metadata::text ~ 'access-fixture|refresh-fixture|invitation_token'),'redacted audit');
-- The company lookup and Intuit revoke can fail during the same outage.
insert into public.quickbooks_oauth_sessions(session_token,organization_id,user_id,nonce,expires_at,used_at)
  values('lookup-fixture',:'org',:'manager','cleanup',now()+interval '5 minutes',now()) returning id as failed_lookup \gset
select ok(public.bind_quickbooks_consent(:'failed_lookup',:'org','104','access-fixture','refresh-fixture',
  now()+interval '1 hour',now()+interval '1 day',null,null,'sandbox'),'unverified grant retained for cleanup');
select ok(not is_connected and not can_confirm and review_state='revoking' and connection_id=:'failed_lookup',
  'unverified grant cannot be activated') from public.get_quickbooks_connection_status(:'org');
select ok(not public.confirm_quickbooks_company(:'org',:'failed_lookup',:'manager',true),'cannot confirm failed lookup');
select public.begin_quickbooks_revoke(:'org',:'failed_lookup',null)->>'claim' as first_cleanup \gset
select ok(public.finish_quickbooks_revoke(:'failed_lookup',:'first_cleanup',false),'Intuit unavailable');
select ok(exists(select from public.quickbooks_connection_reviews where id=:'failed_lookup' and retry_at is not null
  and status='revoking' and secret_id is not null),'worker can retry after provider outage');
update public.quickbooks_connection_reviews set retry_at=now()-interval '1 minute' where id=:'failed_lookup';
select public.begin_quickbooks_revoke(:'org',:'failed_lookup',null)->>'claim' as second_cleanup \gset
select ok(public.finish_quickbooks_revoke(:'failed_lookup',:'second_cleanup',true),'worker finished cleanup');
select * from finish();
rollback;
