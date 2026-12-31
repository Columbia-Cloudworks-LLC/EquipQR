CREATE OR REPLACE FUNCTION "public"."get_alternates_for_inventory_item"("p_organization_id" "uuid", "p_inventory_item_id" "uuid") RETURNS TABLE("group_id" "uuid", "group_name" "text", "group_status" "public"."verification_status", "group_verified" boolean, "group_notes" "text", "identifier_id" "uuid", "identifier_type" "public"."part_identifier_type", "identifier_value" "text", "identifier_manufacturer" "text", "inventory_item_id" "uuid", "inventory_name" "text", "inventory_sku" "text", "quantity_on_hand" integer, "low_stock_threshold" integer, "default_unit_cost" numeric, "location" "text", "image_url" "text", "is_in_stock" boolean, "is_low_stock" boolean, "is_primary" boolean, "is_source_item" boolean)
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
BEGIN
  PERFORM public.assert_inventory_read_access(p_organization_id);

  RETURN QUERY
  WITH item_groups AS (
    SELECT DISTINCT pagm.group_id
    FROM public.part_alternate_group_members pagm
    WHERE pagm.inventory_item_id = p_inventory_item_id

    UNION

    SELECT DISTINCT pagm.group_id
    FROM public.part_alternate_group_members pagm
    INNER JOIN public.part_identifiers pi ON pagm.part_identifier_id = pi.id
    WHERE pi.inventory_item_id = p_inventory_item_id
  )
  SELECT
    pag.id AS group_id,
    pag.name AS group_name,
    pag.status AS group_status,
    (pag.status = 'verified') AS group_verified,
    concat_ws(' · ',case when pag.replaces_primary then 'Replaces primary only' end,pag.description,pag.notes) AS group_notes,
    pi.id AS identifier_id,
    pi.identifier_type,
    pi.raw_value AS identifier_value,
    pi.manufacturer AS identifier_manufacturer,
    ii.id AS inventory_item_id,
    ii.name AS inventory_name,
    ii.sku AS inventory_sku,
    COALESCE(ii.quantity_on_hand, 0) AS quantity_on_hand,
    COALESCE(ii.low_stock_threshold, 5) AS low_stock_threshold,
    ii.default_unit_cost,
    ii.location,
    ii.image_url,
    (COALESCE(ii.quantity_on_hand, 0) > 0) AS is_in_stock,
    (COALESCE(ii.quantity_on_hand, 0) <= COALESCE(ii.low_stock_threshold, 5)) AS is_low_stock,
    pagm.is_primary,
    (ii.id = p_inventory_item_id) AS is_source_item
  FROM item_groups ig
  INNER JOIN public.part_alternate_groups pag ON pag.id = ig.group_id
  INNER JOIN public.part_alternate_group_members pagm ON pagm.group_id = pag.id
  LEFT JOIN public.part_identifiers pi ON pi.id = pagm.part_identifier_id
  LEFT JOIN public.inventory_items ii ON ii.id = COALESCE(pagm.inventory_item_id, pi.inventory_item_id)
  WHERE pag.organization_id = p_organization_id and pag.status<>'deprecated'
    and (not pag.replaces_primary or exists(
      select from public.part_alternate_group_members src
      left join public.part_identifiers ident on ident.id=src.part_identifier_id
      where src.group_id=pag.id and src.is_primary and coalesce(src.inventory_item_id,ident.inventory_item_id)=p_inventory_item_id));
END;
$$;







CREATE OR REPLACE FUNCTION "public"."get_alternates_for_part_number"("p_organization_id" "uuid", "p_part_number" "text") RETURNS TABLE("group_id" "uuid", "group_name" "text", "group_status" "public"."verification_status", "group_verified" boolean, "group_notes" "text", "identifier_id" "uuid", "identifier_type" "public"."part_identifier_type", "identifier_value" "text", "identifier_manufacturer" "text", "inventory_item_id" "uuid", "inventory_name" "text", "inventory_sku" "text", "quantity_on_hand" integer, "low_stock_threshold" integer, "default_unit_cost" numeric, "location" "text", "image_url" "text", "is_in_stock" boolean, "is_low_stock" boolean, "is_primary" boolean, "is_matching_input" boolean)
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
DECLARE
  v_norm_value TEXT;
  v_search_pattern TEXT;
