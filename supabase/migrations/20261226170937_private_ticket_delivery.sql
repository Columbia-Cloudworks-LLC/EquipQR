-- Keep the receipt, quota check and evidence in one transaction. Only the
-- authenticated create-ticket handler can enqueue, via its service role client.
create table public.ticket_deliveries (
  ticket_id uuid primary key references public.tickets(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  evidence jsonb not null default '{}'::jsonb check (octet_length(evidence::text) <= 1100000),
  unique (user_id, request_id)
);
alter table public.ticket_deliveries enable row level security;
revoke all on public.ticket_deliveries from public, anon, authenticated;
grant select, insert, update, delete on public.ticket_deliveries to service_role;
create index ticket_deliveries_pending on public.ticket_deliveries(created_at) where delivered_at is null;

-- Issue numbers are unique within a repository only. The old public webhook
-- and private delivery worker both match the full, canonical issue URL.
create unique index uq_tickets_github_url on public.tickets(github_issue_url)
  where github_issue_url is not null;
drop index if exists public.uq_tickets_github_issue_number;

create or replace function public.enqueue_support_ticket(
  p_user_id uuid, p_request_id uuid, p_description text, p_metadata jsonb,
  p_evidence jsonb, p_exempt boolean
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  receipt uuid;
  retry_at timestamptz;
begin
  perform pg_advisory_xact_lock(hashtextextended('ticket:' || p_user_id::text, 0));
  select ticket_id into receipt from public.ticket_deliveries
    where user_id = p_user_id and request_id = p_request_id;
  if found then
    return jsonb_build_object('ticketId',receipt);
  end if;

  if p_exempt is not true then
    select max(created_at) + interval '1 hour' into retry_at
      from public.tickets where user_id = p_user_id;
    if retry_at > now() then
      return jsonb_build_object('retryAt',retry_at);
    end if;
  end if;

  insert into public.tickets(user_id, title, description, metadata)
    values (p_user_id, left(regexp_replace(p_description,'[[:space:]]+',' ','g'), 100),
            p_description, p_metadata) returning id into receipt;
  insert into public.ticket_deliveries(ticket_id, user_id, request_id, evidence)
    values (receipt, p_user_id, p_request_id, p_evidence);
  return jsonb_build_object('ticketId',receipt);
end;
$$;
revoke all on function public.enqueue_support_ticket(uuid,uuid,text,jsonb,jsonb,boolean)
  from public, anon, authenticated;
grant execute on function public.enqueue_support_ticket(uuid,uuid,text,jsonb,jsonb,boolean)
  to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ticket-evidence','ticket-evidence',false,1500000,array['image/jpeg','image/svg+xml'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
