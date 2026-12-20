-- Disposing of pieces from a lot (Cameron, 12-20): dispose_pieces splits the pieces off as their own
-- Disposed record (any date from Jan 1 of last year, not in a locked year, one optional total
-- amount), lowers the kit lines that name the lot in the same transaction, and undo_write_off
-- brings it all back. Missing (write_off_pieces) is unchanged. Admins and Managers only.
-- Checks read as: rls_test.expect(label, <rows seen or affected, -1 = rejected>, expected).

CREATE FUNCTION rls_test.id(p text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT quote_literal(rls_test.u(p)) $$;
CREATE FUNCTION rls_test.run(p_user text, p_sql text) RETURNS int LANGUAGE sql AS
  $$ SELECT rls_test.try(rls_test.u(p_user), p_sql) $$;
CREATE FUNCTION rls_test.as_user(p_user text) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', rls_test.u(p_user)::text, true) $$;

INSERT INTO rls_test.ids VALUES
  ('lot_d',   '00000000-0000-0000-0000-00000000d010'),
  ('lot_e',   '00000000-0000-0000-0000-00000000d011'),
  ('unit_d',  '00000000-0000-0000-0000-00000000d001'),
  ('kit_a2',  '00000000-0000-0000-0000-0000000000c2');

INSERT INTO kits (id, organization_id, name, created_by, updated_by) VALUES
  (rls_test.u('kit_a2'), rls_test.u('org_a'), 'Second A kit', rls_test.u('a_admin'), rls_test.u('a_admin'));

INSERT INTO assets (id, organization_id, acquisition_date, category, manufacturer_model, quantity, serial_number, tag_number,
                    item_cost, replacement_value, liquidation_amt, status, created_by, updated_by)
SELECT rls_test.u(name), rls_test.u('org_a'), DATE '2025-01-15', 'Audio', model, qty, NULL, tag, 20, 30, amt, 'Active',
       rls_test.u('a_admin'), rls_test.u('a_admin')
FROM (VALUES ('lot_d', 'XLR Cable, 25 ft', 10, NULL, 77), ('lot_e', 'Speaker Stand', 6, NULL, NULL),
             ('unit_d', 'DI Box', 1, 'DI-0900', NULL)) v(name, model, qty, tag, amt);

-- kit_a asks for 8 of the cables, the second kit for 3; a stand line in kit_a asks for 2.
INSERT INTO kit_components (kit_id, asset_id, quantity) VALUES
  (rls_test.u('kit_a'),  rls_test.u('lot_d'), 8),
  (rls_test.u('kit_a2'), rls_test.u('lot_d'), 3),
  (rls_test.u('kit_a'),  rls_test.u('lot_e'), 2);

CREATE FUNCTION rls_test.dispose(p_asset text, p_qty numeric, p_on date DEFAULT current_date, p_amount numeric DEFAULT NULL)
RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT public.dispose_pieces(%L, %s, %L, %s, %L)', rls_test.u(p_asset), p_qty, p_on,
                COALESCE(p_amount::text, 'NULL'), 'sold off') $$;
CREATE FUNCTION rls_test.line(p_kit text, p_asset text) RETURNS int LANGUAGE sql AS $$
  SELECT COALESCE((SELECT quantity FROM kit_components WHERE kit_id = rls_test.u(p_kit) AND asset_id = rls_test.u(p_asset)), -1) $$;

-- 1. Who can dispose ---------------------------------------------------------------------------
SELECT rls_test.expect('A staff can''t dispose of pieces',  rls_test.run('a_staff',  rls_test.dispose('lot_d', 1)), -1);
SELECT rls_test.expect('A viewer can''t',                   rls_test.run('a_viewer', rls_test.dispose('lot_d', 1)), -1);
SELECT rls_test.expect('B admin can''t dispose of A''s equipment', rls_test.run('b_admin', rls_test.dispose('lot_d', 1)), -1);
SELECT rls_test.expect('Nothing changed for the refused callers',
  (SELECT count(*)::int FROM assets WHERE status = 'Disposed'), 0);
SELECT rls_test.expect('Staff can''t ask what would change', rls_test.run('a_staff',
  format('SELECT * FROM public.preview_dispose_kit_changes(%s, 1)', rls_test.id('lot_d'))), -1);