BEGIN
  PERFORM public.assert_inventory_read_access(p_organization_id);

  v_norm_value := lower(trim(p_part_number));
  v_search_pattern := v_norm_value || '%';

  IF v_norm_value IS NULL OR public.inventory_number(v_norm_value) = '' THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH matching_identifiers AS (
    SELECT pi.id AS matched_id,pi.inventory_item_id AS linked_item
    FROM public.part_identifiers pi
    WHERE pi.organization_id = p_organization_id
      AND (pi.norm_value = v_norm_value OR pi.norm_value ILIKE v_search_pattern OR public.inventory_number(pi.norm_value) like '%'||public.inventory_number(v_norm_value)||'%')
  ),
  matching_groups AS (
    SELECT DISTINCT pagm.group_id
    FROM public.part_alternate_group_members pagm
    INNER JOIN matching_identifiers mi ON pagm.part_identifier_id = mi.matched_id

    UNION

    SELECT DISTINCT pagm.group_id
    FROM public.part_alternate_group_members pagm
    INNER JOIN public.inventory_items ii ON pagm.inventory_item_id = ii.id
    WHERE ii.organization_id = p_organization_id
      AND (
        ii.id IN (SELECT linked_item FROM matching_identifiers)
        OR lower(trim(ii.sku)) = v_norm_value
        OR lower(trim(ii.sku)) ILIKE v_search_pattern OR public.inventory_number(ii.sku) like '%'||public.inventory_number(v_norm_value)||'%'
        OR lower(trim(ii.external_id)) = v_norm_value
        OR lower(trim(ii.external_id)) ILIKE v_search_pattern OR public.inventory_number(ii.external_id) like '%'||public.inventory_number(v_norm_value)||'%'
      )
  ),
  group_results AS (
    SELECT
      pag.id AS group_id,
      pag.name AS group_name,
      pag.status AS group_status,
      (pag.status = 'verified') AS group_verified,
      concat_ws(' · ',case when pag.replaces_primary then 'Replaces primary only' end,pag.description,pag.notes) AS group_notes,
      pi.id AS identifier_id,
      pi.identifier_type,
      pi.raw_value AS identifier_value,
      pi.manufacturer AS identifier_manufacturer,
      ii.id AS inventory_item_id,
      ii.name AS inventory_name,
      ii.sku AS inventory_sku,
      COALESCE(ii.quantity_on_hand, 0) AS quantity_on_hand,
      COALESCE(ii.low_stock_threshold, 5) AS low_stock_threshold,
      ii.default_unit_cost,
      ii.location,
      ii.image_url,
      (COALESCE(ii.quantity_on_hand, 0) > 0) AS is_in_stock,
      (coalesce(ii.low_stock_threshold,5)>0 and COALESCE(ii.quantity_on_hand, 0) <= COALESCE(ii.low_stock_threshold, 5)) AS is_low_stock,
      pagm.is_primary,
      (
        ii.id IN (SELECT linked_item FROM matching_identifiers)
        OR (pi.norm_value IS NOT NULL AND (pi.norm_value = v_norm_value OR pi.norm_value ILIKE v_search_pattern OR public.inventory_number(pi.norm_value) like '%'||public.inventory_number(v_norm_value)||'%'))
        OR (ii.sku IS NOT NULL AND (lower(trim(ii.sku)) = v_norm_value OR lower(trim(ii.sku)) ILIKE v_search_pattern OR public.inventory_number(ii.sku) like '%'||public.inventory_number(v_norm_value)||'%'))
        OR (ii.external_id IS NOT NULL AND (lower(trim(ii.external_id)) = v_norm_value OR lower(trim(ii.external_id)) ILIKE v_search_pattern OR public.inventory_number(ii.external_id) like '%'||public.inventory_number(v_norm_value)||'%'))
      ) AS is_matching_input
    FROM matching_groups mg
    INNER JOIN public.part_alternate_groups pag ON pag.id = mg.group_id
    INNER JOIN public.part_alternate_group_members pagm ON pagm.group_id = pag.id
    LEFT JOIN public.part_identifiers pi ON pi.id = pagm.part_identifier_id
    LEFT JOIN public.inventory_items ii ON ii.id = COALESCE(pagm.inventory_item_id, pi.inventory_item_id)
    WHERE pag.organization_id = p_organization_id and pag.status<>'deprecated'
      and (not pag.replaces_primary or exists (
        select from public.part_alternate_group_members src
        left join public.inventory_items primary_item on primary_item.id=src.inventory_item_id and primary_item.organization_id=p_organization_id
        where src.group_id=pag.id and src.is_primary and (
          src.part_identifier_id in (select matched_id from matching_identifiers) or
          src.inventory_item_id in (select linked_item from matching_identifiers) or
          public.inventory_number(v_norm_value) in (public.inventory_number(primary_item.sku),public.inventory_number(primary_item.external_id)))))
  ),
  direct_inventory_matches AS (
    SELECT
      NULL::UUID AS group_id,
      'Direct Match (No Alternates Defined)'::TEXT AS group_name,
      'unverified'::public.verification_status AS group_status,
      FALSE AS group_verified,
      NULL::TEXT AS group_notes,
      NULL::UUID AS identifier_id,
      NULL::public.part_identifier_type AS identifier_type,
      NULL::TEXT AS identifier_value,
      NULL::TEXT AS identifier_manufacturer,
      ii.id AS inventory_item_id,
      ii.name AS inventory_name,
      ii.sku AS inventory_sku,
      COALESCE(ii.quantity_on_hand, 0) AS quantity_on_hand,
      COALESCE(ii.low_stock_threshold, 5) AS low_stock_threshold,
      ii.default_unit_cost,
      ii.location,
      ii.image_url,
      (COALESCE(ii.quantity_on_hand, 0) > 0) AS is_in_stock,
      (coalesce(ii.low_stock_threshold,5)>0 and COALESCE(ii.quantity_on_hand, 0) <= COALESCE(ii.low_stock_threshold, 5)) AS is_low_stock,
      TRUE AS is_primary,
      TRUE AS is_matching_input
    FROM public.inventory_items ii
    WHERE ii.organization_id = p_organization_id
      AND (
        ii.id IN (SELECT linked_item FROM matching_identifiers)
        OR lower(trim(ii.sku)) = v_norm_value
        OR lower(trim(ii.sku)) ILIKE v_search_pattern OR public.inventory_number(ii.sku) like '%'||public.inventory_number(v_norm_value)||'%'
        OR lower(trim(ii.external_id)) = v_norm_value
        OR lower(trim(ii.external_id)) ILIKE v_search_pattern OR public.inventory_number(ii.external_id) like '%'||public.inventory_number(v_norm_value)||'%'
        OR lower(trim(ii.name)) ILIKE v_search_pattern
      )
      AND NOT EXISTS (select from group_results r where r.inventory_item_id=ii.id)
  ),
  combined_results AS (
    SELECT * FROM group_results
    UNION ALL
    SELECT * FROM direct_inventory_matches
  )
  SELECT * FROM combined_results cr
  ORDER BY
    cr.group_name NULLS LAST,
    cr.is_primary DESC,
    cr.is_in_stock DESC,
    cr.default_unit_cost ASC NULLS LAST,
    cr.inventory_name NULLS LAST;
END;
$$;
