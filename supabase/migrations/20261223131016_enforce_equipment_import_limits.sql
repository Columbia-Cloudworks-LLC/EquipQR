BEGIN;
CREATE TABLE public.equipment_import_limits (
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  import_id text NOT NULL CHECK (length(import_id) BETWEEN 1 AND 80),
  actor_id uuid NOT NULL,
  team_id uuid,
  next_chunk integer NOT NULL DEFAULT 0,
  row_count integer NOT NULL DEFAULT 0,
  byte_count integer NOT NULL DEFAULT 0,
  cell_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id,import_id)
);
ALTER TABLE public.equipment_import_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.equipment_import_limits FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.equipment_import_limits TO service_role;
CREATE FUNCTION public.reserve_import_chunk(p_org uuid,p_import text,p_actor uuid,p_team uuid,
  p_index integer,p_rows integer,p_bytes integer,p_cells integer)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF p_index NOT BETWEEN 0 AND 19 OR p_rows NOT BETWEEN 1 AND 500
    OR p_bytes NOT BETWEEN 1 AND 5242880 OR p_cells NOT BETWEEN 1 AND 64000
    OR NOT public.is_org_admin(p_actor,p_org)
    OR (p_team IS NOT NULL AND NOT EXISTS (SELECT FROM public.teams WHERE id=p_team AND organization_id=p_org))
    THEN RETURN false; END IF;
  IF p_index=0 THEN
    INSERT INTO public.equipment_import_limits(organization_id,import_id,actor_id,team_id)
      VALUES(p_org,p_import,p_actor,p_team) ON CONFLICT DO NOTHING;
  END IF;
  UPDATE public.equipment_import_limits
    SET row_count=row_count+p_rows, byte_count=byte_count+p_bytes,
      cell_count=cell_count+p_cells, next_chunk=next_chunk+1
    WHERE organization_id=p_org AND import_id=p_import AND actor_id=p_actor
      AND team_id IS NOT DISTINCT FROM p_team AND next_chunk=p_index
      AND row_count+p_rows<=10000 AND byte_count+p_bytes<=5242880 AND cell_count+p_cells<=1000000
      AND created_at>now()-interval '24 hours';
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.reserve_import_chunk(uuid,text,uuid,uuid,integer,integer,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_import_chunk(uuid,text,uuid,uuid,integer,integer,integer,integer) TO service_role;
COMMIT;
