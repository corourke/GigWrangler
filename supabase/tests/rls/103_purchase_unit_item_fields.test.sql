-- #529: a unit made under an existing item takes the item's category, name, type and insurance class
-- (not the purchase line's text), and carries no notes of its own. A new item is still made from the
-- fields sent. Checks read as: rls_test.expect(label, <rows seen or affected, -1 = rejected>, expected).

CREATE FUNCTION rls_test.as_user(p_user text) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', rls_test.u(p_user)::text, true) $$;
CREATE FUNCTION rls_test.units_of(p_desc text) RETURNS SETOF assets LANGUAGE sql AS
  $$ SELECT * FROM assets WHERE purchase_line_id = (SELECT id FROM purchases WHERE description = p_desc AND row_type = 'line' LIMIT 1) $$;
CREATE FUNCTION rls_test.try_text(p_user text, p_sql text) RETURNS int LANGUAGE sql AS
  $$ SELECT rls_test.try(rls_test.u(p_user), p_sql) $$;

-- An item of ours, and one of another organization.
INSERT INTO equipment_items (id, organization_id, category, manufacturer_model, type, insurance_class, description)
  VALUES ('00000000-0000-0000-0000-0000000010e1', rls_test.u('org_a'), 'Cables', 'XLR cable 25 ft', 'Cable', 'Class B', 'Item notes'),
         ('00000000-0000-0000-0000-0000000010e2', rls_test.u('org_b'), 'Cables', 'Their cable', 'Cable', NULL, NULL);

SELECT rls_test.as_user('a_manager');
SELECT public.create_purchase_transaction_v2(
  jsonb_build_object('organization_id', rls_test.u('org_a'), 'purchase_date', '2026-06-01', 'vendor', 'V', 'total_inv_amount', 100),
  ARRAY[jsonb_build_object('organization_id', rls_test.u('org_a'), 'purchase_date', '2026-06-01', 'quantity', 4, 'item_price', 25,
        'item_cost', 25, 'line_cost', 100, 'description', 'purchase line text', 'category', 'Misc', 'tax_treatment', 'expense')],
  ARRAY[]::jsonb[]);

SELECT public.add_purchase_line_units(
  (SELECT id FROM purchases WHERE description = 'purchase line text' AND row_type = 'line'),
  ARRAY[jsonb_build_object('organization_id', rls_test.u('org_a'), 'equipment_item_id', '00000000-0000-0000-0000-0000000010e1', 'quantity', 4)]);

SELECT rls_test.expect('A unit under an existing item takes the item''s category, name, type and insurance class',
  (SELECT count(*)::int FROM rls_test.units_of('purchase line text')
    WHERE category = 'Cables' AND manufacturer_model = 'XLR cable 25 ft' AND type = 'Cable' AND insurance_class = 'Class B'), 1);
SELECT rls_test.expect('...not the purchase line''s text',
  (SELECT count(*)::int FROM rls_test.units_of('purchase line text') WHERE category = 'Misc' OR manufacturer_model = 'purchase line text'), 0);
SELECT rls_test.expect('...and carries no notes of its own',
  (SELECT count(*)::int FROM rls_test.units_of('purchase line text') WHERE description IS NOT NULL), 0);
SELECT rls_test.expect('...on that item',
  (SELECT count(*)::int FROM rls_test.units_of('purchase line text') WHERE equipment_item_id = '00000000-0000-0000-0000-0000000010e1'), 1);

-- A record's own notes (per lot) are kept when the app sends them; none sent leaves them empty.
SELECT public.add_purchase_line_units(
  (SELECT id FROM purchases WHERE description = 'purchase line text' AND row_type = 'line'),
  ARRAY[jsonb_build_object('organization_id', rls_test.u('org_a'), 'equipment_item_id', '00000000-0000-0000-0000-0000000010e1',
        'quantity', 1, 'description', 'Left spool, 50 ft')]);
SELECT rls_test.expect('A unit under an existing item keeps the notes the app sends for it',
  (SELECT count(*)::int FROM rls_test.units_of('purchase line text') WHERE description = 'Left spool, 50 ft'), 1);

SELECT rls_test.expect('Another organization''s item is refused', rls_test.try_text('a_manager', format(
  'SELECT public.add_purchase_line_units(%L, %L::jsonb[])',
  (SELECT id FROM purchases WHERE description = 'purchase line text' AND row_type = 'line'),
  ARRAY[jsonb_build_object('organization_id', rls_test.u('org_a'), 'equipment_item_id', '00000000-0000-0000-0000-0000000010e2', 'quantity', 1)])), -1);

SELECT public.add_purchase_line_units(
  (SELECT id FROM purchases WHERE description = 'purchase line text' AND row_type = 'line'),
  ARRAY[jsonb_build_object('organization_id', rls_test.u('org_a'), 'manufacturer_model', 'Brand new thing', 'category', 'Misc', 'quantity', 1)]);
SELECT rls_test.expect('A new item is still made from the fields sent',
  (SELECT count(*)::int FROM equipment_items WHERE organization_id = rls_test.u('org_a') AND manufacturer_model = 'Brand new thing' AND category = 'Misc'), 1);

-- A new item's notes are the item's: the unit made with it carries none of its own.
SELECT public.add_purchase_line_units(
  (SELECT id FROM purchases WHERE description = 'purchase line text' AND row_type = 'line'),
  ARRAY[jsonb_build_object('organization_id', rls_test.u('org_a'), 'manufacturer_model', 'Another new thing', 'category', 'Misc',
        'description', 'Item-level notes', 'quantity', 1)]);
SELECT rls_test.expect('A new item takes the notes sent with its fields',
  (SELECT count(*)::int FROM equipment_items WHERE organization_id = rls_test.u('org_a') AND manufacturer_model = 'Another new thing' AND description = 'Item-level notes'), 1);
SELECT rls_test.expect('...and its unit carries none of its own',
  (SELECT count(*)::int FROM rls_test.units_of('purchase line text') u JOIN equipment_items i ON i.id = u.equipment_item_id
    WHERE i.manufacturer_model = 'Another new thing' AND u.description IS NULL), 1);
