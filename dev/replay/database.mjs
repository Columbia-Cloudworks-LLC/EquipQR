import { asUser, db, fixture, id, ten, settled, expect, check, end } from './fixture.mjs';
const {org, owner, admin, other, job, part} = await fixture();
const user = (sql, headers) => asUser(owner, sql, headers);
await check('ID-001 concurrent DSR fulfillment', async () => {
  const dsr = id();
  const revision = await db(`insert into dsr_requests(id,requester_name,requester_email,request_type,status,organization_id)
    values ('${dsr}','Test','${dsr}@example.test','deletion','processing','${org}') returning updated_at;`);
  const run = (at) => asUser(owner, `select fulfill_dsr_deletion('${dsr}','${owner}')`,
    {'x-expected-version':at, 'x-organization-id':org}, 'service_role');
  await settled(() => run(revision));
  expect(await db(`select count(*) from dsr_request_events where dsr_request_id='${dsr}' and summary='All automated SQL fulfillment steps completed'`),1,'completion events');
  expect(await db(`select status from dsr_requests where id='${dsr}'`),'completed','status');
  const stale = id();
  await db(`insert into dsr_requests(id,requester_name,requester_email,request_type,status,organization_id)
    values ('${stale}','Test','${stale}@example.test','deletion','processing','${org}')`);
  await asUser(owner, `select fulfill_dsr_deletion('${stale}','${owner}')`,
    {'x-expected-version':revision,'x-organization-id':org},'service_role').catch(()=>{});
  expect(await db(`select count(*) from dsr_request_events where dsr_request_id='${stale}' and event_type='fulfillment_step_completed'`),0,'stale steps');
});
await check('ID-002 simultaneous ownership transfers', async () => {
  const headers = {'idempotency-key': id()};
  const start = () => user(`select initiate_ownership_transfer('${org}','${admin}','test')`,headers);
  // Hold inserts briefly so every session can reach the pending check.
  const blocker = db('begin; lock table ownership_transfer_requests in share mode; select pg_sleep(2); commit;');
  await new Promise(resolve => setTimeout(resolve, 200));
  const results = await ten(start);
  await blocker;
  const ids = await db(`select id from ownership_transfer_requests where organization_id='${org}'`);
  if (!ids) throw Error(results[0]);
  expect(ids.split('\n').length,1,'transfer rows');
  await ten(() => user(`select cancel_ownership_transfer('${ids}')`));
  await start();
  expect(await db(`select count(*) from ownership_transfer_requests where organization_id='${org}' and status='pending'`),0,'reopened after cancel');
});
await check('ID-005 legacy inventory RPC', async () => {
  const results = await settled(() => user(`select adjust_inventory_quantity('${part}',1,'legacy')`));
  expect(await db(`select quantity_on_hand from inventory_items where id='${part}'`),50,'stock after unkeyed calls');
  if (!results.every(r => r.status === 'rejected' && /permission denied|key required/i.test(r.reason.message))) throw Error('unexpected legacy result');
});
await check('ID-009 delayed labor retry after delete', async () => {
  const cost = id();
  const charge = () => user(`select record_work_order_charge('${org}','${cost}','${job}','Labor',1,100)`);
  await charge();
  expect(await user(`delete from work_order_costs where id='${cost}' returning id`),cost,'deleted charge');
  await settled(charge);
  expect(await db(`select count(*) from work_order_costs where id='${cost}'`),0,'resurrected charges');
});
await check('ID-014 support grant redelivery', async () => {
  const headers = {'idempotency-key':id(), 'x-expected-version':'none'};
  const grant = () => asUser(owner,`select grant_support_with_reason('${org}','${owner}',array['${other}'::uuid],24,'settings',null,'Replay test')`,headers,'service_role');
  await ten(grant);
  const count = () => db(`select count(*) from support_access_events where organization_id='${org}' and event in ('grant','extend')`);
  expect(await count(),1,'grant/extend events');
  const at = await db(`select updated_at from organization_support_grants where organization_id='${org}' and revoked_at is null`);
  const revoke = () => user(`select revoke_support_access('${org}')`,{'x-expected-version':at});
  await revoke();
  await grant();
  expect(await db(`select count(*) from organization_support_grants where organization_id='${org}' and revoked_at is null`),0,'grant after revoke');
  expect(await count(),1,'events after stale grant');
});
await check('ID-015 delayed invitation cancellation', async () => {
  const invitation = id(), invitee = id();
  await db(`insert into auth.users(id,email,role,aud,raw_user_meta_data)
    values ('${invitee}','${invitee}@example.test','authenticated','authenticated','{"name":"Invitee"}')`);
  const token = await db(`insert into organization_invitations(id, organization_id, email, role, invited_by)
    values ('${invitation}','${org}','${invitee}@example.test','member','${owner}') returning invitation_token`);
  const accepted = await asUser(invitee,`select accept_invitation_atomic('${token}')`);
  if (!JSON.parse(accepted).success) throw Error(accepted);
  await settled(() => user(`update organization_invitations set status='expired',expired_at=now() where id='${invitation}'`));
  expect(await db(`select status from organization_invitations where id='${invitation}'`),'accepted','final status');
});
await check('ID-026 duplicate async exports', async () => {
  const key = id();
  await ten(() => user(`select enqueue_export_job('${org}','equipment','{"requestId":"${key}"}')`));
  expect(await db(`select count(*) from export_request_log where organization_id='${org}'`),1,'jobs');
  expect(await db(`select count(*) from pgmq.q_exports where message->>'organization_id'='${org}'`),1,'messages');
});
end();
