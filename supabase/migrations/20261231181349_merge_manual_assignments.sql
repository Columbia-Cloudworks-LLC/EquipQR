-- Keep the admin guard, publication lock, assignment checks and crew response
-- of the existing RPC. A document revision also changes on assignment edits.
do $migration$
declare
  manager text := pg_get_functiondef('manual_library.manage_equipment_manuals(uuid,text,jsonb)'::regprocedure);
  inbox_start integer := strpos(manager,$key$    return coalesce((select jsonb_build_object('folder',folder$key$);
  inbox_end integer := strpos(manager,$key$  elsif p_action='forget_folder' then$key$);
  previous text := $key$        raise exception 'PDF already saved. Refresh and use the library copy.';$key$;
begin
  if strpos(manager,'''mergeAssignments''')>0 then return; end if;
  if inbox_start=0 or inbox_end<=inbox_start or strpos(manager,previous)=0 or
     strpos(manager,'hashtextextended(m.id::text,m.current_version)')=0 then
    raise exception 'Unexpected manual approval or catalog response';
  end if;
  manager := overlay(manager placing $sql$    -- The library also needs the marker for copies without a connected folder.
    return jsonb_build_object('catalogStamp',(select coalesce(bit_xor(hashtextextended(m.id::text,m.revision)),0)::text
        from manual_library.documents m where m.organization_id=p_org)) ||
      coalesce((select jsonb_build_object('folder',folder,'name',name,'recursive',recursive,
        'automatic',automatic,'checked',checked,'failed',failed,'scanning',cursor_state is not null or lease_until>now() is true,
        'missing',missing_manuals,
        'items',case when p_params->>'statusOnly'='true' then '[]'::jsonb else items end)
        from manual_library.inboxes where organization_id=p_org),'{}');
$sql$ from inbox_start for inbox_end-inbox_start);
  manager := replace(manager,'hashtextextended(m.id::text,m.current_version)',
                             'hashtextextended(m.id::text,m.revision)');
  execute replace(manager,previous,$sql$        -- Only a competing first approval of this exact Drive revision may add
        -- links. The shop lock covers both the match and the assignment write.
        if p_action='create' and drive is not null and p_params->'mergeAssignments'='true'::jsonb then
          select m.* into d from manual_library.documents m
            join manual_library.versions v on v.manual_id=m.id and v.version=m.current_version
            where m.organization_id=p_org and m.drive_id=drive and v.sha256=digest;
          if found then
            -- Leave effective automatic matches alone. Pass unknown and released
            -- IDs through to the usual all-or-nothing equipment validation.
            ids:=array(select distinct x.id from (
              select value::uuid as id from jsonb_array_elements_text(p_params->'attach')
            ) x where not exists (
              select from public.equipment e where e.id=x.id and e.organization_id=p_org
                and e.service_released_at is null and manual_library.assigned(d,e)));
            if cardinality(ids)>0 then
              perform manual_library.manage_equipment_manuals(p_org,'assign',
                jsonb_build_object('id',d.id,'attach',ids));
            end if;
            return jsonb_build_object('alreadyApproved',d.id,'added',cardinality(ids));
          end if;
        end if;
        raise exception 'PDF already saved. Refresh and use the library copy.';$sql$);
end
$migration$;
