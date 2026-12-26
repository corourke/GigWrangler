-- Dispose of pieces from a lot (Cameron, 12-20).
--   dispose_pieces               splits pieces off a lot (or takes a whole unit or lot) as a Disposed record:
--                                dated today or back to Jan 1 of last year (not in a locked tax year), with
--                                one optional total amount, kept on the split-off record only. Admins and
--                                Managers. It lowers the kit lines that name the lot, in the same transaction.
--   preview_dispose_kit_changes  what dispose_pieces would change in kits, for the dialog to show first.
--   undo_write_off               also brings back a Disposed record made by dispose_pieces, and restores the
--                                kit lines it lowered.
--   asset_disposal_kit_reductions  what was lowered, so Undo can restore it. Reached only through these functions.
-- write_off_pieces (Missing) is unchanged and never touches kit lines.

-- 1. What was lowered ----------------------------------------------------------------------
CREATE TABLE public.asset_disposal_kit_reductions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  piece_id uuid NOT NULL REFERENCES public.assets(id) ON DELETE CASCADE,
  kit_id uuid NOT NULL REFERENCES public.kits(id) ON DELETE CASCADE,
  lot_id uuid NOT NULL REFERENCES public.assets(id) ON DELETE CASCADE,
  reduced_by integer NOT NULL CHECK (reduced_by >= 1),
  line_removed boolean NOT NULL DEFAULT false
);
CREATE INDEX idx_asset_disposal_kit_reductions_piece ON public.asset_disposal_kit_reductions (piece_id);
CREATE INDEX idx_asset_disposal_kit_reductions_org ON public.asset_disposal_kit_reductions (organization_id);
CREATE INDEX idx_asset_disposal_kit_reductions_kit ON public.asset_disposal_kit_reductions (kit_id);
CREATE INDEX idx_asset_disposal_kit_reductions_lot ON public.asset_disposal_kit_reductions (lot_id);

ALTER TABLE public.asset_disposal_kit_reductions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.asset_disposal_kit_reductions FROM PUBLIC, anon, authenticated;
CREATE POLICY "Two-factor sign-in when required" ON public.asset_disposal_kit_reductions AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.mfa_satisfied())) WITH CHECK ((SELECT public.mfa_satisfied()));
CREATE POLICY "Account setup finished first" ON public.asset_disposal_kit_reductions AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.account_setup_complete())) WITH CHECK ((SELECT public.account_setup_complete()));
COMMENT ON TABLE public.asset_disposal_kit_reductions IS
  'Kit lines lowered (or removed) when pieces of a lot were disposed of, so Undo can restore them. Written only by dispose_pieces.';

