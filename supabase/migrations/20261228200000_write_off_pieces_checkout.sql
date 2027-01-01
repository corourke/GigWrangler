-- X3: Missing pieces can be written off from a checkout mode (Pack-Out and the others) without closing the gig's bucket.
-- write_off_pieces always wrote an "In Warehouse" / "Not Returned" tracking row when given a gig. That is right on Unload, but
-- in a checkout mode it would replace the lot's Take row. p_track (default true, so every existing call is unchanged) false
-- writes no tracking row; the write-off still goes in the activity log against the gig. Nothing else changes: who may write off,
-- the checks, the split, the log. The old signature goes in the same migration so a call can't be ambiguous.
DROP FUNCTION public.write_off_pieces(uuid, numeric, uuid, uuid, numeric, text, date);

CREATE FUNCTION public.write_off_pieces(p_asset_id uuid, p_quantity numeric, p_gig_id uuid DEFAULT NULL::uuid, p_kit_id uuid DEFAULT NULL::uuid, p_still_out numeric DEFAULT 0, p_note text DEFAULT NULL::text, p_on date DEFAULT NULL::date, p_track boolean DEFAULT true)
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

    -- The gig's bucket for this lot: the rest came back, or some are still out. Not from a checkout mode (p_track false): there
    -- the gig's count of the lot is what was taken, and it stays as it is.
    IF p_gig_id IS NOT NULL AND COALESCE(p_track, true) THEN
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

REVOKE EXECUTE ON FUNCTION public.write_off_pieces(uuid, numeric, uuid, uuid, numeric, text, date, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.write_off_pieces(uuid, numeric, uuid, uuid, numeric, text, date, boolean) TO authenticated;
