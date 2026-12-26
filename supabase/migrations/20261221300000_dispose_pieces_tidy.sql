-- Follow-ups to dispose_pieces (20261221200000, applied on dev, so a new file):
--   - the refusal for a bad count names the lot's size without trailing zeros ("between 1 and 10");
--   - the split-off piece no longer copies category, manufacturer and model, type or insurance class: they are
--     the item's, filled by the stage-A trigger on insert (and the columns go in stage C1), so C1 needs no change here.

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
    RAISE EXCEPTION 'Dispose of a whole number of pieces, between 1 and %', trim_scale(v_held) USING ERRCODE = '22023';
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
    -- Category, model, type and insurance class are the item's: the record takes them from it (stage A's
    -- trigger now, nothing at all once stage C1 drops the columns). The amount is the pieces' own: the
    -- lot's liquidation_amt is not copied.
    INSERT INTO public.assets (
      organization_id, equipment_item_id, purchase_line_id, purchase_id, acquisition_date,
      description, vendor, insurance_policy_added,
      item_cost, item_price, replacement_value, liquidation_amt, recovery_period,
      quantity, status, retired_on, written_off_from, status_before_write_off, created_by, updated_by)
    VALUES (
      v_asset.organization_id, v_asset.equipment_item_id, v_line_id, v_asset.purchase_id,
      v_asset.acquisition_date, v_asset.description,
      v_asset.vendor, v_asset.insurance_policy_added,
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
