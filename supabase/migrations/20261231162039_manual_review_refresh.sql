-- Another admin can remove the last approved copy without changing Drive.
-- Include the same organization-scoped marker in both admin snapshots. Use
-- document identity and published version so replacing one copy with another
-- also changes the marker when the number of documents stays the same.
do $migration$
declare
  manager text := pg_get_functiondef('manual_library.manage_equipment_manuals(uuid,text,jsonb)'::regprocedure);
  catalog_key text := $key$'machines',coalesce($key$;
  inbox_key text := $key$'missing',missing_manuals,$key$;
  -- Order-independent cache validator. Send text to preserve all 64 bits in JS.
  stamp text := $sql$(select coalesce(bit_xor(hashtextextended(m.id::text,m.current_version)),0)::text
        from manual_library.documents m where m.organization_id=p_org)$sql$;
begin
  if strpos(manager,'''catalogStamp''')=0 then
    if strpos(manager,catalog_key)=0 or strpos(manager,inbox_key)=0 then
      raise exception 'Unexpected manual catalog or inbox response';
    end if;
    -- Each value is read in the same statement as its payload, after the
    -- existing admin guard. The crew list and the Drive worker are unchanged.
    manager := replace(manager,catalog_key,
      $sql$'catalogStamp',$sql$ || stamp || $sql$,
      $sql$ || catalog_key);
    execute replace(manager,inbox_key,inbox_key ||
      $sql$
      'catalogStamp',case when p_params->>'statusOnly'='true' then null else $sql$ || stamp || $sql$ end,$sql$);
  end if;
end
$migration$;
