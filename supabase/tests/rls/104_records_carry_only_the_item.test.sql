-- #529 stage C1: a unit or lot is only which item it is; category, name, type, insurance class and
-- description come from the item. Checks read as: rls_test.expect(label, <rows seen or affected, -1 = rejected>, expected).

CREATE FUNCTION rls_test.as_user(p_user text) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', rls_test.u(p_user)::text, true) $$;
CREATE FUNCTION rls_test.try_text(p_user text, p_sql text) RETURNS int LANGUAGE sql AS
  $$ SELECT rls_test.try(rls_test.u(p_user), p_sql) $$;
CREATE FUNCTION rls_test.units_of(p_desc text) RETURNS SETOF assets LANGUAGE sql AS
  $$ SELECT * FROM assets WHERE purchase_line_id = (SELECT id FROM purchases WHERE description = p_desc AND row_type = 'line' LIMIT 1) $$;

SELECT rls_test.as_user('a_manager');
SELECT public.create_purchase_transaction_v2(
  jsonb_build_object('organization_id', rls_test.u('org_a'), 'purchase_date', '2026-06-01', 'vendor', 'V', 'total_inv_amount', 100),
  ARRAY[jsonb_build_object('organization_id', rls_test.u('org_a'), 'purchase_date', '2026-06-01', 'quantity', 2, 'item_price', 50,
        'item_cost', 50, 'line_cost', 100, 'description', 'stage c line', 'category', 'Misc', 'tax_treatment', 'expense')],
  ARRAY[]::jsonb[]);

-- No item named: one is found or made from the fields sent.
SELECT public.add_purchase_line_units(
  (SELECT id FROM purchases WHERE description = 'stage c line' AND row_type = 'line'),
  ARRAY[jsonb_build_object('organization_id', rls_test.u('org_a'), 'manufacturer_model', 'Stage C lamp', 'category', 'Lighting',
        'type', 'Lamp', 'insurance_class', 'Class C', 'description', 'bulb notes', 'quantity', 2)]);
SELECT rls_test.expect('A unit with no item named makes one from the fields sent',
  (SELECT count(*)::int FROM rls_test.units_of('stage c line') u JOIN equipment_items i ON i.id = u.equipment_item_id
    WHERE i.manufacturer_model = 'Stage C lamp' AND i.category = 'Lighting' AND i.type = 'Lamp'
      AND i.insurance_class = 'Class C' AND i.description = 'bulb notes'), 1);
SELECT rls_test.expect('...and the unit carries none of that text, not even the notes sent with the new item',
  (SELECT count(*)::int FROM rls_test.units_of('stage c line') u WHERE u.description IS NOT NULL), 0);
SELECT rls_test.expect('A unit or lot has no copy of its item''s fields',
  (SELECT count(*)::int FROM information_schema.columns WHERE table_name = 'assets'
    AND column_name IN ('category', 'manufacturer_model', 'type', 'insurance_class')), 0);

-- A record can only use an item of its own organization.
SELECT rls_test.expect('A record can''t be pointed at another organization''s item',
  rls_test.try_text('a_manager', format('UPDATE assets SET equipment_item_id = %L WHERE id = %L',
    public.equipment_item_for(rls_test.u('org_b'), 'Their lamp', 'Lighting'),
    (SELECT id FROM rls_test.units_of('stage c line') LIMIT 1))), -1);

-- A move changes only which item it is.
SELECT public.move_equipment_to_item(
  (SELECT id FROM rls_test.units_of('stage c line') LIMIT 1),
  public.equipment_item_for(rls_test.u('org_a'), 'Stage C lamp 2', 'Lighting'));
SELECT rls_test.expect('A moved record is on the other item',
  (SELECT count(*)::int FROM rls_test.units_of('stage c line') u JOIN equipment_items i ON i.id = u.equipment_item_id
    WHERE i.manufacturer_model = 'Stage C lamp 2'), 1);

-- An item's category change gives its depreciated records with no period the new category's default
-- (the old keep-in-step copy did this as a side effect); a period already set is kept.
INSERT INTO rls_test.ids VALUES
  ('c1h', '00000000-0000-0000-0000-0000000010f1'), ('c1item', '00000000-0000-0000-0000-0000000010f2'),
  ('c1a', '00000000-0000-0000-0000-0000000010f3'), ('c1b', '00000000-0000-0000-0000-0000000010f4'),
  ('c1l', '00000000-0000-0000-0000-0000000010f5');
INSERT INTO purchases (id, organization_id, row_type, purchase_date, vendor, total_inv_amount)
  VALUES (rls_test.u('c1h'), rls_test.u('org_a'), 'header', '2026-02-01', 'V', 100);
INSERT INTO equipment_items (id, organization_id, category, manufacturer_model)
  VALUES (rls_test.u('c1item'), rls_test.u('org_a'), 'Networking', 'Stage C switch');
INSERT INTO assets (id, organization_id, acquisition_date, equipment_item_id, created_by, updated_by)
  VALUES (rls_test.u('c1a'), rls_test.u('org_a'), '2026-02-01', rls_test.u('c1item'), rls_test.u('a_admin'), rls_test.u('a_admin')),
         (rls_test.u('c1b'), rls_test.u('org_a'), '2026-02-01', rls_test.u('c1item'), rls_test.u('a_admin'), rls_test.u('a_admin'));
INSERT INTO purchases (id, organization_id, parent_id, row_type, purchase_date, quantity, item_cost, line_cost, description, tax_treatment, asset_id)
  VALUES (rls_test.u('c1l'), rls_test.u('org_a'), rls_test.u('c1h'), 'line', '2026-02-01', 1, 100, 100, 'c1 line', 'depreciate', rls_test.u('c1a'));
UPDATE assets SET purchase_line_id = rls_test.u('c1l'), recovery_period = 15 WHERE id = rls_test.u('c1b');
UPDATE assets SET recovery_period = NULL WHERE id = rls_test.u('c1a');
SELECT rls_test.expect('Networking has no default, so the period is blank',
  (SELECT count(*)::int FROM assets WHERE id = rls_test.u('c1a') AND recovery_period IS NULL), 1);
UPDATE equipment_items SET category = 'Computer' WHERE id = rls_test.u('c1item');
SELECT rls_test.expect('An item''s category change fills a depreciated record''s blank period',
  (SELECT count(*)::int FROM assets WHERE id = rls_test.u('c1a') AND recovery_period = 5), 1);
SELECT rls_test.expect('...and keeps a period already set',
  (SELECT count(*)::int FROM assets WHERE id = rls_test.u('c1b') AND recovery_period = 15), 1);
