-- #529, stage C1: units and lots stop carrying their own copy of what the item says.
--
-- A unit or lot (assets) keeps which item it is (equipment_item_id) and its own notes (description, per lot,
-- Cameron 12-17). Category, manufacturer and model, type and insurance class come from the item. Stage A kept
-- the copies in step while the app was changed to read the item; this stage removes them. The item's
-- description (renamed Notes in a later migration) stays the item's.
--
-- DEPLOY ORDER: this needs the app that reads and writes through the item (every reader and writer is
-- changed in the same release) and it is not safe to run while an older copy of the app is in use.
-- The rename of equipment_items.description to notes is a separate, later migration (C2).

-- 0. Safety check -------------------------------------------------------------------------------------
-- A record whose category differs from its item's would change category (and, for depreciated equipment,
-- the tax report grouping) when its own copy goes. Stop and say so, rather than choose.
DO $$
DECLARE
  v_n integer;
BEGIN
  SELECT count(*) INTO v_n
    FROM public.assets a JOIN public.equipment_items i ON i.id = a.equipment_item_id
   WHERE public.equipment_match_key(a.category) <> public.equipment_match_key(i.category);
  IF v_n > 0 THEN
    RAISE EXCEPTION 'Stopped: % units or lots have a different category from their item. Dropping their own category would regroup them (filed tax figures group by category). Move each to the item with the category it should have, then run this again.', v_n;
  END IF;
END $$;

-- 1. Stage A's keep-in-step triggers go ---------------------------------------------------------------
DROP TRIGGER IF EXISTS assets_a_link_equipment_item ON public.assets;
DROP TRIGGER IF EXISTS assets_b_fill_from_item ON public.assets;
DROP TRIGGER IF EXISTS equipment_items_sync_records ON public.equipment_items;
DROP FUNCTION IF EXISTS public.assets_link_equipment_item();
DROP FUNCTION IF EXISTS public.assets_fill_from_item();
DROP FUNCTION IF EXISTS public.equipment_items_sync_records();

-- 2. Item wins, blanks are filled -------------------------------------------------------------------------
-- Where the item has no type (or insurance class) and a record has one, the item takes the record's
-- (earliest record first). A record's description stays the record's and is not copied.
UPDATE public.equipment_items i
   SET type = s.type
  FROM (SELECT DISTINCT ON (equipment_item_id) equipment_item_id, btrim(type) AS type
          FROM public.assets
         WHERE btrim(coalesce(type, '')) <> ''
         ORDER BY equipment_item_id, created_at, id) s
 WHERE s.equipment_item_id = i.id AND btrim(coalesce(i.type, '')) = '';

UPDATE public.equipment_items i
   SET insurance_class = s.insurance_class
  FROM (SELECT DISTINCT ON (equipment_item_id) equipment_item_id, btrim(insurance_class) AS insurance_class
          FROM public.assets
         WHERE btrim(coalesce(insurance_class, '')) <> ''
         ORDER BY equipment_item_id, created_at, id) s
 WHERE s.equipment_item_id = i.id AND btrim(coalesce(i.insurance_class, '')) = '';

-- Tidy item names: trimmed, line breaks and runs of spaces become one space.
UPDATE public.equipment_items
   SET manufacturer_model = public.equipment_tidy_name(manufacturer_model)
 WHERE manufacturer_model IS DISTINCT FROM public.equipment_tidy_name(manufacturer_model);

-- 3. A record's item must be its own organization's -----------------------------------------------------
CREATE OR REPLACE FUNCTION public.assets_item_same_org()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.equipment_items
                  WHERE id = NEW.equipment_item_id AND organization_id = NEW.organization_id) THEN
    RAISE EXCEPTION 'Equipment must use an item of its own organization' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assets_item_same_org() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER assets_a_item_same_org
  BEFORE INSERT OR UPDATE OF equipment_item_id, organization_id ON public.assets
  FOR EACH ROW EXECUTE FUNCTION public.assets_item_same_org();

-- 4. Functions that read or wrote the record's own copies ---------------------------------------------------
-- The category-change trigger now fires on a change of item.
DROP TRIGGER IF EXISTS assets_recovery_period_rules ON public.assets;

