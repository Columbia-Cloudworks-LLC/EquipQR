-- Dashboard callers pass one page of scoped, unreleased equipment IDs.
-- Keep the same interval calculation as the equipment page and evaluate it once per matching machine.
-- Rollback: remove the dashboard caller, then drop public.get_dashboard_pm_statuses(uuid, uuid[]).
CREATE OR REPLACE FUNCTION public.get_dashboard_pm_statuses(p_organization_id uuid, p_equipment_ids uuid[])
RETURNS TABLE(
  equipment_id uuid, last_pm_completed_at timestamptz, interval_value integer, interval_type text,
  is_overdue boolean, days_overdue integer, hours_overdue numeric, template_name text, source text
)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT s.*
  FROM public.equipment AS e
  CROSS JOIN LATERAL public.get_equipment_pm_status(e.id) AS s
  WHERE e.organization_id = p_organization_id
    AND e.service_released_at IS NULL
    AND e.id = ANY (p_equipment_ids)
  ORDER BY e.id;
$$;

REVOKE ALL ON FUNCTION public.get_dashboard_pm_statuses(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_dashboard_pm_statuses(uuid, uuid[]) TO service_role;
-- rpc-authenticated-grant-allowed: get_dashboard_pm_statuses
-- rpc-allowlist: invokerClientRpc
GRANT EXECUTE ON FUNCTION public.get_dashboard_pm_statuses(uuid, uuid[]) TO authenticated;
