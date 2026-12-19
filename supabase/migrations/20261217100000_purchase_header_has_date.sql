-- #491: a purchase header must have a date. Its lines may leave it empty (a line's date falls back
-- to its header's, as the tax-treatment rules already do), so this is a CHECK on headers only.
--
-- Checks first, and stops with a clear message if any header has no date, so nothing is changed
-- until every header has one. No data is modified.
DO $$
DECLARE
  v_undated int;
BEGIN
  SELECT count(*) INTO v_undated FROM public.purchases WHERE row_type = 'header' AND purchase_date IS NULL;
  IF v_undated > 0 THEN
    RAISE EXCEPTION 'Cannot require a date on purchase headers: % purchase(s) have no date. Give each one a date in the app, then run this migration again.', v_undated
      USING ERRCODE = '23514';
  END IF;
END $$;

ALTER TABLE public.purchases
  ADD CONSTRAINT purchases_header_has_date CHECK (row_type <> 'header' OR purchase_date IS NOT NULL);
