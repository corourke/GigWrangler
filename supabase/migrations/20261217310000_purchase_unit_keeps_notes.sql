-- #529: a unit's own notes (per lot) are kept when the app sends them for a unit under an item it named (the
-- previous version always left them empty there). With no item named, one is found or made from the fields
-- sent and a description sent is that item's notes, not the unit's. The item's fields come from the item.
CREATE OR REPLACE FUNCTION public.insert_purchase_line_unit(p_line purchases, p_header purchases, p_unit jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_id uuid;
  v_given_id uuid := NULLIF(p_unit->>'equipment_item_id', '')::uuid;
  v_item_id uuid := v_given_id;
  v_item public.equipment_items%ROWTYPE;
BEGIN
  IF (p_unit->>'organization_id')::uuid IS DISTINCT FROM p_line.organization_id THEN
    RAISE EXCEPTION 'Equipment must belong to the purchase''s organization' USING ERRCODE = '42501';
  END IF;

  IF v_item_id IS NOT NULL THEN
    SELECT * INTO v_item FROM public.equipment_items WHERE id = v_item_id AND organization_id = p_line.organization_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Equipment must use an item of its own organization' USING ERRCODE = '42501';
    END IF;
  ELSE
    -- An item found or made from the fields sent: any description sent is the item's notes.
    v_item_id := public.equipment_item_for(
      p_line.organization_id,
      COALESCE(NULLIF(p_unit->>'manufacturer_model', ''), NULLIF(p_line.description, ''), 'Purchased item'),
      COALESCE(NULLIF(p_unit->>'category', ''), NULLIF(p_line.category, ''), NULLIF(p_header.category, ''), 'Uncategorized'),
      NULLIF(p_unit->>'type', ''), p_unit->>'description', NULLIF(p_unit->>'insurance_class', ''), auth.uid());
    SELECT * INTO v_item FROM public.equipment_items WHERE id = v_item_id;
  END IF;

  INSERT INTO public.assets (
    organization_id, purchase_id, purchase_line_id, equipment_item_id,
    acquisition_date, vendor, item_price, item_cost,
    category, manufacturer_model, type, description, insurance_class,
    serial_number, tag_number, quantity, replacement_value,
    status, insurance_policy_added, recovery_period,
    created_by, updated_by
  ) VALUES (
    p_line.organization_id, p_line.parent_id, p_line.id, v_item_id,
    COALESCE((p_unit->>'acquisition_date')::date, p_line.purchase_date, p_header.purchase_date, CURRENT_DATE),
    COALESCE(p_unit->>'vendor', p_line.vendor, p_header.vendor),
    COALESCE((p_unit->>'item_price')::numeric, p_line.item_price),
    COALESCE((p_unit->>'item_cost')::numeric, p_line.item_cost),
    v_item.category, v_item.manufacturer_model, v_item.type,
    -- The record's own notes: only what the app sends for this record under an item it named.
    CASE WHEN v_given_id IS NOT NULL THEN NULLIF(p_unit->>'description', '') END,
    v_item.insurance_class,
    NULLIF(btrim(p_unit->>'serial_number'), ''), NULLIF(btrim(p_unit->>'tag_number'), ''),
    COALESCE((p_unit->>'quantity')::numeric, 1),
    (p_unit->>'replacement_value')::numeric,
    COALESCE(NULLIF(p_unit->>'status', ''), 'Active'),
    COALESCE((p_unit->>'insurance_policy_added')::boolean, false),
    -- A period only on a depreciated line; none sent: the category's default.
    CASE WHEN p_line.tax_treatment = 'depreciate' THEN (p_unit->>'recovery_period')::smallint END,
    auth.uid(), auth.uid()
  ) RETURNING id INTO v_id;
  RETURN v_id;
END $function$;