CREATE OR REPLACE FUNCTION public.maintenance_apply(p_asset_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_asset public.assets;
  v_piece public.assets;
  v_held numeric;
  v_qty numeric;
  v_line_id uuid;
BEGIN
  SELECT * INTO v_asset FROM public.assets WHERE id = p_asset_id FOR UPDATE;
  IF NOT FOUND OR NOT v_asset.maintenance_pending THEN
    RETURN p_asset_id;
  END IF;
  PERFORM set_config('gigwrangler.asset_status_writer', 'on', true);

  -- No longer in service (disposed or retired since it was flagged): the flag just goes.
  IF v_asset.status NOT IN ('Active', 'Inactive') OR v_asset.retired_on IS NOT NULL THEN
    UPDATE public.assets
       SET maintenance_notes = NULL, maintenance_location = NULL, maintenance_expected_back = NULL,
           maintenance_since = NULL, maintenance_by = NULL, maintenance_pending = false,
           maintenance_pending_gig_id = NULL, maintenance_pending_quantity = NULL
     WHERE id = v_asset.id;
    RETURN v_asset.id;
  END IF;

  v_held := COALESCE(v_asset.quantity, 1);
  v_qty := LEAST(COALESCE(v_asset.maintenance_pending_quantity, v_held), v_held);

  IF v_qty < v_held THEN
    -- Part of a lot: the pieces become their own record, with the lot's values, on the lot's
    -- purchase line (or the line found through purchases.asset_id), as a write-off does.
    v_line_id := COALESCE(v_asset.purchase_line_id,
      (SELECT l.id FROM public.purchases l
        WHERE l.asset_id = v_asset.id AND l.organization_id = v_asset.organization_id
        ORDER BY (l.tax_treatment = 'depreciate') DESC, l.purchase_date NULLS LAST LIMIT 1));
    INSERT INTO public.assets (
      organization_id, equipment_item_id, purchase_line_id, purchase_id, acquisition_date,
      description, vendor, insurance_policy_added,
      item_cost, item_price, replacement_value, liquidation_amt, recovery_period, quantity, status,
      maintenance_notes, maintenance_location, maintenance_expected_back, maintenance_since, maintenance_by,
      maintenance_from, status_before_maintenance, created_by, updated_by)
    VALUES (
      v_asset.organization_id, v_asset.equipment_item_id, v_line_id, v_asset.purchase_id,
      v_asset.acquisition_date,
      v_asset.description, v_asset.vendor, v_asset.insurance_policy_added,
      v_asset.item_cost, v_asset.item_price, v_asset.replacement_value, v_asset.liquidation_amt,
      CASE WHEN v_line_id IS NOT NULL THEN v_asset.recovery_period END, v_qty::int, 'Maintenance',
      v_asset.maintenance_notes, v_asset.maintenance_location, v_asset.maintenance_expected_back,
      v_asset.maintenance_since, v_asset.maintenance_by, v_asset.id,
      CASE WHEN v_asset.status IN ('Active', 'Inactive') THEN v_asset.status ELSE 'Active' END,
      COALESCE(auth.uid(), v_asset.maintenance_by), COALESCE(auth.uid(), v_asset.maintenance_by))
    RETURNING * INTO v_piece;
    UPDATE public.assets
       SET quantity = v_held - v_qty,
           maintenance_notes = NULL, maintenance_location = NULL, maintenance_expected_back = NULL,
           maintenance_since = NULL, maintenance_by = NULL, maintenance_pending = false,
           maintenance_pending_gig_id = NULL, maintenance_pending_quantity = NULL
     WHERE id = v_asset.id;
    -- Logged against the lot, which stays; the piece may later merge back and go.
    PERFORM public.maintenance_log('asset.sent_to_maintenance', v_asset,
      jsonb_build_object('quantity', v_qty, 'split_off', v_piece.id, 'location', v_piece.maintenance_location),
      v_asset.maintenance_pending_gig_id);
    RETURN v_piece.id;
  END IF;

  UPDATE public.assets
     SET status = 'Maintenance',
         status_before_maintenance = CASE WHEN v_asset.status IN ('Active', 'Inactive') THEN v_asset.status ELSE 'Active' END,
         maintenance_pending = false, maintenance_pending_gig_id = NULL, maintenance_pending_quantity = NULL
   WHERE id = v_asset.id
  RETURNING * INTO v_piece;
  PERFORM public.maintenance_log('asset.sent_to_maintenance', v_piece,
    jsonb_build_object('location', v_piece.maintenance_location), v_asset.maintenance_pending_gig_id);
  RETURN v_asset.id;
END $function$;

CREATE OR REPLACE FUNCTION public.write_off_pieces(p_asset_id uuid, p_quantity numeric, p_gig_id uuid DEFAULT NULL::uuid, p_kit_id uuid DEFAULT NULL::uuid, p_still_out numeric DEFAULT 0, p_note text DEFAULT NULL::text, p_on date DEFAULT NULL::date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_asset public.assets;
  v_held numeric;
  v_missing_id uuid;
  v_split boolean;
  v_on date := COALESCE(p_on, current_date);
  v_line_id uuid;
BEGIN
  SELECT * INTO v_asset FROM public.assets WHERE id = p_asset_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Equipment not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.user_is_admin_or_manager_of_org(v_asset.organization_id, auth.uid()) THEN
    RAISE EXCEPTION 'Permission denied: Only Admins and Managers of this organization can write off equipment'
      USING ERRCODE = '42501';
  END IF;
  IF v_asset.status IN ('Missing', 'Disposed', 'Returned') OR v_asset.retired_on IS NOT NULL THEN
    RAISE EXCEPTION 'This equipment is already retired' USING ERRCODE = '22023';
  END IF;

  v_held := COALESCE(v_asset.quantity, 1);
  IF p_quantity IS NULL OR p_quantity <> trunc(p_quantity) OR p_quantity < 1 OR p_quantity > v_held THEN
    RAISE EXCEPTION 'Write off a whole number of pieces, between 1 and %', v_held USING ERRCODE = '22023';
  END IF;
  IF COALESCE(p_still_out, 0) <> trunc(COALESCE(p_still_out, 0))
     OR COALESCE(p_still_out, 0) < 0 OR COALESCE(p_still_out, 0) > v_held - p_quantity THEN
    RAISE EXCEPTION 'Pieces still out must be a whole number, between 0 and %', v_held - p_quantity USING ERRCODE = '22023';
  END IF;
  IF v_on NOT BETWEEN current_date - 1 AND current_date + 1 THEN
    RAISE EXCEPTION 'A write-off is dated today' USING ERRCODE = '22023';
  END IF;
  IF public.tax_year_is_locked(v_asset.organization_id, v_on) THEN
    RAISE EXCEPTION 'The % tax year is locked (filed), so equipment can''t be written off in it.',
      extract(year FROM v_on) USING ERRCODE = '42501';
  END IF;
  IF p_gig_id IS NOT NULL AND NOT public.org_participates_in_gig(v_asset.organization_id, p_gig_id) THEN
    RAISE EXCEPTION 'The equipment''s organization isn''t on that gig' USING ERRCODE = '42501';
  END IF;
  IF p_kit_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.kits WHERE id = p_kit_id AND organization_id = v_asset.organization_id) THEN
    RAISE EXCEPTION 'The kit must belong to the equipment''s organization' USING ERRCODE = '42501';
  END IF;

  PERFORM set_config('gigwrangler.asset_status_writer', 'on', true);
  v_split := p_quantity < v_held;
  IF v_split THEN
    -- Part of a lot: the missing pieces become their own record, with the lot's values, on the
    -- lot's purchase line. A lot linked only through its line's asset_id gets that line, so it
    -- keeps its recovery period.
    v_line_id := COALESCE(v_asset.purchase_line_id,
      (SELECT l.id FROM public.purchases l
        WHERE l.asset_id = v_asset.id AND l.organization_id = v_asset.organization_id
        ORDER BY (l.tax_treatment = 'depreciate') DESC, l.purchase_date NULLS LAST LIMIT 1));
    INSERT INTO public.assets (
      organization_id, equipment_item_id, purchase_line_id, purchase_id, acquisition_date,
      description, vendor, insurance_policy_added,
      item_cost, item_price, replacement_value, liquidation_amt, recovery_period,
      quantity, status, retired_on, written_off_from, status_before_write_off, created_by, updated_by)
    VALUES (
      v_asset.organization_id, v_asset.equipment_item_id, v_line_id, v_asset.purchase_id,
      v_asset.acquisition_date,
      v_asset.description, v_asset.vendor, v_asset.insurance_policy_added,
      v_asset.item_cost, v_asset.item_price, v_asset.replacement_value, v_asset.liquidation_amt,
      CASE WHEN v_line_id IS NOT NULL THEN v_asset.recovery_period END,
      p_quantity::int, 'Missing', v_on, v_asset.id, v_asset.status, auth.uid(), auth.uid())
    RETURNING id INTO v_missing_id;
    UPDATE public.assets SET quantity = v_held - p_quantity, updated_by = auth.uid() WHERE id = v_asset.id;

    -- The gig's bucket for this lot: the rest came back, or some are still out.
    IF p_gig_id IS NOT NULL THEN
      INSERT INTO public.inventory_tracking
        (organization_id, gig_id, kit_id, asset_id, status, quantity, location, scanned_at, scanned_by, notes)
      VALUES (v_asset.organization_id, p_gig_id, p_kit_id, v_asset.id,
        CASE WHEN COALESCE(p_still_out, 0) > 0 THEN 'Not Returned' ELSE 'In Warehouse' END,
        GREATEST(COALESCE(p_still_out, 0), 1)::int,
        CASE WHEN COALESCE(p_still_out, 0) > 0 THEN NULL ELSE 'Warehouse' END,
        now(), auth.uid(), format('%s written off as missing', p_quantity));
    END IF;
  ELSE
    -- A whole unit or lot.
    UPDATE public.assets
       SET status = 'Missing', retired_on = v_on, status_before_write_off = v_asset.status, updated_by = auth.uid(),
           maintenance_notes = NULL, maintenance_location = NULL, maintenance_expected_back = NULL,
           maintenance_since = NULL, maintenance_by = NULL, maintenance_from = NULL, status_before_maintenance = NULL,
           maintenance_pending = false, maintenance_pending_gig_id = NULL, maintenance_pending_quantity = NULL
     WHERE id = v_asset.id;
    v_missing_id := v_asset.id;
  END IF;

  PERFORM public.log_activity(v_asset.organization_id, 'asset.written_off', 'asset', v_missing_id, p_gig_id,
    jsonb_build_object('quantity', p_quantity, 'split_from', CASE WHEN v_split THEN v_asset.id END,
                       'kit_id', p_kit_id, 'note', p_note));
  RETURN v_missing_id;
END $function$;

CREATE OR REPLACE FUNCTION public.maintenance_log(p_event text, p_asset assets, p_context jsonb, p_gig_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.activity_log (organization_id, actor_id, event_type, entity_type, entity_id, gig_id, context)
  SELECT p_asset.organization_id, auth.uid(), p_event, 'asset', p_asset.id,
         (SELECT id FROM public.gigs WHERE id = p_gig_id),
         jsonb_build_object(
           'context_version', 1,
           'actor_display_name', COALESCE(NULLIF(trim(concat_ws(' ', u.first_name, u.last_name)), ''), u.email, ''),
           'asset_model', COALESCE((SELECT i.manufacturer_model FROM public.equipment_items i WHERE i.id = p_asset.equipment_item_id), ''),
           'tag_number', p_asset.tag_number,
           'quantity', COALESCE(p_asset.quantity, 1)) || p_context
  FROM (SELECT 1) one LEFT JOIN public.users u ON u.id = auth.uid();
END $function$;

CREATE OR REPLACE FUNCTION public.update_purchase_v1(p_purchase_id uuid, p_plan jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  -- Fields each step may write; anything else in the plan is ignored.
  c_header text[] := ARRAY['vendor', 'purchase_date', 'description', 'total_inv_amount', 'payment_method', 'category'];
  c_line text[] := ARRAY['description', 'quantity', 'item_price', 'item_cost', 'line_amount', 'line_cost', 'category',
                         'tax_treatment', 'purchase_date', 'vendor'];
  c_asset text[] := ARRAY['description', 'quantity', 'item_price', 'item_cost', 'vendor',
                          'acquisition_date', 'serial_number', 'tag_number', 'replacement_value', 'insurance_policy_added',
                          'recovery_period'];
  v_header public.purchases;
  v_op jsonb;
  v_ids uuid[];
  v_id uuid;
  v_cols text;
  v_before jsonb;
  v_after jsonb;
  v_n int;
  v_periods jsonb := '[]';
  v_assets jsonb := '[]';
  v_financials jsonb := '[]';
  v_status jsonb := '[]';
BEGIN
  SELECT * INTO v_header FROM public.purchases WHERE id = p_purchase_id AND row_type = 'header' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Purchase not found, or you do not have permission to change it.';
  END IF;

  -- 1. Equipment decisions for lines whose quantity changed (first, as before).
  FOR v_op IN SELECT * FROM jsonb_array_elements(coalesce(p_plan->'equipment', '[]')) LOOP
    v_id := (v_op->>'asset_id')::uuid;
    IF v_op->>'op' = 'lot_quantity' THEN
      SELECT to_jsonb(a) INTO v_before FROM public.assets a WHERE a.id = v_id;
      UPDATE public.assets a SET quantity = (v_op->>'quantity')::numeric, updated_by = auth.uid(), updated_at = now()
       WHERE a.id = v_id RETURNING to_jsonb(a) INTO v_after;
      IF v_after IS NULL THEN RAISE EXCEPTION 'Equipment not found, or you do not have permission to change it.'; END IF;
      v_assets := v_assets || jsonb_build_object('before', v_before, 'after', v_after);
    ELSIF v_op->>'op' = 'repoint' THEN
      UPDATE public.purchases SET asset_id = v_id, updated_by = auth.uid(), updated_at = now()
       WHERE id = (v_op->>'line_id')::uuid AND parent_id = p_purchase_id;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      IF v_n = 0 THEN RAISE EXCEPTION 'That line is not on this purchase.'; END IF;
    ELSIF v_op->>'op' = 'remove_unit' AND v_op->>'how' = 'inactive' THEN
      SELECT to_jsonb(a) INTO v_before FROM public.assets a WHERE a.id = v_id;
      PERFORM public.update_asset_status(v_id, 'Inactive');
      UPDATE public.assets SET purchase_line_id = NULL, updated_by = auth.uid(), updated_at = now() WHERE id = v_id;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      IF v_n = 0 THEN RAISE EXCEPTION 'Equipment not found, or you do not have permission to change it.'; END IF;
      IF v_before->>'status' IS DISTINCT FROM 'Inactive' THEN
        v_status := v_status || jsonb_build_object('asset_id', v_id, 'from', v_before->>'status', 'to', 'Inactive',
          'asset_model', (SELECT i.manufacturer_model FROM public.equipment_items i WHERE i.id = (v_before->>'equipment_item_id')::uuid),
          'category', (SELECT i.category FROM public.equipment_items i WHERE i.id = (v_before->>'equipment_item_id')::uuid), 'organization_id', v_before->>'organization_id');
      END IF;
    ELSIF v_op->>'op' = 'remove_unit' THEN
      DELETE FROM public.assets WHERE id = v_id;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      IF v_n = 0 THEN RAISE EXCEPTION 'Equipment not found, or you do not have permission to delete it.'; END IF;
    ELSE
      RAISE EXCEPTION 'Unknown equipment step: %', v_op->>'op';
    END IF;
  END LOOP;

  -- 2. The header.
  SELECT string_agg(format('%I', k), ', ') INTO v_cols
    FROM jsonb_object_keys(coalesce(p_plan->'header', '{}')) k WHERE k = ANY (c_header);
  IF v_cols IS NOT NULL THEN
    EXECUTE format('UPDATE public.purchases t SET (%s, updated_by, updated_at) = (SELECT %s, auth.uid(), now() FROM jsonb_populate_record(NULL::public.purchases, $1) r) WHERE t.id = $2',
                   v_cols, (SELECT string_agg(format('r.%I', k), ', ') FROM jsonb_object_keys(p_plan->'header') k WHERE k = ANY (c_header)))
      USING p_plan->'header', p_purchase_id;
  END IF;

  -- 3. Units for saved lines that start being tracked (before their treatment changes).
  FOR v_op IN SELECT * FROM jsonb_array_elements(coalesce(p_plan->'track_lines', '[]')) LOOP
    PERFORM 1 FROM public.purchases WHERE id = (v_op->>'line_id')::uuid AND parent_id = p_purchase_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'That line is not on this purchase.'; END IF;
    v_ids := public.add_purchase_line_units((v_op->>'line_id')::uuid, ARRAY(SELECT jsonb_array_elements(coalesce(v_op->'units', '[]'))));
    IF v_op->>'period' IS NOT NULL THEN
      v_periods := v_periods || (SELECT coalesce(jsonb_agg(jsonb_build_object('id', u, 'period', v_op->'period')), '[]') FROM unnest(v_ids) u);
    END IF;
  END LOOP;

  -- 4. Saved lines.
  FOR v_op IN SELECT * FROM jsonb_array_elements(coalesce(p_plan->'updated_items', '[]')) LOOP
    PERFORM 1 FROM public.purchases WHERE id = (v_op->>'id')::uuid AND parent_id = p_purchase_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'That line is not on this purchase.'; END IF;
    SELECT string_agg(format('%I', k), ', ') INTO v_cols
      FROM jsonb_object_keys(coalesce(v_op->'data', '{}')) k WHERE k = ANY (c_line);
    IF v_cols IS NOT NULL THEN
      EXECUTE format('UPDATE public.purchases t SET (%s, updated_by, updated_at) = (SELECT %s, auth.uid(), now() FROM jsonb_populate_record(NULL::public.purchases, $1) r) WHERE t.id = $2',
                     v_cols, (SELECT string_agg(format('r.%I', k), ', ') FROM jsonb_object_keys(v_op->'data') k WHERE k = ANY (c_line)))
        USING v_op->'data', (v_op->>'id')::uuid;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      IF v_n = 0 THEN RAISE EXCEPTION 'A line could not be saved.'; END IF;
    END IF;
  END LOOP;

  -- 5. New lines. A tracked one is added as an expense, gets its units, then takes its treatment
  --    (a depreciated line needs its equipment first).
  FOR v_op IN SELECT * FROM jsonb_array_elements(coalesce(p_plan->'new_items', '[]')) LOOP
    SELECT string_agg(format('%I', k), ', ') INTO v_cols
      FROM jsonb_object_keys(coalesce(v_op->'data', '{}')) k WHERE k = ANY (c_line) AND k <> 'tax_treatment';
    EXECUTE format('INSERT INTO public.purchases (organization_id, parent_id, row_type, tax_treatment, created_by, updated_by%s) SELECT $1, $2, ''line'', $3, auth.uid(), auth.uid()%s FROM jsonb_populate_record(NULL::public.purchases, $4) r RETURNING id',
                   CASE WHEN v_cols IS NULL THEN '' ELSE ', ' || v_cols END,
                   coalesce((SELECT ', ' || string_agg(format('r.%I', k), ', ') FROM jsonb_object_keys(v_op->'data') k WHERE k = ANY (c_line) AND k <> 'tax_treatment'), ''))
      INTO v_id
      USING v_header.organization_id, p_purchase_id,
            CASE WHEN (v_op->>'track')::boolean THEN 'expense' ELSE nullif(v_op->'data'->>'tax_treatment', '') END,
            v_op->'data';
    IF (v_op->>'track')::boolean THEN
      v_ids := public.add_purchase_line_units(v_id, ARRAY(SELECT jsonb_array_elements(coalesce(v_op->'units', '[]'))));
      IF v_op->>'period' IS NOT NULL THEN
        v_periods := v_periods || (SELECT coalesce(jsonb_agg(jsonb_build_object('id', u, 'period', v_op->'period')), '[]') FROM unnest(v_ids) u);
      END IF;
      IF v_op->'data'->>'tax_treatment' = 'depreciate' THEN
        UPDATE public.purchases SET tax_treatment = 'depreciate', updated_by = auth.uid(), updated_at = now() WHERE id = v_id;
      END IF;
    END IF;
  END LOOP;

  -- 6. More units on saved lines.
  FOR v_op IN SELECT * FROM jsonb_array_elements(coalesce(p_plan->'add_units', '[]')) LOOP
    PERFORM 1 FROM public.purchases WHERE id = (v_op->>'line_id')::uuid AND parent_id = p_purchase_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'That line is not on this purchase.'; END IF;
    PERFORM public.add_purchase_line_units((v_op->>'line_id')::uuid, ARRAY(SELECT jsonb_array_elements(coalesce(v_op->'units', '[]'))));
  END LOOP;

  -- 7. Removed lines (their gig expenses go with them, B2).
  FOR v_id IN SELECT (jsonb_array_elements_text(coalesce(p_plan->'removed_item_ids', '[]')))::uuid LOOP
    DELETE FROM public.purchases WHERE id = v_id AND parent_id = p_purchase_id;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n = 0 THEN RAISE EXCEPTION 'A removed line could not be deleted.'; END IF;
  END LOOP;

  -- 8. Recovery periods of the new units, once their lines are depreciated.
  FOR v_op IN SELECT * FROM jsonb_array_elements(v_periods) LOOP
    UPDATE public.assets SET recovery_period = (v_op->>'period')::smallint, updated_by = auth.uid(), updated_at = now()
     WHERE id = (v_op->>'id')::uuid;
  END LOOP;

  -- 9. Equipment fields that follow the lines and the pop-up.
  FOR v_op IN SELECT * FROM jsonb_array_elements(coalesce(p_plan->'asset_changes', '[]')) LOOP
    v_id := (v_op->>'asset_id')::uuid;
    SELECT string_agg(format('%I', k), ', ') INTO v_cols
      FROM jsonb_object_keys(coalesce(v_op->'data', '{}')) k WHERE k = ANY (c_asset);
    CONTINUE WHEN v_cols IS NULL;
    SELECT to_jsonb(a) INTO v_before FROM public.assets a WHERE a.id = v_id;
    EXECUTE format('UPDATE public.assets t SET (%s, updated_by, updated_at) = (SELECT %s, auth.uid(), now() FROM jsonb_populate_record(NULL::public.assets, $1) r) WHERE t.id = $2 RETURNING to_jsonb(t)',
                   v_cols, (SELECT string_agg(format('r.%I', k), ', ') FROM jsonb_object_keys(v_op->'data') k WHERE k = ANY (c_asset)))
      INTO v_after USING v_op->'data', v_id;
    IF v_after IS NULL THEN RAISE EXCEPTION 'Equipment not found, or you do not have permission to change it.'; END IF;
    v_assets := v_assets || jsonb_build_object('before', v_before, 'after', v_after);
  END LOOP;

  -- 10. The gig money the lines feed.
  FOR v_op IN SELECT * FROM jsonb_array_elements(coalesce(p_plan->'gig_changes', '[]')) LOOP
    v_id := (v_op->>'fin_id')::uuid;
    SELECT to_jsonb(f) INTO v_before FROM public.gig_financials f WHERE f.id = v_id;
    UPDATE public.gig_financials f
       SET amount = (v_op->>'amount')::numeric,
           amount_settled = CASE WHEN (v_op->>'settle')::boolean THEN (v_op->>'amount')::numeric ELSE f.amount_settled END,
           updated_by = auth.uid()
     WHERE f.id = v_id
    RETURNING to_jsonb(f) INTO v_after;
    IF v_after IS NULL THEN RAISE EXCEPTION 'A gig expense could not be updated.'; END IF;
    v_financials := v_financials || jsonb_build_object('before', v_before, 'after', v_after);
  END LOOP;

  RETURN jsonb_build_object('assets', v_assets, 'financials', v_financials, 'status_changes', v_status);
END;
$function$;

CREATE OR REPLACE FUNCTION public.purchases_sync_asset_recovery_period()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Equipment this line no longer depreciates loses its period, unless another
  -- depreciated line still covers it.
  IF TG_OP = 'UPDATE'
     AND (OLD.asset_id IS DISTINCT FROM NEW.asset_id OR NEW.tax_treatment IS DISTINCT FROM 'depreciate') THEN
    UPDATE public.assets a SET recovery_period = NULL
     WHERE (a.id = OLD.asset_id OR a.purchase_line_id = OLD.id)
       AND a.recovery_period IS NOT NULL
       AND public.asset_depreciated_line_date(a.id) IS NULL;
  END IF;

  IF NEW.tax_treatment = 'depreciate' THEN
    UPDATE public.assets a
       SET recovery_period = public.equipment_category_recovery_period(a.organization_id, i.category)
      FROM public.equipment_items i
     WHERE i.id = a.equipment_item_id
       AND (a.id = NEW.asset_id OR a.purchase_line_id = NEW.id)
       AND a.recovery_period IS NULL
       AND public.equipment_category_recovery_period(a.organization_id, i.category) IS NOT NULL;
  END IF;
  RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION public.assets_recovery_period_rules()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_line_date date;
  v_line_changed boolean := TG_OP = 'UPDATE' AND NEW.purchase_line_id IS DISTINCT FROM OLD.purchase_line_id;
  v_category text;
  v_category_changed boolean := false;
BEGIN
  -- The record's category is its item's (#529). Moving to an item in another category counts as a change.
  SELECT i.category INTO v_category FROM public.equipment_items i WHERE i.id = NEW.equipment_item_id;
  IF TG_OP = 'UPDATE' AND NEW.equipment_item_id IS DISTINCT FROM OLD.equipment_item_id THEN
    v_category_changed := public.equipment_match_key(v_category) IS DISTINCT FROM public.equipment_match_key(
      (SELECT i.category FROM public.equipment_items i WHERE i.id = OLD.equipment_item_id));
  END IF;

  -- The row's own line (known even on insert); otherwise a line naming it in asset_id.
  v_line_date := CASE
    WHEN NEW.purchase_line_id IS NOT NULL THEN public.purchase_line_depreciated_date(NEW.purchase_line_id)
    WHEN TG_OP = 'INSERT' THEN NULL
    ELSE (SELECT COALESCE(l.purchase_date, h.purchase_date, DATE '1900-01-01')
            FROM public.purchases l LEFT JOIN public.purchases h ON h.id = l.parent_id
           WHERE l.asset_id = NEW.id AND l.tax_treatment = 'depreciate'
           ORDER BY l.purchase_date NULLS LAST LIMIT 1)
  END;

  IF v_line_date IS NULL THEN
    IF NEW.recovery_period IS NOT NULL THEN
      IF v_line_changed THEN
        NEW.recovery_period := NULL;  -- moved off its depreciated line
      ELSE
        RAISE EXCEPTION 'Only depreciated equipment has a recovery period. Set its purchase line to Depreciate first.'
          USING ERRCODE = '23514';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.recovery_period IS NULL
     AND (TG_OP = 'INSERT' OR v_line_changed OR v_category_changed) THEN
    NEW.recovery_period := public.equipment_category_recovery_period(NEW.organization_id, v_category);
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.recovery_period IS NOT NULL
     AND NEW.recovery_period IS DISTINCT FROM OLD.recovery_period
     AND public.tax_year_is_locked(NEW.organization_id, v_line_date) THEN
    RAISE EXCEPTION 'The % tax year is locked (filed), so this equipment''s recovery period can''t change.',
      extract(year FROM v_line_date) USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $function$;

CREATE TRIGGER assets_recovery_period_rules
  BEFORE INSERT OR UPDATE OF recovery_period, equipment_item_id, purchase_line_id ON public.assets
  FOR EACH ROW EXECUTE FUNCTION public.assets_recovery_period_rules();

-- A unit made under an existing item is that item and keeps the notes the app sends for it; with no item
-- named, one is found or made from the fields sent and a description sent is that item's notes.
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
BEGIN
  IF (p_unit->>'organization_id')::uuid IS DISTINCT FROM p_line.organization_id THEN
    RAISE EXCEPTION 'Equipment must belong to the purchase''s organization' USING ERRCODE = '42501';
  END IF;

  IF v_item_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.equipment_items WHERE id = v_item_id AND organization_id = p_line.organization_id) THEN
      RAISE EXCEPTION 'Equipment must use an item of its own organization' USING ERRCODE = '42501';
    END IF;
  ELSE
    v_item_id := public.equipment_item_for(
      p_line.organization_id,
      COALESCE(NULLIF(p_unit->>'manufacturer_model', ''), NULLIF(p_line.description, ''), 'Purchased item'),
      COALESCE(NULLIF(p_unit->>'category', ''), NULLIF(p_line.category, ''), NULLIF(p_header.category, ''), 'Uncategorized'),
      NULLIF(p_unit->>'type', ''), p_unit->>'description', NULLIF(p_unit->>'insurance_class', ''), auth.uid());
  END IF;

  INSERT INTO public.assets (
    organization_id, purchase_id, purchase_line_id, equipment_item_id,
    acquisition_date, vendor, item_price, item_cost, description,
    serial_number, tag_number, quantity, replacement_value,
    status, insurance_policy_added, recovery_period,
    created_by, updated_by
  ) VALUES (
    p_line.organization_id, p_line.parent_id, p_line.id, v_item_id,
    COALESCE((p_unit->>'acquisition_date')::date, p_line.purchase_date, p_header.purchase_date, CURRENT_DATE),
    COALESCE(p_unit->>'vendor', p_line.vendor, p_header.vendor),
    COALESCE((p_unit->>'item_price')::numeric, p_line.item_price),
    COALESCE((p_unit->>'item_cost')::numeric, p_line.item_cost),
    CASE WHEN v_given_id IS NOT NULL THEN NULLIF(p_unit->>'description', '') END,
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

-- Moving a record to another item changes only which item it is.
CREATE OR REPLACE FUNCTION public.equipment_move_blocked_by_filed_year(p_asset_id uuid, p_item_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_asset public.assets%ROWTYPE;
  v_from public.equipment_items%ROWTYPE;
  v_item public.equipment_items%ROWTYPE;
  v_date date;
BEGIN
  SELECT * INTO v_asset FROM public.assets WHERE id = p_asset_id;
  SELECT * INTO v_from FROM public.equipment_items WHERE id = v_asset.equipment_item_id;
  SELECT * INTO v_item FROM public.equipment_items WHERE id = p_item_id;
  IF public.equipment_match_key(v_from.category) = public.equipment_match_key(v_item.category) THEN
    RETURN NULL;
  END IF;
  v_date := public.asset_depreciated_line_date(p_asset_id);
  IF v_date IS NOT NULL AND public.tax_year_is_locked(v_asset.organization_id, v_date) THEN
    RETURN extract(year FROM v_date)::int;
  END IF;
  RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION public.move_equipment_to_item(p_asset_id uuid, p_item_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
         updated_by = auth.uid()
   WHERE id = p_asset_id;
END $function$;

-- An item's category change re-derives the default recovery period for its depreciated records that
-- have none (the Stage A copy did this as a side effect). A period already set is never changed here.
CREATE OR REPLACE FUNCTION public.equipment_items_refresh_recovery_periods()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_period smallint := public.equipment_category_recovery_period(NEW.organization_id, NEW.category);
BEGIN
  IF v_period IS NOT NULL THEN
    UPDATE public.assets a SET recovery_period = v_period
     WHERE a.equipment_item_id = NEW.id AND a.recovery_period IS NULL
       AND public.asset_depreciated_line_date(a.id) IS NOT NULL;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.equipment_items_refresh_recovery_periods() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER equipment_items_refresh_recovery_periods
  AFTER UPDATE OF category ON public.equipment_items
  FOR EACH ROW WHEN (NEW.category IS DISTINCT FROM OLD.category)
  EXECUTE FUNCTION public.equipment_items_refresh_recovery_periods();

-- 5. The columns go -------------------------------------------------------------------------------------------
DROP INDEX IF EXISTS public.idx_assets_category;
ALTER TABLE public.assets
  DROP COLUMN category,
  DROP COLUMN manufacturer_model,
  DROP COLUMN type,
  DROP COLUMN insurance_class;

COMMENT ON COLUMN public.assets.equipment_item_id IS
  'The item this unit or lot is. Category, manufacturer and model, type and insurance class come from the item; description is this unit or lot''s own notes (#529).';