CREATE FUNCTION rls_test.err(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN EXECUTE p_sql; RETURN NULL; EXCEPTION WHEN others THEN RETURN SQLERRM; END $$;

-- 2. Counts, dates, amount -----------------------------------------------------------------------
SELECT rls_test.expect('Zero pieces is refused',            rls_test.run('a_manager', rls_test.dispose('lot_d', 0)), -1);
SELECT rls_test.expect('More than the lot holds is refused', rls_test.run('a_manager', rls_test.dispose('lot_d', 11)), -1);
SELECT rls_test.expect('Whole pieces only',                 rls_test.run('a_manager', rls_test.dispose('lot_d', 1.5)), -1);
SELECT rls_test.expect('A date in the future is refused',   rls_test.run('a_manager', rls_test.dispose('lot_d', 1, current_date + 1)), -1);
SELECT rls_test.expect('A date before Jan 1 of last year is refused',
  rls_test.run('a_manager', rls_test.dispose('lot_d', 1, make_date(extract(year FROM current_date)::int - 1, 1, 1) - 1)), -1);
SELECT rls_test.expect('A negative amount is refused',      rls_test.run('a_manager', rls_test.dispose('lot_d', 1, current_date, -5)), -1);
SELECT rls_test.as_user('a_manager');
SELECT rls_test.expect('The count refusal names the lot''s size without trailing zeros',
  (SELECT count(*)::int FROM (SELECT rls_test.err(rls_test.dispose('lot_d', 11)) e) x WHERE e LIKE '%between 1 and 10'), 1);
SELECT rls_test.expect('Nothing was disposed by the refused calls',
  (SELECT count(*)::int FROM assets WHERE status = 'Disposed'), 0);

-- 3. Part of a lot: split off, kit lines lowered ----------------------------------------------------
SELECT rls_test.as_user('a_manager');
SELECT rls_test.expect('Preview: only the kit asking for more than will remain changes',
  (SELECT count(*)::int FROM public.preview_dispose_kit_changes(rls_test.u('lot_d'), 4)
    WHERE kit_id = rls_test.u('kit_a') AND old_quantity = 8 AND new_quantity = 6), 1);
SELECT rls_test.expect('Preview lists nothing else',
  (SELECT count(*)::int FROM public.preview_dispose_kit_changes(rls_test.u('lot_d'), 4)), 1);

SELECT public.dispose_pieces(rls_test.u('lot_d'), 4, make_date(extract(year FROM current_date)::int - 1, 6, 1), 120, 'sold at a swap meet');
SELECT rls_test.expect('The lot keeps 6 and stays Active',
  (SELECT count(*)::int FROM assets WHERE id = rls_test.u('lot_d') AND quantity = 6 AND status = 'Active' AND retired_on IS NULL), 1);
SELECT rls_test.expect('The 4 pieces are their own Disposed record with the date and the one amount, not the lot''s',
  (SELECT count(*)::int FROM assets m JOIN assets o ON o.id = rls_test.u('lot_d')
    WHERE m.id <> o.id AND m.written_off_from = o.id AND m.equipment_item_id = o.equipment_item_id AND m.quantity = 4
      AND m.status = 'Disposed' AND m.retired_on = make_date(extract(year FROM current_date)::int - 1, 6, 1)
      AND m.liquidation_amt = 120 AND o.liquidation_amt = 77 AND m.item_cost = o.item_cost
      AND m.category = o.category AND m.manufacturer_model = o.manufacturer_model), 1);
SELECT rls_test.expect('The kit line above what remains is lowered to 6', rls_test.line('kit_a', 'lot_d'), 6);
SELECT rls_test.expect('A kit line already at or below what remains is untouched', rls_test.line('kit_a2', 'lot_d'), 3);
SELECT rls_test.expect('Another lot''s kit line is untouched', rls_test.line('kit_a', 'lot_e'), 2);
SELECT rls_test.expect('The activity log has the disposal, with quantity and source, and no amounts',
  (SELECT count(*)::int FROM activity_log WHERE event_type = 'asset.disposed' AND (context->>'quantity')::numeric = 4
     AND context->>'split_from' = rls_test.u('lot_d')::text AND context->>'note' = 'sold at a swap meet'
     AND NOT (context ? 'amount') AND NOT (context ? 'liquidation_amt')), 1);
SELECT rls_test.expect('Records of the lowered line are not readable by clients',
  rls_test.run('a_admin', 'SELECT * FROM asset_disposal_kit_reductions'), -1);

-- 4. Undo: the pieces merge back and the line is restored ---------------------------------------------
SELECT rls_test.expect('Staff can''t undo a disposal', rls_test.run('a_staff',
  format('SELECT public.undo_write_off(%L)', (SELECT id FROM assets WHERE written_off_from = rls_test.u('lot_d')))), -1);
SELECT public.undo_write_off((SELECT id FROM assets WHERE written_off_from = rls_test.u('lot_d')));
SELECT rls_test.expect('The lot is back to 10, with no leftover piece',
  (SELECT count(*)::int FROM assets WHERE id = rls_test.u('lot_d') AND quantity = 10 AND status = 'Active'), 1);
SELECT rls_test.expect('No Disposed record is left', (SELECT count(*)::int FROM assets WHERE status = 'Disposed'), 0);
SELECT rls_test.expect('Undo restores the lowered line', rls_test.line('kit_a', 'lot_d'), 8);
SELECT rls_test.expect('The restore record is cleared',
  (SELECT count(*)::int FROM asset_disposal_kit_reductions), 0);

-- 5. All of the lot: its lines go, and Undo recreates them -----------------------------------------------
SELECT public.dispose_pieces(rls_test.u('lot_d'), 10, current_date, NULL, NULL);
SELECT rls_test.expect('A whole lot becomes Disposed, dated today',
  (SELECT count(*)::int FROM assets WHERE id = rls_test.u('lot_d') AND status = 'Disposed' AND retired_on = current_date), 1);
SELECT rls_test.expect('Its kit lines are removed (a line can''t be 0)',
  (SELECT count(*)::int FROM kit_components WHERE asset_id = rls_test.u('lot_d')), 0);
SELECT public.undo_write_off(rls_test.u('lot_d'));
SELECT rls_test.expect('Undo brings the lot back as Active', (SELECT count(*)::int FROM assets WHERE id = rls_test.u('lot_d') AND status = 'Active' AND retired_on IS NULL), 1);
SELECT rls_test.expect('Undo recreates the removed lines',
  (SELECT count(*)::int FROM kit_components WHERE asset_id = rls_test.u('lot_d')), 2);
SELECT rls_test.expect('with their old quantities', rls_test.line('kit_a', 'lot_d') * 100 + rls_test.line('kit_a2', 'lot_d'), 803);

-- 6. Undo when a kit or line has gone since -----------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', '', true);
UPDATE kit_components SET quantity = 9 WHERE kit_id = rls_test.u('kit_a2') AND asset_id = rls_test.u('lot_d');
SELECT rls_test.as_user('a_manager');
SELECT public.dispose_pieces(rls_test.u('lot_d'), 5, current_date, NULL, NULL);
SELECT rls_test.expect('Both kits lowered to 5', rls_test.line('kit_a', 'lot_d') * 100 + rls_test.line('kit_a2', 'lot_d'), 505);
SELECT set_config('request.jwt.claim.sub', '', true);
DELETE FROM kits WHERE id = rls_test.u('kit_a2');
SELECT rls_test.as_user('a_manager');
SELECT public.undo_write_off((SELECT id FROM assets WHERE written_off_from = rls_test.u('lot_d')));
SELECT rls_test.expect('Undo succeeds with a kit deleted, and restores the other line', rls_test.line('kit_a', 'lot_d'), 8);
SELECT rls_test.expect('The lot is whole again', (SELECT quantity::int FROM assets WHERE id = rls_test.u('lot_d')), 10);

SELECT public.dispose_pieces(rls_test.u('lot_d'), 5, current_date, NULL, NULL);
SELECT set_config('request.jwt.claim.sub', '', true);
DELETE FROM kit_components WHERE asset_id = rls_test.u('lot_d');
SELECT rls_test.as_user('a_manager');
SELECT public.undo_write_off((SELECT id FROM assets WHERE written_off_from = rls_test.u('lot_d')));
SELECT rls_test.expect('Undo succeeds with the line deleted, and doesn''t bring it back', rls_test.line('kit_a', 'lot_d'), -1);

-- 7. A unit, and records disposed some other way ---------------------------------------------------------------------
SELECT public.dispose_pieces(rls_test.u('unit_d'), 1, current_date, 15, NULL);
SELECT rls_test.expect('A unit becomes Disposed with the amount',
  (SELECT count(*)::int FROM assets WHERE id = rls_test.u('unit_d') AND status = 'Disposed' AND liquidation_amt = 15), 1);
SELECT rls_test.expect('It can''t be disposed of twice', rls_test.run('a_manager', rls_test.dispose('unit_d', 1)), -1);
SELECT rls_test.expect('Equipment in service can''t be undone', rls_test.run('a_manager', format(
  'SELECT public.undo_write_off(%s)', rls_test.id('lot_e'))), -1);

-- 8. Missing is unchanged: its kit lines are not touched --------------------------------------------------------------
SELECT public.write_off_pieces(rls_test.u('lot_e'), 5, NULL, NULL, 0, 'lost');
SELECT rls_test.expect('A write-off as missing leaves the kit line alone', rls_test.line('kit_a', 'lot_e'), 2);
SELECT rls_test.expect('and records nothing to restore', (SELECT count(*)::int FROM asset_disposal_kit_reductions), 0);

-- 9. A locked year -----------------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', '', true);
INSERT INTO tax_years (organization_id, year, locked) VALUES (rls_test.u('org_a'), extract(year FROM current_date)::int - 1, true);
SELECT rls_test.as_user('a_manager');
SELECT rls_test.expect('A date in a locked year is refused',
  rls_test.run('a_manager', rls_test.dispose('lot_d', 1, make_date(extract(year FROM current_date)::int - 1, 6, 1))), -1);
SELECT rls_test.expect('A date in an open year still works', rls_test.run('a_manager', rls_test.dispose('lot_d', 1)), 1);

-- 10. Plumbing -------------------------------------------------------------------------------------------------------------
SELECT rls_test.expect('Only signed-in users can call dispose_pieces',
  (SELECT count(*)::int FROM information_schema.routine_privileges
    WHERE routine_name IN ('dispose_pieces', 'preview_dispose_kit_changes') AND grantee IN ('PUBLIC', 'anon') AND privilege_type = 'EXECUTE'), 0);
SELECT rls_test.expect('The restore table has row-level security on',
  (SELECT count(*)::int FROM pg_class WHERE relname = 'asset_disposal_kit_reductions' AND relrowsecurity), 1);
