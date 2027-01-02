-- Contract tests for the internal tables and their foreign-key lookups.
BEGIN;
SELECT plan(17);

SELECT is((
  SELECT count(*) FROM pg_policy p JOIN pg_class t ON t.oid = p.polrelid
  WHERE p.polname = 'internal_only' AND t.relrowsecurity
    AND NOT p.polpermissive AND p.polcmd = '*'
    AND p.polroles @> ARRAY['anon'::regrole::oid, 'authenticated'::regrole::oid]
    AND pg_get_expr(p.polqual, p.polrelid) = 'false'
    AND pg_get_expr(p.polwithcheck, p.polrelid) = 'false'
), 59::bigint, 'internal tables explicitly deny reads and writes from both client roles');

SELECT is_empty($$
  SELECT c.oid::regclass FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname IN ('public','equipment_finance','equipment_rental','equipment_trade',
    'equipment_transport','maintenance','manual_library','private_evidence','repair_desk',
    'service_passport','shop_floor','warehouse')
    AND c.relrowsecurity AND NOT EXISTS (SELECT FROM pg_policy WHERE polrelid = c.oid)
$$, 'every application table with row security has an explicit policy');

SELECT is_empty($$
  SELECT c.conrelid::regclass, c.conname FROM pg_constraint c
  JOIN pg_namespace n ON n.oid = c.connamespace
  WHERE c.contype = 'f' AND n.nspname IN ('public','equipment_finance','equipment_rental',
    'equipment_trade','equipment_transport','maintenance','manual_library','private_evidence',
    'repair_desk','service_passport','shop_floor','warehouse')
    AND NOT EXISTS (
      SELECT FROM pg_index i
      WHERE i.indrelid = c.conrelid AND i.indisvalid AND i.indisready
        AND i.indnkeyatts >= cardinality(c.conkey)
        AND NOT EXISTS (
          SELECT FROM unnest(c.conkey) WITH ORDINALITY AS k(col, pos)
          WHERE i.indkey[k.pos::integer - 1] IS DISTINCT FROM k.col
        )
    )
$$, 'application foreign keys retain an index with matching leading columns');

SELECT is_empty($$
  SELECT c.oid::regclass FROM pg_class c WHERE c.oid IN (
    'public.customer_contacts'::regclass, 'public.external_customer_contacts'::regclass,
    'public.part_compatibility_rules'::regclass, 'public.team_members'::regclass)
  AND EXISTS (
    SELECT FROM pg_constraint f WHERE f.conrelid = c.oid AND f.contype = 'f'
    AND NOT EXISTS (SELECT FROM pg_index i WHERE i.indrelid = c.oid
      AND i.indisvalid AND i.indpred IS NULL AND i.indkey[0] = f.conkey[1]))
$$, 'retiring overlapping indexes retains non-partial foreign key coverage');

SELECT has_index('public', 'organization_members', 'idx_organization_members_user_org_status_active',
  ARRAY['user_id', 'organization_id', 'status'], 'active member lookups remain covered by user');
SELECT has_index('public', 'organization_invitations', 'idx_org_invitations_pending_unique',
  'pending invitations retain the organization and email lookup');
SELECT index_is_unique('public', 'organization_invitations', 'idx_org_invitations_pending_unique',
  'a shop cannot send duplicate pending invitations for the same address');
SELECT hasnt_index('public', 'organization_members', 'idx_organization_members_user_status',
  'no duplicate active user lookup');
SELECT hasnt_index('public', 'organization_invitations', 'idx_org_invitations_org_status_optimized',
  'no duplicate pending organization lookup');
SELECT hasnt_index('public', 'organization_invitations', 'idx_invitations_offers_account_creation',
  'the legacy account creation flag has no write-time index cost');

SELECT has_index('public', 'preventative_maintenance', 'pm_organization_history_idx',
  ARRAY['organization_id', 'is_historical'], 'maintenance lists and history share a shop-first lookup');
SELECT has_index('public', 'equipment_notes', 'idx_equipment_notes_equipment_created',
  ARRAY['equipment_id', 'created_at'], 'equipment notes retain chronological access');
SELECT has_index('public', 'equipment_notes', 'idx_equipment_notes_author_id',
  ARRAY['author_id'], 'account operations retain note attribution access');
SELECT has_index('public', 'support_access_events', 'support_access_events_grant_idx',
  ARRAY['grant_id', 'recorded_at'], 'support events remain searchable in grant order');
SELECT hasnt_index('public', 'preventative_maintenance', 'idx_pm_historical',
  'history no longer needs a separate flag-first index');
SELECT hasnt_index('public', 'preventative_maintenance', 'idx_preventative_maintenance_organization_id',
  'no duplicate shop prefix on maintenance');
SELECT hasnt_index('public', 'equipment_notes', 'idx_equipment_notes_equipment_author',
  'no separate equipment and author index on note writes');

SELECT * FROM finish();
ROLLBACK;
