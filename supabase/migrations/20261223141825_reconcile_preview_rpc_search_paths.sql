BEGIN;
SET LOCAL lock_timeout = '5s';

-- An upgrade from 3.42.3 runs the earlier preview migrations after the
-- definer hardening. Two functions are replaced and two become invokers.
-- Set the final paths explicitly so a fresh install and an upgrade agree.
ALTER FUNCTION public.can_access_work_order_costs(uuid, uuid) SET search_path = public, pg_temp;
ALTER FUNCTION public.get_equipment_pm_status(uuid) SET search_path = public, pg_temp;
ALTER FUNCTION public.get_effective_pm_interval_policy_for_equipment(uuid) SET search_path = public, pg_temp;
ALTER FUNCTION public.get_latest_completed_pm(uuid) SET search_path = public, pg_temp;

COMMIT;
