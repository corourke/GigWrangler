-- #516: moving a lot or unit to another equipment item, and deleting an item that has nothing left.
-- Checks read as: rls_test.expect(label, <1 = it went through, -1 = refused, or a row count>, expected).

INSERT INTO rls_test.ids VALUES
  ('mh', '00000000-0000-0000-0000-0000000010c1'),
  ('ml', '00000000-0000-0000-0000-0000000010c2'),
  ('dh', '00000000-0000-0000-0000-0000000010c3'),
  ('dl', '00000000-0000-0000-0000-0000000010c4');

CREATE FUNCTION rls_test.add_asset(p_org text, p_model text, p_cat text, p_qty int DEFAULT 1, p_serial text DEFAULT NULL)
RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO assets (organization_id, acquisition_date, equipment_item_id, quantity, serial_number, created_by, updated_by)
  VALUES (rls_test.u(p_org), '2026-01-01',
          public.equipment_item_for(rls_test.u(p_org), p_model, p_cat, 'Cable', 'notes ' || p_model, 'Class A', rls_test.u('a_admin')),
          p_qty, p_serial, rls_test.u('a_admin'), rls_test.u('a_admin'))
  RETURNING id $$;
CREATE FUNCTION rls_test.item_of(p_asset uuid) RETURNS uuid LANGUAGE sql AS
  $$ SELECT equipment_item_id FROM assets WHERE id = p_asset $$;
-- Moves as the actor and KEEPS the effects (rls_test.try rolls back). 1 = it went through, -1 = refused.
-- The refusal text, when it is refused, is left in rls_test.last_error.
CREATE TABLE rls_test.last_error (msg text);
CREATE FUNCTION rls_test.move(p_actor text, p_asset uuid, p_item uuid) RETURNS int LANGUAGE plpgsql AS $$
DECLARE v_actor uuid := rls_test.u(p_actor);
BEGIN
  DELETE FROM rls_test.last_error;
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', v_actor::text, true);
    SET LOCAL ROLE authenticated;
    PERFORM public.move_equipment_to_item(p_asset, p_item);
    RESET ROLE;
    RETURN 1;
  EXCEPTION WHEN OTHERS THEN
    RESET ROLE;
    INSERT INTO rls_test.last_error VALUES (SQLERRM);
    RETURN -1;
  END;
END $$;
CREATE FUNCTION rls_test.drop_item(p_actor text, p_item uuid) RETURNS int LANGUAGE plpgsql AS $$
DECLARE v_actor uuid := rls_test.u(p_actor);
BEGIN
  DELETE FROM rls_test.last_error;
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', v_actor::text, true);
    SET LOCAL ROLE authenticated;
    PERFORM public.delete_equipment_item(p_item);
    RESET ROLE;
    RETURN 1;
  EXCEPTION WHEN OTHERS THEN
    RESET ROLE;
    INSERT INTO rls_test.last_error VALUES (SQLERRM);
    RETURN -1;
  END;
END $$;
-- 1 when the last refusal's text contains the words.
CREATE FUNCTION rls_test.refused_with(p_words text) RETURNS int LANGUAGE sql AS
  $$ SELECT count(*)::int FROM rls_test.last_error WHERE msg ILIKE '%' || p_words || '%' $$;

-- Two items of one kind of cable (the duplicates), one in another category, and one of another organization.
CREATE TEMP TABLE t AS SELECT
  rls_test.add_asset('org_a', 'Cable A', 'Cables', 4) AS lot_x,
  rls_test.add_asset('org_a', 'Cable A long', 'Cables', 2) AS lot_y,
  rls_test.add_asset('org_a', 'Cable A tagged', 'Cables', 1, 'TAG-1') AS unit_x,
  rls_test.add_asset('org_a', 'Snake', 'Audio', 1) AS lot_z,
  rls_test.add_asset('org_b', 'Cable A', 'Cables', 3) AS lot_b;
GRANT SELECT ON t TO PUBLIC;

-- A purchase line the lot came from, a cost, and a kit that has that lot and an "any 2" line.
INSERT INTO purchases (id, organization_id, parent_id, row_type, purchase_date, vendor, total_inv_amount)
  VALUES (rls_test.u('mh'), rls_test.u('org_a'), NULL, 'header', '2026-02-01', 'V', 40);
INSERT INTO purchases (id, organization_id, parent_id, row_type, purchase_date, quantity, item_cost, line_cost, description, tax_treatment)
  VALUES (rls_test.u('ml'), rls_test.u('org_a'), rls_test.u('mh'), 'line', NULL, 4, 10, 40, 'cable line', 'expense');
UPDATE assets SET purchase_line_id = rls_test.u('ml'), item_cost = 10, acquisition_date = '2026-02-01'
 WHERE id = (SELECT lot_x FROM t);
INSERT INTO kit_components (kit_id, asset_id, quantity) VALUES (rls_test.u('kit_a'), (SELECT lot_x FROM t), 2);
INSERT INTO inventory_tracking (organization_id, gig_id, asset_id, quantity, status)
  SELECT rls_test.u('org_a'), rls_test.u('gig'), lot_x, 1, 'Loaded' FROM t;

