-- The description is an internal note. A token holder may only read the operator-facing checklist.
-- Replace the existing function in place to retain its token validation and execution grants.
CREATE OR REPLACE FUNCTION public.resolve_operator_checkin_by_token(p_token_hash text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row record;
BEGIN
  IF p_token_hash IS NULL OR length(trim(p_token_hash)) = 0 THEN
    RETURN NULL;
  END IF;

  SELECT
    s.id,
    s.organization_id,
    s.equipment_id,
    s.template_id,
    s.enabled,
    jsonb_build_object(
      'id', e.id,
      'name', e.name,
      'serial_number', e.serial_number,
      'manufacturer', e.manufacturer,
      'model', e.model,
      'status', e.status,
      'location', e.location,
      'working_hours', e.working_hours,
      'custom_attributes', e.custom_attributes,
      'organization_id', e.organization_id,
      'team', CASE WHEN t.id IS NULL THEN NULL ELSE jsonb_build_object('id', t.id, 'name', t.name) END,
      'organizations', jsonb_build_object(
        'id', o.id,
        'name', o.name,
        'scan_location_collection_enabled', o.scan_location_collection_enabled
      )
    ) AS equipment,
    jsonb_build_object(
      'id', tpl.id,
      'name', tpl.name,
      'template_data', tpl.template_data,
      'is_active', tpl.is_active
    ) AS template
  INTO v_row
  FROM public.equipment_operator_checkin_settings s
  JOIN public.equipment e
    ON e.id = s.equipment_id
   AND e.organization_id = s.organization_id
  JOIN public.organizations o ON o.id = s.organization_id
  LEFT JOIN public.teams t ON t.id = e.team_id
  JOIN public.operator_checklist_templates tpl
    ON tpl.id = s.template_id
   AND tpl.organization_id = s.organization_id
  WHERE s.public_token_hash = p_token_hash
    AND s.enabled = true
    AND tpl.is_active = true
  LIMIT 1;

  IF v_row IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'organization_id', v_row.organization_id,
    'equipment_id', v_row.equipment_id,
    'template_id', v_row.template_id,
    'enabled', v_row.enabled,
    'equipment', v_row.equipment,
    'template', v_row.template
  );
END;
$$;
