-- Keep the narrower active-user and pending-organization lookups indexed.
-- Stop if an environment is missing either of the retained access paths.
SET LOCAL lock_timeout = '3s';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT FROM pg_index
    WHERE indexrelid = 'public.idx_organization_members_user_org_status_active'::regclass
      AND indrelid = 'public.organization_members'::regclass AND indisvalid
  ) OR NOT EXISTS (
    SELECT FROM pg_index
    WHERE indexrelid = 'public.idx_org_invitations_pending_unique'::regclass
      AND indrelid = 'public.organization_invitations'::regclass AND indisvalid AND indisunique
  ) THEN
    RAISE EXCEPTION 'Expected active membership and pending invitation indexes';
  END IF;
END
$$;

-- Status is constant inside both partial indexes. The retained indexes above
-- already lead with user_id for active rows and organization_id for pending rows.
DROP INDEX IF EXISTS public.idx_organization_members_user_status;
DROP INDEX IF EXISTS public.idx_org_invitations_org_status_optimized;

-- No current application query, policy, view or function filters on this flag.
-- Keep the column and its default for compatibility with existing clients.
DROP INDEX IF EXISTS public.idx_invitations_offers_account_creation;
