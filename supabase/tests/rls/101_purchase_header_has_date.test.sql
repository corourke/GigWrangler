-- #491: a purchase header must have a date; its lines may leave it empty (they take their header's).
-- Checks read as: rls_test.expect(label, <rows affected, -1 = refused>, expected).

INSERT INTO rls_test.ids VALUES ('hd', '00000000-0000-0000-0000-0000000010d1');

CREATE FUNCTION rls_test.su(p_sql text) RETURNS int LANGUAGE plpgsql AS $$
DECLARE n int;
BEGIN
  BEGIN
    EXECUTE p_sql;
    GET DIAGNOSTICS n = ROW_COUNT;
    RAISE EXCEPTION USING ERRCODE = 'P0099', MESSAGE = n::text;
  EXCEPTION
    WHEN SQLSTATE 'P0099' THEN RETURN SQLERRM::int;
    WHEN OTHERS THEN RETURN -1;
  END;
END $$;

SELECT rls_test.expect('A header with a date is accepted',
  rls_test.su(format('INSERT INTO purchases (organization_id, row_type, purchase_date, vendor, total_inv_amount) VALUES (%L, %L, %L, %L, 10)',
    rls_test.u('org_a'), 'header', '2026-03-01', 'V')), 1);
SELECT rls_test.expect('A header with no date is refused',
  rls_test.su(format('INSERT INTO purchases (organization_id, row_type, purchase_date, vendor, total_inv_amount) VALUES (%L, %L, NULL, %L, 10)',
    rls_test.u('org_a'), 'header', 'V')), -1);

INSERT INTO purchases (id, organization_id, row_type, purchase_date, vendor, total_inv_amount)
  VALUES (rls_test.u('hd'), rls_test.u('org_a'), 'header', '2026-03-01', 'V', 40);
SELECT rls_test.expect('A line with no date of its own is accepted (it takes its header''s)',
  rls_test.su(format('INSERT INTO purchases (organization_id, parent_id, row_type, purchase_date, quantity, item_cost, line_cost, description, tax_treatment) VALUES (%L, %L, %L, NULL, 1, 10, 10, %L, %L)',
    rls_test.u('org_a'), rls_test.u('hd'), 'line', 'a line', 'expense')), 1);
SELECT rls_test.expect('Clearing a header''s date is refused',
  rls_test.su(format('UPDATE purchases SET purchase_date = NULL WHERE id = %L', rls_test.u('hd'))), -1);
SELECT rls_test.expect('Changing a header''s date is fine',
  rls_test.su(format('UPDATE purchases SET purchase_date = %L WHERE id = %L', '2026-03-05', rls_test.u('hd'))), 1);
