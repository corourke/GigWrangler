-- #529 stage A: until the records' own copies of the item's fields are dropped, the database keeps them
-- in step with the item, and the app can create records and items by the item alone.
-- Checks read as: rls_test.expect(label, <1 = went through, -1 = refused, or a row count>, expected).

CREATE FUNCTION rls_test.item_text(p_asset uuid) RETURNS text LANGUAGE sql AS
  $$ SELECT concat_ws('|', category, manufacturer_model, type, insurance_class, description) FROM assets WHERE id = p_asset $$;
CREATE TABLE rls_test.made (id uuid);
-- find_or_create_equipment_item as the actor, KEEPING its effects; 1 = it returned an id (left in rls_test.made), -1 = refused.
CREATE FUNCTION rls_test.make_item(p_actor text, p_org text, p_category text, p_model text, p_type text DEFAULT NULL, p_notes text DEFAULT NULL, p_ins text DEFAULT NULL)
RETURNS int LANGUAGE plpgsql AS $$
DECLARE v_actor uuid := rls_test.u(p_actor); v_org uuid := rls_test.u(p_org); v_id uuid;
BEGIN
  DELETE FROM rls_test.made;
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', v_actor::text, true);
    SET LOCAL ROLE authenticated;
    v_id := public.find_or_create_equipment_item(v_org, p_category, p_model, p_type, p_notes, p_ins);
    RESET ROLE;
    INSERT INTO rls_test.made VALUES (v_id);
    RETURN 1;
  EXCEPTION WHEN OTHERS THEN
    RESET ROLE;
    RETURN -1;
  END;
END $$;

-- 1. The app can find or make an item ------------------------------------------------------
SELECT rls_test.expect('Staff can''t make an item', rls_test.make_item('a_staff', 'org_a', 'Cables', 'XLR cable 25 ft'), -1);
SELECT rls_test.expect('Another organization''s Manager can''t', rls_test.make_item('b_manager', 'org_a', 'Cables', 'XLR cable 25 ft'), -1);
SELECT rls_test.expect('A Manager makes an item', rls_test.make_item('a_manager', 'org_a', 'Cables', E'  XLR  cable\n25 ft ', 'Cable', 'Black', 'Class B'), 1);
CREATE TEMP TABLE t_item AS SELECT id FROM rls_test.made;
GRANT SELECT ON t_item TO PUBLIC;
SELECT rls_test.expect('the item has the tidied name and its details',
  (SELECT count(*)::int FROM equipment_items i, t_item t WHERE i.id = t.id AND i.manufacturer_model = 'XLR cable 25 ft' AND i.category = 'Cables'
     AND i.type = 'Cable' AND i.description = 'Black' AND i.insurance_class = 'Class B'), 1);
SELECT rls_test.expect('Asking again, in other case and spacing, gives the same item',
  rls_test.make_item('a_manager', 'org_a', 'cables', 'xlr CABLE 25 ft', 'Other type', 'Other notes', NULL), 1);
SELECT rls_test.expect('...the same id', (SELECT count(*)::int FROM rls_test.made m, t_item t WHERE m.id = t.id), 1);
SELECT rls_test.expect('...and the existing item is left as it was',
  (SELECT count(*)::int FROM equipment_items i, t_item t WHERE i.id = t.id AND i.type = 'Cable' AND i.description = 'Black'), 1);
SELECT rls_test.expect('Another organization gets its own item for the same name',
  rls_test.make_item('b_manager', 'org_b', 'Cables', 'XLR cable 25 ft'), 1);
SELECT rls_test.expect('...a different one', (SELECT count(*)::int FROM rls_test.made m, t_item t WHERE m.id <> t.id), 1);
SELECT rls_test.expect('A blank name is refused', rls_test.make_item('a_manager', 'org_a', 'Cables', '  '), -1);

-- 2. A record made by its item alone is filled in -----------------------------------------------
INSERT INTO assets (organization_id, acquisition_date, equipment_item_id, quantity, created_by, updated_by)
  SELECT rls_test.u('org_a'), '2026-01-01', id, 4, rls_test.u('a_admin'), rls_test.u('a_admin') FROM t_item;
SELECT rls_test.expect('A record made with only its item takes the item''s category, name, type and insurance class, and no notes',
  (SELECT count(*)::int FROM assets a, t_item t WHERE a.equipment_item_id = t.id AND rls_test.item_text(a.id) = 'Cables|XLR cable 25 ft|Cable|Class B|'), 1);
INSERT INTO assets (organization_id, acquisition_date, equipment_item_id, quantity, category, manufacturer_model, created_by, updated_by)
  SELECT rls_test.u('org_a'), '2026-01-01', id, 1, 'Own category', 'Own model', rls_test.u('a_admin'), rls_test.u('a_admin') FROM t_item;
SELECT rls_test.expect('A record that brings its own category and name keeps them until the old copies go; the rest comes from the item',
  (SELECT count(*)::int FROM assets a, t_item t WHERE a.equipment_item_id = t.id AND rls_test.item_text(a.id) = 'Own category|Own model|Cable|Class B|'), 1);

-- 3. The item's fields follow down to its records (the app no longer copies them) -----------------
UPDATE equipment_items SET type = 'Audio cable', insurance_class = 'Class A' WHERE id = (SELECT id FROM t_item);
SELECT rls_test.expect('Changing the item''s type and insurance class changes its records''',
  (SELECT count(*)::int FROM assets a, t_item t WHERE a.equipment_item_id = t.id AND a.type = 'Audio cable' AND a.insurance_class = 'Class A'), 2);
UPDATE equipment_items SET manufacturer_model = 'XLR cable 50 ft' WHERE id = (SELECT id FROM t_item);
SELECT rls_test.expect('Renaming the item renames its records, which stay on the item',
  (SELECT count(*)::int FROM assets a, t_item t WHERE a.equipment_item_id = t.id AND a.manufacturer_model = 'XLR cable 50 ft'), 2);
UPDATE equipment_items SET description = 'New notes' WHERE id = (SELECT id FROM t_item);
SELECT rls_test.expect('Changing the item''s notes touches no record text',
  (SELECT count(*)::int FROM assets a, t_item t WHERE a.equipment_item_id = t.id AND a.description IS NOT NULL), 0);

-- 4. Pointing a record at another item takes that item's fields -------------------------------
INSERT INTO equipment_items (organization_id, category, manufacturer_model, type, insurance_class)
  VALUES (rls_test.u('org_a'), 'Lighting', 'Par can', 'Light', 'Class C');
UPDATE assets SET equipment_item_id = (SELECT id FROM equipment_items WHERE manufacturer_model = 'Par can' AND organization_id = rls_test.u('org_a'))
 WHERE equipment_item_id = (SELECT id FROM t_item) AND quantity = 4;
SELECT rls_test.expect('A record pointed at another item takes that item''s category, name, type and insurance class',
  (SELECT count(*)::int FROM assets a WHERE a.quantity = 4 AND a.acquisition_date = '2026-01-01' AND rls_test.item_text(a.id) = 'Lighting|Par can|Light|Class C|'), 1);
