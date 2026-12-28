-- #1703. Only the monitoring function and the scheduler use these RPCs.
-- No queue is read with pgmq.read and no existing message is changed on migration.
begin;

create or replace function public.monitoring_queue_health()
returns table (queue_name text, oldest_visible_age_seconds bigint, archived_24h bigint)
language sql stable security definer set search_path = ''
as $$
  select 'notifications'::text,
    floor(extract(epoch from statement_timestamp() - min(enqueued_at)))::bigint,
    (select count(*) from pgmq.a_notifications
      where archived_at >= statement_timestamp() - interval '24 hours')
  from pgmq.q_notifications where vt <= statement_timestamp()
  union all
  select 'exports'::text,
    floor(extract(epoch from statement_timestamp() - min(enqueued_at)))::bigint,
    (select count(*) from pgmq.a_exports
      where archived_at >= statement_timestamp() - interval '24 hours')
  from pgmq.q_exports where vt <= statement_timestamp()
$$;

revoke all on function public.monitoring_queue_health() from public, anon, authenticated;
grant execute on function public.monitoring_queue_health() to service_role;

-- Recheck the age and delivery attempt under lock. A worker whose lease was
-- superseded cannot archive another worker's message. Trust only the stored
-- payload, never caller-supplied job IDs or organization IDs.
create or replace function public.archive_expired_queue_message(
  p_queue_name text, p_msg_id bigint, p_read_ct integer
) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  payload jsonb;
  job_id uuid;
  job_status text;
begin
  if p_queue_name = 'notifications' then
    perform 1 from pgmq.q_notifications
      where msg_id = p_msg_id and read_ct = p_read_ct
        and enqueued_at < statement_timestamp() - interval '1 hour'
      for update;
    if not found then return 'unchanged'; end if;
  elsif p_queue_name = 'exports' then
    select message into payload from pgmq.q_exports
      where msg_id = p_msg_id and read_ct = p_read_ct
        and enqueued_at < statement_timestamp() - interval '24 hours'
      for update;
    if not found then return 'unchanged'; end if;

    -- A completed, orphaned or duplicate message can be archived without
    -- changing a job. Leave a processing job and its message with its owner.
    if pg_input_is_valid(payload->>'export_log_id', 'uuid') then
      select id, status into job_id, job_status from public.export_request_log
        where id = (payload->>'export_log_id')::uuid
          and organization_id::text = payload->>'organization_id'
          and user_id::text = payload->>'user_id'
          and report_type = payload->>'report_type'
          and job_mode = 'async' and pgmq_msg_id = p_msg_id
        for update;
      if job_status = 'processing' then return 'processing'; end if;
      if job_status = 'pending' then
        update public.export_request_log
          set status = 'failed', completed_at = statement_timestamp(),
              error_message = 'Export expired. Run it again.'
          where id = job_id and organization_id::text = payload->>'organization_id'
            and status = 'pending';
      end if;
    end if;
  else
    raise exception 'Unknown delivery queue' using errcode = '22023';
  end if;

  -- A failed archive rolls back the export update as well.
  if pgmq.archive(p_queue_name, p_msg_id) is not true then
    raise exception 'Could not archive expired message';
  end if;
  return 'archived';
end;
$$;

revoke all on function public.archive_expired_queue_message(text, bigint, integer)
  from public, anon, authenticated;
grant execute on function public.archive_expired_queue_message(text, bigint, integer)
  to service_role;

commit;
