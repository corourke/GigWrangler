-- #516: consolidate duplicate equipment items.
--   move_equipment_to_item   moves one lot or unit to another item of the same organization.
--   delete_equipment_item    deletes an item that has no records left and that no kit line uses.
--
-- A move changes only which item the record is, and the record's own copy of that item's name:
-- category, manufacturer_model, type and insurance_class (assets still keeps these beside the item).
-- Everything that points at the record (kit lines, scan history, the purchase line and its link,
-- written-off and maintenance links) is keyed on the record's id, which does not change, so it
-- stays right. Cost, dates, quantity, serial or tag and the tax treatment are not touched. "Any N"
-- kit lines stay on the item they were written against. Written-off and in-maintenance records may move.

-- The tax-year guard, in one place so it is easy to loosen: depreciated equipment whose purchase
-- falls in a filed (locked) tax year can't change category, since the filed figures group by category.
-- Returns the filed year when the move is blocked, else NULL.
CREATE OR REPLACE FUNCTION public.equipment_move_blocked_by_filed_year(p_asset_id uuid, p_item_id uuid)
RETURNS int LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_asset public.assets%ROWTYPE;
  v_item public.equipment_items%ROWTYPE;
  v_date date;
BEGIN
  SELECT * INTO v_asset FROM public.assets WHERE id = p_asset_id;
  SELECT * INTO v_item FROM public.equipment_items WHERE id = p_item_id;
  IF public.equipment_match_key(v_asset.category) = public.equipment_match_key(v_item.category) THEN
    RETURN NULL;
  END IF;
  v_date := public.asset_depreciated_line_date(p_asset_id);
  IF v_date IS NOT NULL AND public.tax_year_is_locked(v_asset.organization_id, v_date) THEN
    RETURN extract(year FROM v_date)::int;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.equipment_move_blocked_by_filed_year(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.move_equipment_to_item(p_asset_id uuid, p_item_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_asset public.assets%ROWTYPE;
  v_item public.equipment_items%ROWTYPE;
  v_year int;
BEGIN
  SELECT * INTO v_asset FROM public.assets WHERE id = p_asset_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Equipment not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.user_is_admin_or_manager_of_org(v_asset.organization_id, auth.uid()) THEN
    RAISE EXCEPTION 'Permission denied: Only Admins and Managers of this organization can change equipment' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_item FROM public.equipment_items WHERE id = p_item_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Equipment item not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_item.organization_id <> v_asset.organization_id THEN
    RAISE EXCEPTION 'Equipment can only move to an item of its own organization' USING ERRCODE = '42501';
  END IF;
  IF v_asset.equipment_item_id = v_item.id THEN
    RETURN;
  END IF;

  v_year := public.equipment_move_blocked_by_filed_year(p_asset_id, p_item_id);
  IF v_year IS NOT NULL THEN
    RAISE EXCEPTION 'This equipment is depreciated in the filed % tax year, so it can''t move to an item in another category.', v_year
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.assets
     SET equipment_item_id = v_item.id,
         category = v_item.category,
         manufacturer_model = v_item.manufacturer_model,
         type = v_item.type,
         insurance_class = v_item.insurance_class,
         updated_by = auth.uid()
   WHERE id = p_asset_id;
END $$;
REVOKE ALL ON FUNCTION public.move_equipment_to_item(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.move_equipment_to_item(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_equipment_item(p_item_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_item public.equipment_items%ROWTYPE;
  v_records int;
  v_lines int;
BEGIN
  SELECT * INTO v_item FROM public.equipment_items WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Equipment item not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.user_is_admin_or_manager_of_org(v_item.organization_id, auth.uid()) THEN
    RAISE EXCEPTION 'Permission denied: Only Admins and Managers of this organization can change equipment' USING ERRCODE = '42501';
  END IF;
  SELECT count(*) INTO v_records FROM public.assets WHERE equipment_item_id = p_item_id;
  IF v_records > 0 THEN
    RAISE EXCEPTION 'This item still has % record(s), retired ones included. Move or delete them first.', v_records
      USING ERRCODE = '23503';
  END IF;
  SELECT count(*) INTO v_lines FROM public.kit_components WHERE equipment_item_id = p_item_id;
  IF v_lines > 0 THEN
    RAISE EXCEPTION 'A kit uses this item (% kit line(s) ask for any of it). Remove those lines first.', v_lines
      USING ERRCODE = '23503';
  END IF;
  DELETE FROM public.equipment_items WHERE id = p_item_id;
END $$;
REVOKE ALL ON FUNCTION public.delete_equipment_item(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_equipment_item(uuid) TO authenticated;
