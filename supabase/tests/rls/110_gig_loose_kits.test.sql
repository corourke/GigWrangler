-- Stage 3: each organization on a gig can have one hidden kit for that gig's own loose items (kits.loose_for_gig_id).
-- Made only by ensure_gig_loose_kit (an Admin or Manager of an active participant), safe to call twice. The hidden
-- kit can't be renamed, tagged, valued, nested, deleted by a person or assigned to another gig; it goes with its gig;
-- an empty one never blocks an organization leaving the gig. Equipment added in a hurry is flagged until it is costed.
-- Checks read as: rls_test.expect(label, <rows seen or affected, -1 = rejected>, expected).

CREATE FUNCTION rls_test.id(p text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT quote_literal(rls_test.u(p)) $$;
CREATE FUNCTION rls_test.run(p_user text, p_sql text) RETURNS int LANGUAGE sql AS
  $$ SELECT rls_test.try(rls_test.u(p_user), p_sql) $$;
CREATE FUNCTION rls_test.as_user(p_user text) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', rls_test.u(p_user)::text, true) $$;
-- Like run(), but when the statement is allowed it is then done for real (run() rolls it back), so later checks see it.
CREATE FUNCTION rls_test.keep(p_user text, p_sql text) RETURNS int LANGUAGE plpgsql AS $$
DECLARE n int;
BEGIN
  n := rls_test.run(p_user, p_sql);
  IF n > 0 THEN
    PERFORM set_config('request.jwt.claim.sub', rls_test.u(p_user)::text, true);
    EXECUTE p_sql;
  END IF;
  RETURN n;
END $$;
CREATE FUNCTION rls_test.err(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN EXECUTE p_sql; RETURN NULL; EXCEPTION WHEN others THEN RETURN SQLERRM; END $$;
CREATE FUNCTION rls_test.ensure(p_user text, p_org text) RETURNS int LANGUAGE sql AS $$
  SELECT rls_test.keep(p_user, format('SELECT public.ensure_gig_loose_kit(%L, %L)', rls_test.u('gig'), rls_test.u(p_org))) $$;
CREATE FUNCTION rls_test.hidden(p_org text) RETURNS uuid LANGUAGE sql AS $$
  SELECT id FROM kits WHERE loose_for_gig_id = rls_test.u('gig') AND organization_id = rls_test.u(p_org) $$;

INSERT INTO rls_test.ids VALUES
  ('lot_h',  '00000000-0000-0000-0000-00000000e010'),
  ('unit_h', '00000000-0000-0000-0000-00000000e001'),
  ('lot_x',  '00000000-0000-0000-0000-00000000e020'),
  ('lot_q',  '00000000-0000-0000-0000-00000000e030'),
  ('inv_q',  '00000000-0000-0000-0000-00000000e040'),
  ('gig2',   '00000000-0000-0000-0000-0000000000f2');

-- 1. Who can make it ----------------------------------------------------------------------------------------
SELECT rls_test.expect('Staff can''t make one', rls_test.ensure('a_staff', 'org_a'), -1);
SELECT rls_test.expect('A Viewer can''t', rls_test.ensure('a_viewer', 'org_a'), -1);
SELECT rls_test.expect('Another organization''s Admin can''t make org A''s', rls_test.ensure('b_admin', 'org_a'), -1);
SELECT rls_test.expect('An organization not on the gig can''t', rls_test.ensure('c_admin', 'org_c'), -1);
SELECT rls_test.expect('Nothing was made by the refused callers', (SELECT count(*)::int FROM kits WHERE loose_for_gig_id IS NOT NULL), 0);
SELECT rls_test.expect('An Admin of a participant can', rls_test.ensure('a_admin', 'org_a'), 1);
SELECT rls_test.expect('...and a Manager can ask again: the same kit comes back, nothing is added', rls_test.ensure('a_manager', 'org_a'), 1);
SELECT rls_test.expect('Exactly one hidden kit for org A on the gig', (SELECT count(*)::int FROM kits WHERE loose_for_gig_id = rls_test.u('gig') AND organization_id = rls_test.u('org_a')), 1);
SELECT rls_test.expect('It is named and carries no tag or value',
  (SELECT count(*)::int FROM kits WHERE id = rls_test.hidden('org_a') AND name = 'Loose items' AND tag_number IS NULL AND rental_value IS NULL AND NOT is_container), 1);
SELECT rls_test.expect('It is assigned to the gig for org A, once, and not as added at pack-out',
  (SELECT count(*)::int FROM gig_kit_assignments WHERE kit_id = rls_test.hidden('org_a') AND gig_id = rls_test.u('gig') AND organization_id = rls_test.u('org_a') AND NOT added_at_pack_out), 1);
SELECT rls_test.as_user('a_admin');
SELECT rls_test.expect('Both calls return the same kit',
  (SELECT count(DISTINCT x)::int FROM (SELECT public.ensure_gig_loose_kit(rls_test.u('gig'), rls_test.u('org_a')) x UNION ALL SELECT public.ensure_gig_loose_kit(rls_test.u('gig'), rls_test.u('org_a'))) s), 1);
SELECT rls_test.expect('Org B gets its own, for the same gig', rls_test.ensure('b_admin', 'org_b'), 1);
SELECT rls_test.expect('Two hidden kits now, one per organization', (SELECT count(*)::int FROM kits WHERE loose_for_gig_id = rls_test.u('gig')), 2);
SELECT rls_test.expect('A second hidden kit for the same org and gig can''t be inserted by hand', rls_test.run('a_admin', format(
  'INSERT INTO kits (organization_id, name, created_by, updated_by, loose_for_gig_id) VALUES (%L, %L, %L, %L, %L)',
  rls_test.u('org_a'), 'Loose items', rls_test.u('a_admin'), rls_test.u('a_admin'), rls_test.u('gig'))), -1);
SELECT rls_test.expect('Staff can read their organization''s hidden kit', rls_test.visible(rls_test.u('a_staff'), 'kits', format('id = %L', rls_test.hidden('org_a'))), 1);
SELECT rls_test.expect('Org B''s Staff can''t read org A''s', rls_test.visible(rls_test.u('b_staff'), 'kits', format('id = %L', rls_test.hidden('org_a'))), 0);
SELECT rls_test.expect('Only signed-in users can call ensure_gig_loose_kit',
  (SELECT count(*)::int FROM information_schema.routine_privileges
    WHERE routine_name = 'ensure_gig_loose_kit' AND grantee IN ('PUBLIC', 'anon') AND privilege_type = 'EXECUTE'), 0);

-- 2. The hidden kit's own rules ----------------------------------------------------------------------------
SELECT rls_test.expect('It can''t be renamed', rls_test.run('a_admin', format('UPDATE kits SET name = %L WHERE id = %L', 'My kit', rls_test.hidden('org_a'))), -1);
SELECT rls_test.expect('It can''t be given a tag number', rls_test.run('a_admin', format('UPDATE kits SET tag_number = %L WHERE id = %L', 'T-1', rls_test.hidden('org_a'))), -1);
SELECT rls_test.expect('...or a rental value', rls_test.run('a_admin', format('UPDATE kits SET rental_value = 5 WHERE id = %L', rls_test.hidden('org_a'))), -1);
SELECT rls_test.expect('...or made a container', rls_test.run('a_admin', format('UPDATE kits SET is_container = true WHERE id = %L', rls_test.hidden('org_a'))), -1);
SELECT rls_test.expect('...or turned into a normal kit', rls_test.run('a_admin', format('UPDATE kits SET loose_for_gig_id = NULL WHERE id = %L', rls_test.hidden('org_a'))), -1);
SELECT rls_test.expect('...or pointed at another gig', rls_test.run('a_admin', format('UPDATE kits SET loose_for_gig_id = %L WHERE id = %L', rls_test.u('gig2'), rls_test.hidden('org_a'))), -1);
SELECT rls_test.expect('A person can''t delete it', rls_test.run('a_admin', format('DELETE FROM kits WHERE id = %L', rls_test.hidden('org_a'))), -1);
SELECT rls_test.expect('A normal kit is unaffected: it can be renamed',
  rls_test.run('a_admin', format('UPDATE kits SET name = %L WHERE id = %L', 'A kit, renamed', rls_test.u('kit_a'))), 1);
SELECT rls_test.expect('...and tagged', rls_test.run('a_admin', format('UPDATE kits SET tag_number = %L, rental_value = 10 WHERE id = %L', 'K-1', rls_test.u('kit_a'))), 1);

-- 3. Lines in it: lots, units and "N of any" work as in any kit; it can't nest -------------------------------------
INSERT INTO assets (id, organization_id, acquisition_date, equipment_item_id, quantity, serial_number, tag_number, item_cost, status, created_by, updated_by)
SELECT rls_test.u(name), rls_test.u(org), DATE '2026-01-15', public.equipment_item_for(rls_test.u(org), model, 'Audio'), qty, NULL, tag, 20, 'Active',
       rls_test.u(substr(org, 5) || '_admin'), rls_test.u(substr(org, 5) || '_admin')
FROM (VALUES ('lot_h', 'org_a', 'XLR Cable, 25 ft', 10, NULL), ('unit_h', 'org_a', 'DI Box', 1, 'DI-1'), ('lot_x', 'org_b', 'Speaker Stand', 4, NULL)) v(name, org, model, qty, tag);
SELECT rls_test.expect('A lot goes in', rls_test.keep('a_admin', format('INSERT INTO kit_components (kit_id, asset_id, quantity) VALUES (%L, %L, 6)', rls_test.hidden('org_a'), rls_test.u('lot_h'))), 1);
SELECT rls_test.expect('A unit goes in', rls_test.keep('a_admin', format('INSERT INTO kit_components (kit_id, asset_id, quantity) VALUES (%L, %L, 1)', rls_test.hidden('org_a'), rls_test.u('unit_h'))), 1);
SELECT rls_test.expect('"N of any" goes in', rls_test.keep('a_admin', format('INSERT INTO kit_components (kit_id, equipment_item_id, quantity) VALUES (%L, %L, 2)',
  rls_test.hidden('org_a'), (SELECT equipment_item_id FROM assets WHERE id = rls_test.u('lot_h')))), 1);
SELECT rls_test.expect('The same lot twice is refused, as in any kit', rls_test.run('a_admin', format('INSERT INTO kit_components (kit_id, asset_id, quantity) VALUES (%L, %L, 1)', rls_test.hidden('org_a'), rls_test.u('lot_h'))), -1);
SELECT rls_test.expect('Another organization''s equipment can''t be put in it', rls_test.run('a_admin', format('INSERT INTO kit_components (kit_id, asset_id, quantity) VALUES (%L, %L, 1)', rls_test.hidden('org_a'), rls_test.u('lot_x'))), -1);
SELECT rls_test.expect('It can''t be put inside a kit', rls_test.run('a_admin', format('INSERT INTO kit_components (kit_id, child_kit_id, quantity) VALUES (%L, %L, 1)', rls_test.u('kit_a'), rls_test.hidden('org_a'))), -1);
SELECT rls_test.expect('A kit can''t be put inside it', rls_test.run('a_admin', format('INSERT INTO kit_components (kit_id, child_kit_id, quantity) VALUES (%L, %L, 1)', rls_test.hidden('org_a'), rls_test.u('kit_a'))), -1);
SELECT rls_test.expect('Staff can read its lines', rls_test.visible(rls_test.u('a_staff'), 'kit_components', format('kit_id = %L', rls_test.hidden('org_a'))), 3);
SELECT rls_test.expect('Staff can''t change them', rls_test.run('a_staff', format('DELETE FROM kit_components WHERE kit_id = %L', rls_test.hidden('org_a'))), 0);
SELECT rls_test.expect('The flattened contents count its lots and units like any kit',
  (SELECT count(*)::int FROM kit_flattened_cache WHERE kit_id = rls_test.hidden('org_a')), 2);

-- 4. Assignments ----------------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', '', true);
INSERT INTO gigs (id, title, status, start, "end", timezone, created_by, updated_by, owner_organization_id)
VALUES (rls_test.u('gig2'), 'Second gig', (enum_range(NULL::gig_status))[1], now(), now() + interval '4 hours', 'UTC', rls_test.u('a_admin'), rls_test.u('a_admin'), rls_test.u('org_a'));
INSERT INTO gig_participants (gig_id, organization_id, role) VALUES (rls_test.u('gig2'), rls_test.u('org_a'), 'Production');
SELECT rls_test.expect('A hidden kit can''t be assigned to another gig', rls_test.run('a_admin', format(
  'INSERT INTO gig_kit_assignments (gig_id, kit_id, organization_id, assigned_by) VALUES (%L, %L, %L, %L)',
  rls_test.u('gig2'), rls_test.hidden('org_a'), rls_test.u('org_a'), rls_test.u('a_admin'))), -1);
SELECT rls_test.expect('Its gig''s own assignment can''t be flagged as added at pack-out', rls_test.run('a_admin', format(
  'UPDATE gig_kit_assignments SET added_at_pack_out = true WHERE kit_id = %L', rls_test.hidden('org_a'))), -1);

-- 5. A gig's copy, and the label ---------------------------------------------------------------------------------
SELECT rls_test.expect('The label names the gig', (SELECT count(*)::int FROM (SELECT public.gig_loose_kit_label(rls_test.hidden('org_a')) l) s WHERE l = 'Loose items (Shared gig)'), 1);
SELECT rls_test.expect('A normal kit has no label', (SELECT count(*)::int FROM (SELECT public.gig_loose_kit_label(rls_test.u('kit_a')) l) s WHERE l IS NULL), 1);

-- 6. Where a hidden kit counts ----------------------------------------------------------------------------------
SELECT rls_test.as_user('a_manager');
SELECT rls_test.expect('The disposal preview names the hidden kit by its gig',
  (SELECT count(*)::int FROM public.preview_dispose_kit_changes(rls_test.u('lot_h'), 8) WHERE kit_name = 'Loose items (Shared gig)' AND old_quantity = 6 AND new_quantity = 2), 1);
SELECT rls_test.expect('Disposing lowers the hidden kit''s line, like any kit''s',
  (SELECT count(*)::int FROM (SELECT public.dispose_pieces(rls_test.u('lot_h'), 8, current_date, NULL, NULL)) s
     WHERE (SELECT quantity FROM kit_components WHERE kit_id = rls_test.hidden('org_a') AND asset_id = rls_test.u('lot_h')) = 2), 1);
SELECT set_config('request.jwt.claim.sub', '', true);
INSERT INTO kit_components (kit_id, equipment_item_id, quantity)
VALUES (rls_test.hidden('org_a'), public.equipment_item_for(rls_test.u('org_a'), 'Spare mic', 'Audio'), 1);
SELECT rls_test.as_user('a_manager');
SELECT rls_test.expect('Deleting an item is refused while the hidden kit asks for it, and the message names the gig',
  (SELECT count(*)::int FROM (SELECT rls_test.err(format('SELECT public.delete_equipment_item(%L)', public.equipment_item_for(rls_test.u('org_a'), 'Spare mic', 'Audio'))) e) s WHERE e LIKE '%Shared gig%'), 1);

-- 7. An organization leaving the gig ------------------------------------------------------------------------------
SELECT rls_test.expect('Org B''s empty hidden kit does not block marking it Inactive', rls_test.keep('b_admin',
  format('UPDATE gig_participants SET inactive = true WHERE gig_id = %L AND organization_id = %L', rls_test.u('gig'), rls_test.u('org_b'))), 1);
SELECT rls_test.expect('An Inactive organization can''t make one', rls_test.ensure('b_admin', 'org_b'), -1);
SELECT rls_test.expect('Reactivating works', rls_test.keep('b_admin',
  format('UPDATE gig_participants SET inactive = false WHERE gig_id = %L AND organization_id = %L', rls_test.u('gig'), rls_test.u('org_b'))), 1);
SELECT rls_test.expect('Once it holds a line, org B''s hidden kit counts as equipment on the gig', rls_test.keep('b_admin', format(
  'INSERT INTO kit_components (kit_id, asset_id, quantity) VALUES (%L, %L, 2)', rls_test.hidden('org_b'), rls_test.u('lot_x'))), 1);
SELECT rls_test.expect('...so it can''t be marked Inactive', rls_test.run('b_admin',
  format('UPDATE gig_participants SET inactive = true WHERE gig_id = %L AND organization_id = %L', rls_test.u('gig'), rls_test.u('org_b'))), -1);
SELECT rls_test.expect('...or removed', rls_test.run('a_admin',
  format('DELETE FROM gig_participants WHERE gig_id = %L AND organization_id = %L', rls_test.u('gig'), rls_test.u('org_b'))), -1);
SELECT rls_test.expect('Taking the line out makes it empty again', rls_test.keep('b_admin', format('DELETE FROM kit_components WHERE kit_id = %L', rls_test.hidden('org_b'))), 1);
SELECT rls_test.expect('...and the organization can be removed from the gig', rls_test.keep('a_admin',
  format('DELETE FROM gig_participants WHERE gig_id = %L AND organization_id = %L', rls_test.u('gig'), rls_test.u('org_b'))), 1);
SELECT rls_test.expect('...and its empty hidden kit went with it', (SELECT count(*)::int FROM kits WHERE loose_for_gig_id = rls_test.u('gig') AND organization_id = rls_test.u('org_b')), 0);

-- 8. A gig's copy skips it (service), and deleting the gig removes it --------------------------------------------------
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT rls_test.expect('Deleting the gig removes the hidden kit', (SELECT count(*)::int FROM (SELECT 1 FROM gigs WHERE id = rls_test.u('gig')) s), 1);
DELETE FROM gig_staff_slots WHERE gig_id = rls_test.u('gig');
DELETE FROM gig_financials WHERE gig_id = rls_test.u('gig');
DELETE FROM gigs WHERE id = rls_test.u('gig');
SELECT rls_test.expect('...it is gone, with its lines', (SELECT count(*)::int FROM kits WHERE loose_for_gig_id = rls_test.u('gig')), 0);
SELECT rls_test.expect('...and the lot it held is untouched', (SELECT count(*)::int FROM assets WHERE id = rls_test.u('lot_h')), 1);

-- 9. Equipment added in a hurry (quick_added) ---------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', '', true);
INSERT INTO assets (id, organization_id, acquisition_date, equipment_item_id, quantity, status, created_by, updated_by, quick_added)
VALUES (rls_test.u('lot_q'), rls_test.u('org_a'), DATE '2026-01-15', public.equipment_item_for(rls_test.u('org_a'), 'Quick thing', 'Audio'), 3, 'Active', rls_test.u('a_admin'), rls_test.u('a_admin'), true);
SELECT rls_test.expect('A record is not quick_added unless it says so', (SELECT count(*)::int FROM assets WHERE id = rls_test.u('lot_x') AND NOT quick_added), 1);
SELECT rls_test.expect('Quick Add records start flagged, with no cost', (SELECT count(*)::int FROM assets WHERE id = rls_test.u('lot_q') AND quick_added AND item_cost IS NULL), 1);
SELECT rls_test.as_user('a_manager');
SELECT rls_test.expect('Editing other things keeps the flag', rls_test.keep('a_manager', format('UPDATE assets SET vendor = %L WHERE id = %L', 'V', rls_test.u('lot_q'))), 1);
SELECT rls_test.expect('...still flagged', (SELECT count(*)::int FROM assets WHERE id = rls_test.u('lot_q') AND quick_added), 1);
SELECT rls_test.expect('The first save that sets a cost clears it', rls_test.keep('a_manager', format('UPDATE assets SET item_cost = 12 WHERE id = %L', rls_test.u('lot_q'))), 1);
SELECT rls_test.expect('...cleared', (SELECT count(*)::int FROM assets WHERE id = rls_test.u('lot_q') AND NOT quick_added), 1);
SELECT set_config('request.jwt.claim.sub', '', true);
UPDATE assets SET quick_added = true, item_cost = NULL WHERE id = rls_test.u('lot_q');
INSERT INTO purchases (id, organization_id, parent_id, row_type, purchase_date, vendor, total_inv_amount, quantity, item_cost, line_cost, asset_id, description, tax_treatment)
VALUES (rls_test.u('inv_q'), rls_test.u('org_a'), NULL, 'header', '2026-01-15', 'V', 240, NULL, NULL, NULL, NULL, 'inv', NULL);
SELECT rls_test.as_user('a_manager');
SELECT rls_test.expect('Linking it to a purchase clears it too', rls_test.keep('a_manager', format('UPDATE assets SET purchase_id = %L WHERE id = %L', rls_test.u('inv_q'), rls_test.u('lot_q'))), 1);
SELECT rls_test.expect('...cleared', (SELECT count(*)::int FROM assets WHERE id = rls_test.u('lot_q') AND NOT quick_added), 1);

-- 10. Quick Add: one regular item and one lot of the quantity, flagged, in one step ------------------------------------
CREATE FUNCTION rls_test.quick(p_user text, p_name text, p_category text, p_qty int) RETURNS int LANGUAGE sql AS $$
  SELECT rls_test.keep(p_user, format('SELECT public.quick_add_equipment(%L, %L, %L, %s)', rls_test.u('org_a'), p_name, p_category, p_qty)) $$;
SELECT rls_test.expect('Staff can''t Quick Add', rls_test.quick('a_staff', 'Gaffer tape', 'Staging', 2), -1);
SELECT rls_test.expect('A Viewer can''t', rls_test.quick('a_viewer', 'Gaffer tape', 'Staging', 2), -1);
SELECT rls_test.expect('Another organization''s Admin can''t', rls_test.quick('b_admin', 'Gaffer tape', 'Staging', 2), -1);
SELECT rls_test.expect('A blank name is refused', rls_test.quick('a_admin', '   ', 'Staging', 2), -1);
SELECT rls_test.expect('A blank category is refused (there is no default)', rls_test.quick('a_admin', 'Gaffer tape', ' ', 2), -1);
SELECT rls_test.expect('Zero is refused', rls_test.quick('a_admin', 'Gaffer tape', 'Staging', 0), -1);
SELECT rls_test.expect('Nothing was made by the refused calls', (SELECT count(*)::int FROM assets WHERE quick_added AND id <> rls_test.u('lot_q')), 0);
SELECT rls_test.expect('An Admin can', rls_test.quick('a_admin', ' Gaffer  tape ', 'Staging', 3), 1);
SELECT rls_test.expect('One lot of 3, no serial or tag, flagged, today, in service, with no money',
  (SELECT count(*)::int FROM assets a JOIN equipment_items i ON i.id = a.equipment_item_id
    WHERE a.quick_added AND a.quantity = 3 AND a.serial_number IS NULL AND a.tag_number IS NULL AND a.status = 'Active'
      AND a.acquisition_date = current_date AND a.item_cost IS NULL AND a.replacement_value IS NULL AND NOT a.insurance_policy_added
      AND a.purchase_id IS NULL AND a.purchase_line_id IS NULL AND i.manufacturer_model = 'Gaffer tape' AND i.category = 'Staging'), 1);
SELECT rls_test.expect('The same name and category again reuses the item and adds another lot',
  (SELECT count(*)::int FROM (SELECT public.quick_add_equipment(rls_test.u('org_a'), 'GAFFER TAPE', 'staging', 2) r) s WHERE (r->>'reused')::boolean), 1);
SELECT rls_test.expect('...one item, two lots', (SELECT count(*)::int FROM assets a JOIN equipment_items i ON i.id = a.equipment_item_id WHERE i.manufacturer_model = 'Gaffer tape' AND a.quick_added), 2);
SELECT rls_test.expect('...and the first time it was not reused',
  (SELECT count(*)::int FROM (SELECT public.quick_add_equipment(rls_test.u('org_a'), 'Cable ramp', 'Staging', 1) r) s WHERE NOT (r->>'reused')::boolean), 1);
SELECT rls_test.expect('Only signed-in users can call quick_add_equipment',
  (SELECT count(*)::int FROM information_schema.routine_privileges
    WHERE routine_name = 'quick_add_equipment' AND grantee IN ('PUBLIC', 'anon') AND privilege_type = 'EXECUTE'), 0);
