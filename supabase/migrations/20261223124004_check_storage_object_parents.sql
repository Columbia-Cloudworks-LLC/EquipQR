BEGIN;
-- Keep user/record and organization/record layouts used by existing uploads.
-- Parent reads run with the caller's RLS. CASE makes malformed keys invisible
-- regardless of the order in which PostgreSQL evaluates policy clauses.
DO $$
DECLARE
  spec record;
  read_scope text;
  write_scope text;
  action text;
  policy text;
BEGIN
  FOR spec IN SELECT * FROM (VALUES
    ('team_images','team-images','teams',true,
      'public.is_org_operational_admin((SELECT auth.uid()), p.organization_id)'),
    ('inventory_images','inventory-item-images','inventory_items',true,
      'public.can_manage_inventory(p.organization_id)'),
    ('equip_note_images','equipment-note-images','equipment',false,
      '(storage.foldername(objects.name))[1] = (SELECT auth.uid())::text'),
    ('work_order_images','work-order-images','work_orders',false,
      '(storage.foldername(objects.name))[1] = (SELECT auth.uid())::text')
  ) AS s(prefix,bucket,parent,org_path,permission) LOOP
    read_scope := format($policy$
      bucket_id = %L AND EXISTS (
        SELECT FROM public.%I p
        WHERE p.id = CASE WHEN (storage.foldername(objects.name))[2] ~*
          '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          THEN (storage.foldername(objects.name))[2]::uuid END
        AND %s AND public.is_org_member((SELECT auth.uid()),p.organization_id)
        AND (%%s)
      )
    $policy$, spec.bucket, spec.parent,
      CASE WHEN spec.org_path THEN '(storage.foldername(objects.name))[1] = p.organization_id::text'
           ELSE 'true' END);
    write_scope := format(read_scope,spec.permission);
    IF spec.bucket = 'inventory-item-images' THEN
      write_scope := format(read_scope, $inventory$
        public.is_org_operational_admin((SELECT auth.uid()),p.organization_id)
        OR (public.can_manage_inventory(p.organization_id) AND objects.owner_id=(SELECT auth.uid())::text)
      $inventory$);
    END IF;
    FOREACH action IN ARRAY ARRAY['select','insert','update','delete'] LOOP
      policy := spec.prefix || '_' || action;
      EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects',policy);
      EXECUTE format('CREATE POLICY %I ON storage.objects FOR %s TO authenticated %s',policy,action,
        CASE action
          WHEN 'select' THEN 'USING (' || format(read_scope,'true') || ')'
          WHEN 'insert' THEN 'WITH CHECK (' || format(read_scope,spec.permission) || ')'
          WHEN 'update' THEN 'USING (' || write_scope || ') WITH CHECK (' || write_scope || ')'
          ELSE 'USING (' || write_scope || ')' END);
    END LOOP;
  END LOOP;
END;
$$;
COMMIT;
