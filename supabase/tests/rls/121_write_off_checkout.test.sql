-- X3: Missing pieces written off from a checkout mode (Pack-Out and the others), where the gig's count of that lot (the Take) must
-- stay as it is. write_off_pieces(..., p_track => false) writes no tracking row; the default still closes the gig's bucket (Unload).
-- Admins and Managers only. The write-off is still in the activity log against the gig.
-- Checks read as: rls_test.expect(label, <rows seen or affected, -1 = rejected>, expected).

CREATE FUNCTION rls_test.id(p text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT quote_literal(rls_test.u(p)) $$;
CREATE FUNCTION rls_test.run(p_user text, p_sql text) RETURNS int LANGUAGE sql AS
  $$ SELECT rls_test.try(rls_test.u(p_user), p_sql) $$;
CREATE FUNCTION rls_test.as_user(p_user text) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', rls_test.u(p_user)::text, true) $$;

INSERT INTO rls_test.ids VALUES
  ('co_lot',  '00000000-0000-0000-0000-00000000c101'),
  ('co_lot2', '00000000-0000-0000-0000-00000000c102'),
  ('co_unit', '00000000-0000-0000-0000-00000000c103'),
  ('co_lot3', '00000000-0000-0000-0000-00000000c104');

INSERT INTO assets (id, organization_id, acquisition_date, equipment_item_id, quantity, serial_number, tag_number,
                    item_cost, replacement_value, status, created_by, updated_by)
SELECT rls_test.u(name), rls_test.u('org_a'), DATE '2026-01-15', public.equipment_item_for(rls_test.u('org_a'), model, 'Audio'), qty, NULL, tag, 900, 1049, 'Active',
       rls_test.u('a_admin'), rls_test.u('a_admin')
FROM (VALUES ('co_lot', 'Mic Clip', 10, NULL), ('co_lot2', 'Mic Stand', 8, NULL), ('co_lot3', 'DI Box', 6, NULL),
             ('co_unit', 'Wedge Monitor', 1, 'CO-0001')) v(name, model, qty, tag);

-- Pack-Out took 3 of the Mic Clip lot, 2 of the Mic Stand lot.
INSERT INTO inventory_tracking (organization_id, gig_id, kit_id, asset_id, status, quantity, scanned_at) VALUES
  (rls_test.u('org_a'), rls_test.u('gig'), rls_test.u('kit_a'), rls_test.u('co_lot'),  'Checked Out', 3, now() - interval '1 hour'),
  (rls_test.u('org_a'), rls_test.u('gig'), rls_test.u('kit_a'), rls_test.u('co_lot2'), 'Checked Out', 2, now() - interval '1 hour');

CREATE FUNCTION rls_test.checkout_write_off(p_asset text, p_qty numeric) RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT public.write_off_pieces(p_asset_id => %L, p_quantity => %s, p_gig_id => %L, p_kit_id => %L, p_still_out => 0, p_note => %L, p_track => false)',
    rls_test.u(p_asset), p_qty, rls_test.u('gig'), rls_test.u('kit_a'), 'not found at pack-out') $$;
CREATE FUNCTION rls_test.rows_for(p_asset text) RETURNS int LANGUAGE sql AS $$
  SELECT count(*)::int FROM inventory_tracking WHERE asset_id = rls_test.u(p_asset) AND gig_id = rls_test.u('gig') $$;

-- 1. Who can -------------------------------------------------------------------------------------
SELECT rls_test.expect('A staff can''t write off without a tracking row either', rls_test.run('a_staff', rls_test.checkout_write_off('co_lot', 1)), -1);
SELECT rls_test.expect('A viewer can''t', rls_test.run('a_viewer', rls_test.checkout_write_off('co_lot', 1)), -1);
SELECT rls_test.expect('B admin can''t write off A''s equipment', rls_test.run('b_admin', rls_test.checkout_write_off('co_lot', 1)), -1);
SELECT rls_test.expect('Nothing changed for the refused callers', (SELECT count(*)::int FROM assets WHERE status = 'Missing'), 0);

-- 2. Part of a lot from a checkout mode: split off, the Take untouched -----------------------------
SELECT rls_test.as_user('a_manager');
SELECT public.write_off_pieces(p_asset_id => rls_test.u('co_lot'), p_quantity => 2, p_gig_id => rls_test.u('gig'), p_kit_id => rls_test.u('kit_a'),
                               p_still_out => 0, p_note => 'two missing at pack-out', p_track => false);
