-- The maintenance dashboard, exports and workspace counts select one shop.
-- A single B-tree supports that prefix and both current and historical rows.
-- Keep the old indexes until the replacement and retained lookups are valid.
SET LOCAL lock_timeout = '3s';

CREATE INDEX IF NOT EXISTS pm_organization_history_idx
  ON public.preventative_maintenance (organization_id, is_historical);

DO $$
BEGIN
  IF EXISTS (
    SELECT FROM (VALUES
      ('public.preventative_maintenance'::regclass, 'pm_organization_history_idx',
        ARRAY['organization_id', 'is_historical']),
      ('public.equipment_notes'::regclass, 'idx_equipment_notes_equipment_created',
        ARRAY['equipment_id', 'created_at']),
      ('public.equipment_notes'::regclass, 'idx_equipment_notes_author_id',
        ARRAY['author_id']),
      ('public.equipment_notes'::regclass, 'equipment_notes_equipment_org_idx',
        ARRAY['equipment_id', 'organization_id'])
    ) AS expected(rel, name, keys)
    WHERE NOT EXISTS (
      SELECT FROM pg_index i
      JOIN pg_class c ON c.oid = i.indexrelid
      JOIN pg_am am ON am.oid = c.relam
      WHERE i.indrelid = expected.rel AND c.relname = expected.name
        AND i.indisvalid AND i.indisready AND i.indpred IS NULL AND am.amname = 'btree'
        AND ARRAY(SELECT pg_get_indexdef(i.indexrelid, n, true)
                  FROM generate_series(1, i.indnkeyatts) n) = expected.keys
    )
  ) THEN
    RAISE EXCEPTION 'Expected complete coverage for maintenance and equipment notes';
  END IF;
END
$$;

DROP INDEX IF EXISTS public.idx_pm_historical;
DROP INDEX IF EXISTS public.idx_preventative_maintenance_organization_id;

-- The gallery filters by equipment and joins the author profile by ID.
-- Saved-note retries already identify one row by its primary key.
DROP INDEX IF EXISTS public.idx_equipment_notes_equipment_author;