-- 1. Who may move -----------------------------------------------------------------------
SELECT rls_test.expect('Staff can''t move a lot',
  rls_test.move('a_staff', (SELECT lot_x FROM t), rls_test.item_of((SELECT lot_y FROM t))), -1);
SELECT rls_test.expect('A Viewer can''t move a lot',
  rls_test.move('a_viewer', (SELECT lot_x FROM t), rls_test.item_of((SELECT lot_y FROM t))), -1);
SELECT rls_test.expect('Another organization''s Manager can''t move it',
  rls_test.move('b_manager', (SELECT lot_x FROM t), rls_test.item_of((SELECT lot_y FROM t))), -1);
SELECT rls_test.expect('A lot can''t go to another organization''s item',
  rls_test.move('a_manager', (SELECT lot_x FROM t), rls_test.item_of((SELECT lot_b FROM t))), -1);
SELECT rls_test.expect('...and says so', rls_test.refused_with('organization'), 1);
SELECT rls_test.expect('Nothing moved so far',
  (SELECT count(*)::int FROM t WHERE rls_test.item_of(lot_x) <> rls_test.item_of(lot_y)), 1);

-- 2. A move ----------------------------------------------------------------------------
SELECT rls_test.expect('Moving to the same item does nothing and is fine',
  rls_test.move('a_manager', (SELECT lot_x FROM t), rls_test.item_of((SELECT lot_x FROM t))), 1);
SELECT rls_test.expect('A Manager moves the lot to the other item',
  rls_test.move('a_manager', (SELECT lot_x FROM t), rls_test.item_of((SELECT lot_y FROM t))), 1);
SELECT rls_test.expect('the lot is on the other item',
  (SELECT count(*)::int FROM t WHERE rls_test.item_of(lot_x) = rls_test.item_of(lot_y)), 1);
SELECT rls_test.expect('it is now that item (name and category are the item''s)',
  (SELECT count(*)::int FROM assets a JOIN equipment_items i ON i.id = a.equipment_item_id, t
    WHERE a.id = t.lot_x AND i.manufacturer_model = 'Cable A long'), 1);
SELECT rls_test.expect('and no new item was made for it',
  (SELECT count(*)::int FROM equipment_items WHERE organization_id = rls_test.u('org_a') AND manufacturer_model LIKE 'Cable A%'), 3);
SELECT rls_test.expect('it keeps its purchase line, cost, date, quantity and tax treatment',
  (SELECT count(*)::int FROM assets a, t WHERE a.id = t.lot_x AND a.purchase_line_id = rls_test.u('ml')
      AND a.item_cost = 10 AND a.acquisition_date = '2026-02-01' AND a.quantity = 4), 1);
SELECT rls_test.expect('its purchase line is untouched',
  (SELECT count(*)::int FROM purchases WHERE id = rls_test.u('ml') AND tax_treatment = 'expense' AND line_cost = 40), 1);
SELECT rls_test.expect('the kit still has that lot, with its quantity',
  (SELECT count(*)::int FROM kit_components, t WHERE asset_id = t.lot_x AND kit_id = rls_test.u('kit_a') AND quantity = 2), 1);
SELECT rls_test.expect('its scan history still names it',
  (SELECT count(*)::int FROM inventory_tracking, t WHERE asset_id = t.lot_x), 1);
SELECT rls_test.expect('A unit moves too, keeping its tag',
  rls_test.move('a_admin', (SELECT unit_x FROM t), rls_test.item_of((SELECT lot_y FROM t))), 1);
SELECT rls_test.expect('the unit is on the item, with its serial number',
  (SELECT count(*)::int FROM assets a, t WHERE a.id = t.unit_x AND a.equipment_item_id = rls_test.item_of(t.lot_y) AND a.serial_number = 'TAG-1'), 1);
SELECT rls_test.expect('A move that was already made can be made back',
  rls_test.move('a_manager', (SELECT lot_x FROM t), (SELECT i.id FROM equipment_items i WHERE i.organization_id = rls_test.u('org_a') AND i.manufacturer_model = 'Cable A')), 1);
SELECT rls_test.expect('the lot is on the first item again',
  (SELECT count(*)::int FROM assets a JOIN equipment_items i ON i.id = a.equipment_item_id, t WHERE a.id = t.lot_x AND i.manufacturer_model = 'Cable A'), 1);
SELECT rls_test.expect('Unknown ids are refused',
  rls_test.move('a_manager', gen_random_uuid(), rls_test.item_of((SELECT lot_y FROM t))), -1);
SELECT rls_test.expect('An item that does not exist is refused',
  rls_test.move('a_manager', (SELECT lot_x FROM t), gen_random_uuid()), -1);

-- 3. Depreciated equipment in a filed year: the category may not change ----------------------
INSERT INTO purchases (id, organization_id, parent_id, row_type, purchase_date, vendor, total_inv_amount)
  VALUES (rls_test.u('dh'), rls_test.u('org_a'), NULL, 'header', '2025-02-01', 'V', 900);
