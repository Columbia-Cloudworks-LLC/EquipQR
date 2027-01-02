-- Keep only missing shop copy IDs on the connection. Replacing or disconnecting
-- the folder removes its history without touching manuals, assignments or PDFs.
alter table manual_library.inboxes
  add column if not exists missing_manuals uuid[] not null default '{}';

-- Extend the existing lease-checked commit and admin-only inbox response in
-- place. Preserve both signatures, grants and the separate crew response.
do $migration$
declare
  worker text := pg_get_functiondef('public.manual_drive_worker(text,uuid,jsonb)'::regprocedure);
  manager text := pg_get_functiondef('manual_library.manage_equipment_manuals(uuid,text,jsonb)'::regprocedure);
  target text;
begin
  if strpos(worker,'missing_manuals=')=0 then
    target := $old$items=case when finished then pending||(p_params->'batch') else items end,$old$;
    if strpos(worker,target)=0 then raise exception 'Unexpected manual scan commit'; end if;
    execute replace(worker,target,target || $new$
      -- Compare complete inventories by Drive ID, never by title or fingerprint.
      -- A picker import outside this folder has never been in its inventory.
      missing_manuals=case when finished then array(
        select m.id from manual_library.documents m
        where m.organization_id=p_org and m.current_version>0 and m.drive_id is not null
          and (m.id=any(src.missing_manuals) or m.drive_id in (
            select item->>'id' from jsonb_array_elements(src.items) item))
          and not exists (
            select from jsonb_array_elements(src.pending||(p_params->'batch')) item
            where item->>'id'=m.drive_id)
        order by m.id
      ) else missing_manuals end,$new$);
  end if;

  if strpos(manager,'missing_manuals')=0 then
    target := $old$'items',items) from manual_library.inboxes where organization_id=p_org$old$;
    if strpos(manager,target)=0 then raise exception 'Unexpected manual inbox response'; end if;
    -- The open library needs only status. Avoid transferring the PDF inventory.
    execute replace(manager,target,$new$'missing',missing_manuals,
      'items',case when p_params->>'statusOnly'='true' then '[]'::jsonb else items end)
      from manual_library.inboxes where organization_id=p_org$new$);
  end if;
end
$migration$;
