-- The full queue drain requires a service credential. When only the scheduler's
-- gateway credential exists, authorize one pass over committed removal paths.
create table maintenance.file_removal_challenges (
  id uuid primary key default gen_random_uuid(),
  expires timestamptz not null default (clock_timestamp() + interval '1 minute')
);
alter table maintenance.file_removal_challenges enable row level security;
revoke all on maintenance.file_removal_challenges from public, anon, authenticated, service_role;

create function public.consume_file_removal_challenge(p_challenge uuid)
returns boolean language sql security definer set search_path = '' as $$
  with consumed as (
    delete from maintenance.file_removal_challenges
    where id = p_challenge and expires > clock_timestamp()
    returning id
  )
  select exists(select from consumed);
$$;
revoke all on function public.consume_file_removal_challenge(uuid) from public, anon, authenticated;
grant execute on function public.consume_file_removal_challenge(uuid) to service_role;

create or replace function public.invoke_queue_worker()
returns void language plpgsql security definer set search_path = '' as $$
declare
  host text;
  bearer text;
  challenge uuid;
  payload jsonb := '{}';
begin
  if session_user <> 'postgres' then
    raise exception 'Access denied: invoke_queue_worker can only be called by the pg_cron scheduler as postgres';
  end if;

  delete from maintenance.file_removal_challenges where expires <= clock_timestamp();
  select nullif(btrim(decrypted_secret), '') into bearer
    from vault.decrypted_secrets where name = 'service_role_key';
  if bearer is null then
    if not exists (select from public.pending_file_removals) then return; end if;
    select nullif(btrim(decrypted_secret), '') into bearer
      from vault.decrypted_secrets where name = 'paperwork_anon_key';
    if bearer is null then
      raise exception 'File cleanup needs a scheduler credential in Vault';
    end if;
    insert into maintenance.file_removal_challenges default values returning id into challenge;
    payload := jsonb_build_object('challenge', challenge);
  end if;

  select rtrim(btrim(decrypted_secret), '/') into host
    from vault.decrypted_secrets where name = 'supabase_url';
  if host is null or host !~ '^https://[a-z0-9-]+[.]supabase[.]co$' then
    raise exception 'Queue worker needs the project URL in Vault';
  end if;

  perform net.http_post(
    url := host || '/functions/v1/queue-worker',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || bearer),
    body := payload, timeout_milliseconds := 55000
  );
end $$;
revoke all on function public.invoke_queue_worker() from public, anon, authenticated, service_role;
comment on function public.invoke_queue_worker() is
  'Dispatch the service queue drain or, with only a gateway credential, one scheduled file cleanup.';