-- 2. Which kit lines change ------------------------------------------------------------------
-- Lines that name the lot and ask for more than will remain; lowered to what remains, and removed
-- when nothing remains (a line can't be 0). "Any N of an item" lines and child kits aren't tied to
-- the lot and are left alone.
CREATE OR REPLACE FUNCTION public.preview_dispose_kit_changes(p_asset_id uuid, p_quantity numeric)
RETURNS TABLE (kit_id uuid, kit_name text, old_quantity integer, new_quantity integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_asset public.assets;
  v_left numeric;
BEGIN
  SELECT * INTO v_asset FROM public.assets WHERE id = p_asset_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Equipment not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.user_is_admin_or_manager_of_org(v_asset.organization_id, auth.uid()) THEN
    RAISE EXCEPTION 'Permission denied: Only Admins and Managers of this organization can dispose of equipment'
      USING ERRCODE = '42501';
  END IF;
  v_left := GREATEST(COALESCE(v_asset.quantity, 1) - COALESCE(p_quantity, 0), 0);
  RETURN QUERY
    SELECT kc.kit_id, k.name, kc.quantity, CASE WHEN v_left >= 1 THEN v_left::int END
      FROM public.kit_components kc JOIN public.kits k ON k.id = kc.kit_id
     WHERE kc.asset_id = p_asset_id AND kc.quantity > v_left
     ORDER BY k.name, kc.kit_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.preview_dispose_kit_changes(uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.preview_dispose_kit_changes(uuid, numeric) TO authenticated;

-- 3. Dispose ----------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dispose_pieces(
  p_asset_id uuid,
  p_quantity numeric,
  p_on date DEFAULT NULL,
  p_amount numeric DEFAULT NULL,
  p_note text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_asset public.assets;
  v_held numeric;
  v_left numeric;
  v_piece_id uuid;
  v_split boolean;
  v_on date := COALESCE(p_on, current_date);
  v_line_id uuid;
  v_line record;
BEGIN
  SELECT * INTO v_asset FROM public.assets WHERE id = p_asset_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Equipment not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.user_is_admin_or_manager_of_org(v_asset.organization_id, auth.uid()) THEN
    RAISE EXCEPTION 'Permission denied: Only Admins and Managers of this organization can dispose of equipment'
      USING ERRCODE = '42501';
  END IF;
  IF v_asset.status IN ('Missing', 'Disposed', 'Returned') OR v_asset.retired_on IS NOT NULL THEN
    RAISE EXCEPTION 'This equipment is already retired' USING ERRCODE = '22023';
  END IF;

  v_held := COALESCE(v_asset.quantity, 1);
  IF p_quantity IS NULL OR p_quantity <> trunc(p_quantity) OR p_quantity < 1 OR p_quantity > v_held THEN
    RAISE EXCEPTION 'Dispose of a whole number of pieces, between 1 and %', v_held USING ERRCODE = '22023';
  END IF;
  IF p_amount IS NOT NULL AND p_amount < 0 THEN
    RAISE EXCEPTION 'The amount received can''t be negative' USING ERRCODE = '22023';
  END IF;
  IF v_on > current_date OR v_on < make_date(extract(year FROM current_date)::int - 1, 1, 1) THEN
    RAISE EXCEPTION 'The date must be between Jan 1 of last year and today' USING ERRCODE = '22023';
  END IF;
  IF public.tax_year_is_locked(v_asset.organization_id, v_on) THEN
    RAISE EXCEPTION 'The % tax year is locked (filed), so equipment can''t be disposed of in it.',
      extract(year FROM v_on) USING ERRCODE = '42501';
  END IF;

  PERFORM set_config('gigwrangler.asset_status_writer', 'on', true);
  v_split := p_quantity < v_held;
  v_left := v_held - p_quantity;

  IF v_split THEN
    v_line_id := COALESCE(v_asset.purchase_line_id,
      (SELECT l.id FROM public.purchases l
        WHERE l.asset_id = v_asset.id AND l.organization_id = v_asset.organization_id
        ORDER BY (l.tax_treatment = 'depreciate') DESC, l.purchase_date NULLS LAST LIMIT 1));
    -- The amount is the pieces' own: the lot's liquidation_amt is not copied.
    INSERT INTO public.assets (
      organization_id, equipment_item_id, purchase_line_id, purchase_id, acquisition_date, category,
      manufacturer_model, type, description, vendor, insurance_class, insurance_policy_added,
      item_cost, item_price, replacement_value, liquidation_amt, recovery_period,
      quantity, status, retired_on, written_off_from, status_before_write_off, created_by, updated_by)
    VALUES (
      v_asset.organization_id, v_asset.equipment_item_id, v_line_id, v_asset.purchase_id,
      v_asset.acquisition_date, v_asset.category, v_asset.manufacturer_model, v_asset.type, v_asset.description,
      v_asset.vendor, v_asset.insurance_class, v_asset.insurance_policy_added,
      v_asset.item_cost, v_asset.item_price, v_asset.replacement_value, p_amount,
      CASE WHEN v_line_id IS NOT NULL THEN v_asset.recovery_period END,
      p_quantity::int, 'Disposed', v_on, v_asset.id, v_asset.status, auth.uid(), auth.uid())
    RETURNING id INTO v_piece_id;
    UPDATE public.assets SET quantity = v_left::int, updated_by = auth.uid() WHERE id = v_asset.id;
  ELSE
    UPDATE public.assets
       SET status = 'Disposed', retired_on = v_on, status_before_write_off = v_asset.status,
           liquidation_amt = COALESCE(p_amount, liquidation_amt), updated_by = auth.uid(),
           maintenance_notes = NULL, maintenance_location = NULL, maintenance_expected_back = NULL,
           maintenance_since = NULL, maintenance_by = NULL, maintenance_from = NULL, status_before_maintenance = NULL,
           maintenance_pending = false, maintenance_pending_gig_id = NULL, maintenance_pending_quantity = NULL
     WHERE id = v_asset.id;
    v_piece_id := v_asset.id;
  END IF;

  -- Kit lines that name the lot: lowered to what remains, removed when nothing remains.
  FOR v_line IN
    SELECT kc.id, kc.kit_id, kc.quantity FROM public.kit_components kc
     WHERE kc.asset_id = v_asset.id AND kc.quantity > v_left FOR UPDATE
  LOOP
    INSERT INTO public.asset_disposal_kit_reductions (organization_id, piece_id, kit_id, lot_id, reduced_by, line_removed)
    VALUES (v_asset.organization_id, v_piece_id, v_line.kit_id, v_asset.id,
            CASE WHEN v_left >= 1 THEN v_line.quantity - v_left::int ELSE v_line.quantity END, v_left < 1);
    IF v_left >= 1 THEN
      UPDATE public.kit_components SET quantity = v_left::int WHERE id = v_line.id;
    ELSE
      DELETE FROM public.kit_components WHERE id = v_line.id;
    END IF;
  END LOOP;

  PERFORM public.log_activity(v_asset.organization_id, 'asset.disposed', 'asset', v_piece_id, NULL,
    jsonb_build_object('quantity', p_quantity, 'split_from', CASE WHEN v_split THEN v_asset.id END, 'note', p_note));
  RETURN v_piece_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.dispose_pieces(uuid, numeric, date, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dispose_pieces(uuid, numeric, date, numeric, text) TO authenticated;

-- 4. Undo also brings back a Disposed record made by dispose_pieces -------------------------------------
-- As 20261022000000, plus: status Disposed with status_before_write_off set (only the write-off
-- and disposal functions set it), and the kit lines lowered by the disposal are restored. A kit
-- or line that has gone since is skipped; the Undo still succeeds.
CREATE OR REPLACE FUNCTION public.undo_write_off(p_asset_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_asset public.assets;
  v_lot public.assets;
  v_result uuid;
  v_skipped int := 0;
  v_red record;
  v_line public.kit_components;
BEGIN
  SELECT * INTO v_asset FROM public.assets WHERE id = p_asset_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Equipment not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.user_is_admin_or_manager_of_org(v_asset.organization_id, auth.uid()) THEN
    RAISE EXCEPTION 'Permission denied: Only Admins and Managers of this organization can undo a write-off'
      USING ERRCODE = '42501';
  END IF;
  IF NOT (v_asset.status = 'Missing' OR (v_asset.status = 'Disposed' AND v_asset.status_before_write_off IS NOT NULL)) THEN
    RAISE EXCEPTION 'Only missing equipment, or equipment disposed of from here, can be brought back' USING ERRCODE = '22023';
  END IF;
  IF public.tax_year_is_locked(v_asset.organization_id, v_asset.retired_on) THEN
    IF v_asset.status = 'Disposed' THEN
      RAISE EXCEPTION 'The % tax year is locked (filed), so this disposal stays.',
        extract(year FROM v_asset.retired_on) USING ERRCODE = '42501';
    END IF;
    RAISE EXCEPTION 'The % tax year is locked (filed), so this write-off stays. Record the equipment as found instead.',
      extract(year FROM v_asset.retired_on) USING ERRCODE = '42501';
  END IF;

  PERFORM set_config('gigwrangler.asset_status_writer', 'on', true);

  IF v_asset.written_off_from IS NOT NULL
     AND COALESCE(btrim(v_asset.serial_number), '') = '' AND COALESCE(btrim(v_asset.tag_number), '') = '' THEN
    SELECT * INTO v_lot FROM public.assets WHERE id = v_asset.written_off_from FOR UPDATE;
  END IF;

  IF v_lot.id IS NOT NULL AND v_lot.retired_on IS NULL
     AND v_lot.status IN ('Active', 'Inactive') AND NOT v_lot.maintenance_pending
     AND v_lot.organization_id = v_asset.organization_id
     AND v_lot.equipment_item_id IS NOT DISTINCT FROM v_asset.equipment_item_id
     AND (v_lot.purchase_line_id IS NULL OR v_lot.purchase_line_id = v_asset.purchase_line_id) THEN
    UPDATE public.assets SET quantity = COALESCE(quantity, 1) + COALESCE(v_asset.quantity, 1), updated_by = auth.uid()
     WHERE id = v_lot.id;
    v_result := v_lot.id;
  ELSE
    UPDATE public.assets
       SET status = COALESCE(v_asset.status_before_write_off, 'Active'), retired_on = NULL,
           status_before_write_off = NULL, written_off_from = NULL, updated_by = auth.uid()
     WHERE id = v_asset.id;
    v_result := v_asset.id;
  END IF;

  -- Kit lines lowered by a disposal come back, to the lot they named (the lot it merged into, or
  -- the record itself); never above what the lot holds again. Only when the pieces went back to that lot.
  FOR v_red IN SELECT * FROM public.asset_disposal_kit_reductions WHERE piece_id = v_asset.id LOOP
    IF v_red.lot_id <> v_result THEN
      CONTINUE;
    END IF;
    SELECT * INTO v_line FROM public.kit_components WHERE kit_id = v_red.kit_id AND asset_id = v_red.lot_id;
    IF v_red.line_removed THEN
      IF NOT FOUND AND EXISTS (SELECT 1 FROM public.kits WHERE id = v_red.kit_id) THEN
        INSERT INTO public.kit_components (kit_id, asset_id, quantity)
        VALUES (v_red.kit_id, v_red.lot_id, v_red.reduced_by);
      ELSE
        v_skipped := v_skipped + 1;
      END IF;
    ELSIF FOUND THEN
      UPDATE public.kit_components
         SET quantity = LEAST(v_line.quantity + v_red.reduced_by,
                              (SELECT COALESCE(quantity, 1) FROM public.assets WHERE id = v_red.lot_id))
       WHERE id = v_line.id;
    ELSE
      v_skipped := v_skipped + 1;
    END IF;
  END LOOP;

  IF v_result <> v_asset.id THEN
    DELETE FROM public.inventory_tracking WHERE asset_id = v_asset.id;
    DELETE FROM public.assets WHERE id = v_asset.id;
  ELSE
    DELETE FROM public.asset_disposal_kit_reductions WHERE piece_id = v_asset.id;
  END IF;

  PERFORM public.log_activity(v_asset.organization_id, 'asset.write_off_undone', 'asset', v_result, NULL,
    jsonb_build_object('quantity', COALESCE(v_asset.quantity, 1), 'merged_from', CASE WHEN v_result <> v_asset.id THEN v_asset.id END,
                       'kit_lines_skipped', CASE WHEN v_skipped > 0 THEN v_skipped END));
  RETURN v_result;
END $$;
REVOKE EXECUTE ON FUNCTION public.undo_write_off(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.undo_write_off(uuid) TO authenticated;