SELECT rls_test.expect('The lot keeps 8', (SELECT count(*)::int FROM assets WHERE id = rls_test.u('co_lot') AND quantity = 8 AND status = 'Active'), 1);
SELECT rls_test.expect('Two pieces are split off as a Missing record',
  (SELECT count(*)::int FROM assets m JOIN assets o ON o.id = rls_test.u('co_lot')
    WHERE m.id <> o.id AND m.equipment_item_id = o.equipment_item_id AND m.quantity = 2 AND m.status = 'Missing' AND m.retired_on = current_date), 1);
SELECT rls_test.expect('No tracking row was written: the gig still holds its one Take row for the lot', rls_test.rows_for('co_lot'), 1);
SELECT rls_test.expect('... and it still says 3 Checked Out',
  (SELECT count(*)::int FROM inventory_tracking WHERE asset_id = rls_test.u('co_lot') AND status = 'Checked Out' AND quantity = 3), 1);
SELECT rls_test.expect('The write-off is in the activity log against the gig',
  (SELECT count(*)::int FROM activity_log WHERE event_type = 'asset.written_off' AND gig_id = rls_test.u('gig')
     AND (context->>'quantity')::numeric = 2 AND (context->>'split_from') = rls_test.u('co_lot')::text), 1);

-- 3. Without the flag (Unload) the bucket is still closed, as before ---------------------------------
SELECT public.write_off_pieces(rls_test.u('co_lot2'), 1, rls_test.u('gig'), rls_test.u('kit_a'), 0, 'one stand missing at unload');
SELECT rls_test.expect('Default: a return row is written', rls_test.rows_for('co_lot2'), 2);
SELECT rls_test.expect('... saying In Warehouse',
  (SELECT count(*)::int FROM (SELECT status FROM inventory_tracking WHERE asset_id = rls_test.u('co_lot2') ORDER BY scanned_at DESC, created_at DESC, id DESC LIMIT 1) n WHERE status = 'In Warehouse'), 1);

-- 4. A whole unit: Missing, no tracking row either way -----------------------------------------------
SELECT public.write_off_pieces(p_asset_id => rls_test.u('co_unit'), p_quantity => 1, p_gig_id => rls_test.u('gig'), p_kit_id => NULL, p_still_out => 0, p_track => false);
SELECT rls_test.expect('The unit is Missing, retired today', (SELECT count(*)::int FROM assets WHERE id = rls_test.u('co_unit') AND status = 'Missing' AND retired_on = current_date), 1);
SELECT rls_test.expect('No tracking row for the unit', rls_test.rows_for('co_unit'), 0);

-- 5. The old call shape still works (the flag has a default) ---------------------------------------------
SELECT rls_test.expect('A call without the flag is the same as before',
  rls_test.run('a_manager', format('SELECT public.write_off_pieces(%L, 1, NULL, NULL, 0, %L)', rls_test.u('co_lot3'), 'lost')), 1);
SELECT rls_test.expect('There is one write_off_pieces function, not two',
  (SELECT count(*)::int FROM pg_proc WHERE proname = 'write_off_pieces' AND pronamespace = 'public'::regnamespace), 1);

-- 6. The log says where the write-off came from, and which item (X3b) ---------------------------------------------
SELECT rls_test.expect('A checkout write-off is logged as from the checkout mode, with its item',
  (SELECT count(*)::int FROM activity_log WHERE event_type = 'asset.written_off' AND entity_type = 'asset' AND gig_id = rls_test.u('gig')
     AND context->>'from' = 'checkout' AND (context->>'quantity')::numeric = 2
     AND context->>'item_id' = (SELECT equipment_item_id::text FROM assets WHERE id = rls_test.u('co_lot'))), 1);
SELECT rls_test.expect('An Unload write-off carries no "from" but names its item',
  (SELECT count(*)::int FROM activity_log WHERE event_type = 'asset.written_off' AND gig_id = rls_test.u('gig')
     AND NOT (context ? 'from') AND context->>'item_id' IS NOT NULL), 1);
-- Anyone in the organization on the gig can read those rows (the phone does, as Staff or Viewer); another organization cannot.
SELECT rls_test.expect('Staff of the organization can read the gig''s write-off rows',
  rls_test.visible(rls_test.u('a_staff'), 'public.activity_log', $$event_type = 'asset.written_off' AND context->>'from' = 'checkout'$$), 2); -- the lot's and the unit's
SELECT rls_test.expect('A viewer of the organization can too',
  rls_test.visible(rls_test.u('a_viewer'), 'public.activity_log', $$event_type = 'asset.written_off' AND context->>'from' = 'checkout'$$), 2);
SELECT rls_test.expect('Another organization cannot',
  rls_test.visible(rls_test.u('b_admin'), 'public.activity_log', $$event_type = 'asset.written_off' AND context->>'from' = 'checkout'$$), 0);
