-- Record the exact order revision with the status write. A retry must not
-- infer ownership or a revision from the current status of a mutable order.
create or replace function public.change_order_status_once(p_org uuid,p_key uuid,p_body jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  job uuid := (p_body->>'job')::uuid;
  expected timestamptz := (p_body->>'version')::timestamptz;
  patch jsonb := p_body->'patch';
  receipt jsonb;
begin
  if maintenance.previous(p_org,'order-status',p_key,p_body) is not null then
    select revisions into strict receipt from maintenance.completed_operations
      where actor=auth.uid() and org=p_org and kind='order-status' and request_id=p_key;
    return receipt;
  end if;
  if expected is null or patch->>'status' is null then return null; end if;
  update public.work_orders w set
    status=(patch->>'status')::public.work_order_status,
    assignee_id=case when patch ? 'assignee_id' then (patch->>'assignee_id')::uuid else w.assignee_id end,
    acceptance_date=case when patch ? 'acceptance_date' then (patch->>'acceptance_date')::timestamptz else w.acceptance_date end,
    completed_date=case when patch ? 'completed_date' then (patch->>'completed_date')::timestamptz else w.completed_date end
    where w.organization_id=p_org and w.id=job and w.updated_at=expected
      and (not (p_body ? 'acceptance') or (w.status='submitted'
        and w.assignee_id is not distinct from (p_body#>>'{acceptance,expectedAssigneeId}')::uuid))
    returning jsonb_build_object('id',w.id,'status',w.status,'updated_at',w.updated_at) into receipt;
  if not found then return null; end if;
  insert into maintenance.completed_operations(actor,org,kind,request_id,fingerprint,result,revisions)
    values(auth.uid(),p_org,'order-status',p_key,md5(p_body::text),job,receipt);
  return receipt;
end $$;

revoke all on function public.change_order_status_once(uuid,uuid,jsonb) from public,anon,authenticated;
-- rpc-authenticated-grant-allowed: change_order_status_once
-- rpc-allowlist: invokerClientRpc
grant execute on function public.change_order_status_once(uuid,uuid,jsonb) to authenticated;
