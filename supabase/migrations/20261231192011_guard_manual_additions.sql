-- Check the editor's snapshot after acquiring the same shop and manual locks
-- as publication and detachment. A separate action fails closed on older servers.
do $migration$
declare
  manager text := pg_get_functiondef('manual_library.manage_equipment_manuals(uuid,text,jsonb)'::regprocedure);
  guard text := $key$    if p_action<>'assign' and d.revision is distinct from (p_params->>'revision')::int then$key$;
begin
  if strpos(manager,'''add_links''')>0 then return; end if;
  if strpos(manager,guard)=0 or strpos(manager,'where id=mid and organization_id=p_org for update;')=0 then
    raise exception 'Unexpected manual revision check';
  end if;
  execute replace(manager,guard,$sql$    if p_action='add_links' then
      -- An exclusion the editor saw can be reversed deliberately. Never
      -- restore a link another admin has since excluded, even in a batch.
      if p_params->'expectedVersion' is distinct from to_jsonb(d.current_version)
         or p_params ? 'detach' or exists (
           select from manual_library.assignments a
           where a.manual_id=mid and a.organization_id=p_org and a.excluded
             and a.equipment_id in (select value::uuid from jsonb_array_elements_text(p_params->'attach'))
             and not coalesce((p_params->'expectedExclusions') ? a.equipment_id::text,false)
         ) then
        raise exception 'Manual changed. Refresh the library and review again.';
      end if;
      -- Reuse the bulk assignment validation and upsert, without writing
      -- metadata or requiring an unchanged revision for unrelated additions.
      p_action:='assign';
    end if;
$sql$ || guard);
end
$migration$;