INSERT INTO purchases (id, organization_id, parent_id, row_type, purchase_date, quantity, item_cost, line_cost, description, tax_treatment, asset_id)
  VALUES (rls_test.u('dl'), rls_test.u('org_a'), rls_test.u('dh'), 'line', NULL, 1, 900, 900, 'rack', 'depreciate', (SELECT lot_z FROM t));
INSERT INTO tax_years (organization_id, year, filed_on) VALUES (rls_test.u('org_a'), 2025, '2026-03-25');
SELECT rls_test.expect('Depreciated equipment in a filed year can''t move to a different category',
  rls_test.move('a_manager', (SELECT lot_z FROM t), rls_test.item_of((SELECT lot_x FROM t))), -1);
SELECT rls_test.expect('...and the message names the filed year', rls_test.refused_with('filed'), 1);
SELECT rls_test.expect('it stayed where it was',
  (SELECT count(*)::int FROM assets a JOIN equipment_items i ON i.id = a.equipment_item_id, t WHERE a.id = t.lot_z AND i.category = 'Audio'), 1);
INSERT INTO equipment_items (organization_id, category, manufacturer_model)
  VALUES (rls_test.u('org_a'), 'Audio', 'Snake 2');
SELECT rls_test.expect('It can move to another item of the same category',
  rls_test.move('a_manager', (SELECT lot_z FROM t), (SELECT id FROM equipment_items WHERE organization_id = rls_test.u('org_a') AND manufacturer_model = 'Snake 2')), 1);
UPDATE tax_years SET locked = false WHERE organization_id = rls_test.u('org_a') AND year = 2025;
SELECT rls_test.expect('Unlocked, it can change category',
  rls_test.move('a_manager', (SELECT lot_z FROM t), rls_test.item_of((SELECT lot_x FROM t))), 1);

-- 4. Deleting an item -----------------------------------------------------------------------
INSERT INTO equipment_items (organization_id, category, manufacturer_model)
  VALUES (rls_test.u('org_a'), 'Cables', 'Spare item');
CREATE TEMP TABLE t_spare AS SELECT id FROM equipment_items WHERE organization_id = rls_test.u('org_a') AND manufacturer_model = 'Spare item';
GRANT SELECT ON t_spare TO PUBLIC;
SELECT rls_test.expect('Staff can''t delete an item', rls_test.drop_item('a_staff', (SELECT id FROM t_spare)), -1);
SELECT rls_test.expect('Another organization''s Manager can''t', rls_test.drop_item('b_manager', (SELECT id FROM t_spare)), -1);
SELECT rls_test.expect('An item with records can''t be deleted',
  rls_test.drop_item('a_manager', rls_test.item_of((SELECT lot_y FROM t))), -1);
SELECT rls_test.expect('...and says it still has records', rls_test.refused_with('record'), 1);
-- A kit line using the item itself ("any 2 of it") blocks the delete, with its own message.
INSERT INTO kit_components (kit_id, equipment_item_id, quantity) VALUES (rls_test.u('kit_a'), (SELECT id FROM t_spare), 2);
SELECT rls_test.expect('An item a kit line uses can''t be deleted',
  rls_test.drop_item('a_manager', (SELECT id FROM t_spare)), -1);
SELECT rls_test.expect('...and says a kit uses it', rls_test.refused_with('kit'), 1);
DELETE FROM kit_components WHERE equipment_item_id = (SELECT id FROM t_spare);
SELECT rls_test.expect('An empty item no kit uses is deleted by a Manager',
  rls_test.drop_item('a_manager', (SELECT id FROM t_spare)), 1);
SELECT rls_test.expect('it is gone', (SELECT count(*)::int FROM equipment_items WHERE manufacturer_model = 'Spare item'), 0);
SELECT rls_test.expect('Deleting an item that is gone is refused', rls_test.drop_item('a_manager', (SELECT id FROM t_spare)), -1);
-- A retired record still counts as a record.
SELECT set_config('gigwrangler.asset_status_writer', 'on', true);
UPDATE assets SET status = 'Disposed', retired_on = '2026-03-01' WHERE id = (SELECT lot_b FROM t);
SELECT set_config('gigwrangler.asset_status_writer', 'off', true);
SELECT rls_test.expect('An item whose only record is retired can''t be deleted',
  rls_test.drop_item('b_manager', rls_test.item_of((SELECT lot_b FROM t))), -1);
-- After the move, the emptied duplicate can go.
SELECT rls_test.expect('The item the lot moved away from can be deleted once empty',
  (SELECT count(*)::int FROM equipment_items i WHERE i.manufacturer_model = 'Cable A tagged' AND NOT EXISTS (SELECT 1 FROM assets a WHERE a.equipment_item_id = i.id)), 1);
SELECT rls_test.expect('and is deleted',
  rls_test.drop_item('a_admin', (SELECT i.id FROM equipment_items i WHERE i.manufacturer_model = 'Cable A tagged' AND i.organization_id = rls_test.u('org_a'))), 1);
