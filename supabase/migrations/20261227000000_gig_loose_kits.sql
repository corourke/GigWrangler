-- Stage 3, part 1: a hidden kit for a gig's own loose items, and equipment added in a hurry.
--
-- Each organization on a gig can have one hidden kit holding that gig's planned loose items (equipment that
-- belongs to no saved kit). It is a normal kit row marked with loose_for_gig_id, assigned to the gig like any kit, so
-- packing, conflicts and equipment needs treat its lines like any other. Rules below keep it from behaving like a
-- saved kit: it can't be renamed, tagged, valued, nested, deleted by a person, or assigned to another gig, and it
-- goes with its gig. An organization with only an empty hidden kit can still leave a gig. Nothing creates one until the
-- app calls ensure_gig_loose_kit.
-- Also: assets.quick_added marks equipment added in a hurry (name, category, quantity only) until it is costed, and
-- quick_add_equipment makes the item and the lot in one step.

-- 1. Columns --------------------------------------------------------------------------------------------------
ALTER TABLE public.kits ADD COLUMN loose_for_gig_id uuid REFERENCES public.gigs(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX kits_loose_per_org_and_gig_key ON public.kits (organization_id, loose_for_gig_id) WHERE loose_for_gig_id IS NOT NULL;
CREATE INDEX idx_kits_loose_for_gig_id ON public.kits (loose_for_gig_id);
ALTER TABLE public.kits ADD CONSTRAINT kits_gig_loose_is_plain
  CHECK (loose_for_gig_id IS NULL OR (tag_number IS NULL AND rental_value IS NULL AND NOT is_container));
COMMENT ON COLUMN public.kits.loose_for_gig_id IS
  'Set on an organization''s hidden kit for one gig''s own loose items; null for every saved kit. Made only by ensure_gig_loose_kit.';

ALTER TABLE public.assets ADD COLUMN quick_added boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.assets.quick_added IS
  'Added in a hurry (name, category and quantity only) and not yet costed: cleared by the first save that sets a cost or links a purchase.';

-- 2. The hidden kit keeps to its own rules --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.kits_gig_loose_rules()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Only with its gig (or organization): those run as nested cascades. A person's own delete is refused.
    IF OLD.loose_for_gig_id IS NOT NULL AND pg_trigger_depth() < 2 THEN
      RAISE EXCEPTION 'A gig''s loose items list goes with the gig.' USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.loose_for_gig_id IS NOT NULL
       AND NOT (current_setting('gigwrangler.gig_loose_writer', true) = 'on' AND current_user NOT IN ('authenticated', 'anon')) THEN
      RAISE EXCEPTION 'A gig''s loose items list is made by the app, not added by hand.' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF (OLD.loose_for_gig_id IS NOT NULL OR NEW.loose_for_gig_id IS NOT NULL)
     AND (NEW.loose_for_gig_id IS DISTINCT FROM OLD.loose_for_gig_id
          OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
          OR NEW.name IS DISTINCT FROM OLD.name) THEN
    RAISE EXCEPTION 'A gig''s loose items list can''t be renamed, moved or turned into a saved kit.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER kits_gig_loose_rules
  BEFORE INSERT OR UPDATE OR DELETE ON public.kits
  FOR EACH ROW EXECUTE FUNCTION public.kits_gig_loose_rules();

-- Its lines: equipment of its own organization (lots, units and "N of any" as in any kit); it never holds, or sits in, another kit.
CREATE OR REPLACE FUNCTION public.kit_components_gig_loose_rules()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.child_kit_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.kits WHERE id = NEW.child_kit_id AND loose_for_gig_id IS NOT NULL) THEN
    RAISE EXCEPTION 'A gig''s loose items list can''t go inside a kit.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.kits WHERE id = NEW.kit_id AND loose_for_gig_id IS NOT NULL) THEN
    IF NEW.child_kit_id IS NOT NULL THEN
      RAISE EXCEPTION 'A gig''s loose items list holds equipment, not kits.' USING ERRCODE = '23514';
    END IF;
    IF NEW.asset_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM public.assets a JOIN public.kits k ON k.organization_id = a.organization_id
          WHERE a.id = NEW.asset_id AND k.id = NEW.kit_id) THEN
      RAISE EXCEPTION 'A loose items list can only use its own organization''s equipment.' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER kit_components_gig_loose_rules
  BEFORE INSERT OR UPDATE ON public.kit_components
  FOR EACH ROW EXECUTE FUNCTION public.kit_components_gig_loose_rules();

-- Assigned only to its own gig, for its own organization, and never as "added at pack-out".
CREATE OR REPLACE FUNCTION public.gig_kit_assignments_gig_loose_rules()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_kit public.kits;
BEGIN
  SELECT * INTO v_kit FROM public.kits WHERE id = NEW.kit_id;
  IF v_kit.loose_for_gig_id IS NOT NULL
     AND (NEW.gig_id <> v_kit.loose_for_gig_id OR NEW.organization_id <> v_kit.organization_id OR NEW.added_at_pack_out) THEN
    RAISE EXCEPTION 'A gig''s loose items list belongs to its own gig.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER gig_kit_assignments_gig_loose_rules
  BEFORE INSERT OR UPDATE ON public.gig_kit_assignments
  FOR EACH ROW EXECUTE FUNCTION public.gig_kit_assignments_gig_loose_rules();

-- 3. Making it -------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ensure_gig_loose_kit(p_gig uuid, p_org uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.user_is_admin_or_manager_of_org(p_org, auth.uid()) THEN
    RAISE EXCEPTION 'Permission denied: Only Admins and Managers of this organization can plan loose items for a gig' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.gig_participants WHERE gig_id = p_gig AND organization_id = p_org) THEN
    RAISE EXCEPTION 'This organization isn''t on that gig' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.gig_participants WHERE gig_id = p_gig AND organization_id = p_org AND inactive) THEN
    RAISE EXCEPTION 'An Inactive organization can''t add equipment to the gig.' USING ERRCODE = '42501';
  END IF;
  PERFORM set_config('gigwrangler.gig_loose_writer', 'on', true);
  INSERT INTO public.kits (organization_id, name, created_by, updated_by, loose_for_gig_id)
  VALUES (p_org, 'Loose items', auth.uid(), auth.uid(), p_gig)
  ON CONFLICT (organization_id, loose_for_gig_id) WHERE loose_for_gig_id IS NOT NULL DO NOTHING;
  SELECT id INTO v_id FROM public.kits WHERE organization_id = p_org AND loose_for_gig_id = p_gig;
  INSERT INTO public.gig_kit_assignments (gig_id, kit_id, organization_id, assigned_by)
  VALUES (p_gig, v_id, p_org, auth.uid())
  ON CONFLICT (gig_id, kit_id) DO NOTHING;
  RETURN v_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.ensure_gig_loose_kit(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_gig_loose_kit(uuid, uuid) TO authenticated;

-- How messages name it: "Loose items (<gig title>)". For the database's own messages; not callable from the app.
CREATE OR REPLACE FUNCTION public.gig_loose_kit_label(p_kit uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN k.loose_for_gig_id IS NULL THEN NULL
              ELSE 'Loose items (' || COALESCE(g.title, '') || ')' END
    FROM public.kits k LEFT JOIN public.gigs g ON g.id = k.loose_for_gig_id
   WHERE k.id = p_kit
$$;
REVOKE EXECUTE ON FUNCTION public.gig_loose_kit_label(uuid) FROM PUBLIC, anon, authenticated;

-- 4. An empty hidden kit isn't "equipment on the gig" ----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.org_has_gig_equipment(p_gig uuid, p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.gig_kit_assignments a JOIN public.kits k ON k.id = a.kit_id
     WHERE a.gig_id = p_gig AND a.organization_id = p_org
       AND (k.loose_for_gig_id IS NULL OR EXISTS (SELECT 1 FROM public.kit_components c WHERE c.kit_id = k.id)))
$$;
REVOKE EXECUTE ON FUNCTION public.org_has_gig_equipment(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- As 20261021000000 (current on dev), except that an empty hidden kit doesn't count as equipment, and one that
-- is left behind when its organization leaves the gig goes with it.
CREATE OR REPLACE FUNCTION public.gig_participants_after_remove()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_owner uuid;
BEGIN
  SELECT owner_organization_id INTO v_owner FROM gigs WHERE id = OLD.gig_id;
  IF v_owner IS NULL OR NOT EXISTS (SELECT 1 FROM organizations WHERE id = OLD.organization_id)
     OR EXISTS (SELECT 1 FROM gig_participants WHERE gig_id = OLD.gig_id AND organization_id = OLD.organization_id) THEN
    RETURN NULL;
  END IF;
  IF OLD.organization_id = v_owner THEN
    RAISE EXCEPTION 'The owner organization can''t be removed from its gig.' USING ERRCODE = '23514';
  END IF;
  IF public.org_has_gig_equipment(OLD.gig_id, OLD.organization_id)
     OR EXISTS (SELECT 1 FROM gig_staff_slots WHERE gig_id = OLD.gig_id AND organization_id = OLD.organization_id) THEN
    RAISE EXCEPTION 'This organization has staff or equipment on the gig, so it can''t be removed. Release its staff and equipment, then mark it Inactive.'
      USING ERRCODE = '23503';
  END IF;
  IF EXISTS (SELECT 1 FROM gig_financials WHERE gig_id = OLD.gig_id AND organization_id = OLD.organization_id) THEN
    IF OLD.inactive THEN
      RAISE EXCEPTION 'This organization has financial records on the gig, so it can''t be removed; it stays Inactive to keep them.'
        USING ERRCODE = '23503';
    END IF;
    RAISE EXCEPTION 'This organization has financial records on the gig, so it can''t be removed. Mark it Inactive instead.'
      USING ERRCODE = '23503';
  END IF;
  DELETE FROM inventory_tracking WHERE gig_id = OLD.gig_id AND organization_id = OLD.organization_id;
  DELETE FROM kits WHERE loose_for_gig_id = OLD.gig_id AND organization_id = OLD.organization_id;
  DELETE FROM gig_participant_contacts WHERE gig_id = OLD.gig_id AND organization_id = OLD.organization_id;
  UPDATE purchases SET gig_id = NULL WHERE gig_id = OLD.gig_id AND organization_id = OLD.organization_id;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.gig_participants_update_rules()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_owner uuid;
BEGIN
  IF (NEW.gig_id, NEW.organization_id) IS DISTINCT FROM (OLD.gig_id, OLD.organization_id) THEN
    RAISE EXCEPTION 'A participation''s gig and organization can''t change; remove it and add another.'
      USING ERRCODE = '42501';
  END IF;
  SELECT owner_organization_id INTO v_owner FROM gigs WHERE id = NEW.gig_id;
  IF auth.uid() IS NOT NULL AND NEW.inactive IS DISTINCT FROM OLD.inactive
     AND NOT public.user_is_admin_or_manager_of_org(v_owner, auth.uid())
     AND NOT public.user_is_admin_or_manager_of_org(NEW.organization_id, auth.uid()) THEN
    RAISE EXCEPTION 'Only the owner or the organization itself can mark it Inactive or reactivate it.' USING ERRCODE = '42501';
  END IF;
  IF NEW.inactive AND NEW.organization_id = v_owner THEN
    RAISE EXCEPTION 'The owner organization can''t be marked Inactive; cancel the gig instead.' USING ERRCODE = '23514';
  END IF;
  IF NEW.inactive AND NOT OLD.inactive
     AND (EXISTS (SELECT 1 FROM gig_staff_slots WHERE gig_id = NEW.gig_id AND organization_id = NEW.organization_id)
          OR public.org_has_gig_equipment(NEW.gig_id, NEW.organization_id)) THEN
    RAISE EXCEPTION 'Release this organization''s staff and equipment on the gig before marking it Inactive.'
      USING ERRCODE = '23514';
  END IF;
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF (NEW.role, NEW.notes, NEW.is_client) IS DISTINCT FROM (OLD.role, OLD.notes, OLD.is_client)
     AND NOT public.user_can_manage_gig_active(NEW.gig_id, auth.uid())
     AND NOT ((NEW.role, NEW.is_client) IS NOT DISTINCT FROM (OLD.role, OLD.is_client)
              AND public.user_is_admin_or_manager_of_org(NEW.organization_id, auth.uid())) THEN
    RAISE EXCEPTION 'Only an active participant''s Admins and Managers can change a participation; an Inactive organization keeps only its notes.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

-- 5. Messages that name it -------------------------------------------------------------------------------------
-- The disposal preview (20261221300000 behavior) names a hidden kit "Loose items (<gig title>)".
CREATE OR REPLACE FUNCTION public.preview_dispose_kit_changes(p_asset_id uuid, p_quantity numeric)
RETURNS TABLE (kit_id uuid, kit_name text, old_quantity integer, new_quantity integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_asset public.assets;
  v_left numeric;
BEGIN
  SELECT * INTO v_asset FROM public.assets WHERE id = p_asset_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Equipment not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.user_is_admin_or_manager_of_org(v_asset.organization_id, auth.uid()) THEN
    RAISE EXCEPTION 'Permission denied: Only Admins and Managers of this organization can dispose of equipment'
      USING ERRCODE = '42501';
  END IF;
  v_left := GREATEST(COALESCE(v_asset.quantity, 1) - COALESCE(p_quantity, 0), 0);
  RETURN QUERY
    SELECT kc.kit_id, COALESCE(public.gig_loose_kit_label(k.id), k.name), kc.quantity, CASE WHEN v_left >= 1 THEN v_left::int END
      FROM public.kit_components kc JOIN public.kits k ON k.id = kc.kit_id
     WHERE kc.asset_id = p_asset_id AND kc.quantity > v_left
     ORDER BY 2, kc.kit_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.preview_dispose_kit_changes(uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.preview_dispose_kit_changes(uuid, numeric) TO authenticated;

-- Deleting an item that a kit line still asks for says which gig's loose list, when it is one.
CREATE OR REPLACE FUNCTION public.delete_equipment_item(p_item_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_item public.equipment_items%ROWTYPE;
  v_records int;
  v_lines int;
  v_gigs text;
BEGIN
  SELECT * INTO v_item FROM public.equipment_items WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Equipment item not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.user_is_admin_or_manager_of_org(v_item.organization_id, auth.uid()) THEN
    RAISE EXCEPTION 'Permission denied: Only Admins and Managers of this organization can change equipment' USING ERRCODE = '42501';
  END IF;
  SELECT count(*) INTO v_records FROM public.assets WHERE equipment_item_id = p_item_id;
  IF v_records > 0 THEN
    RAISE EXCEPTION 'This item still has % record(s), retired ones included. Move or delete them first.', v_records
      USING ERRCODE = '23503';
  END IF;
  SELECT count(*), string_agg(DISTINCT g.title, ', ') FILTER (WHERE k.loose_for_gig_id IS NOT NULL)
    INTO v_lines, v_gigs
    FROM public.kit_components c JOIN public.kits k ON k.id = c.kit_id LEFT JOIN public.gigs g ON g.id = k.loose_for_gig_id
   WHERE c.equipment_item_id = p_item_id;
  IF v_lines > 0 THEN
    RAISE EXCEPTION 'A kit uses this item (% kit line(s) ask for any of it)%. Remove those lines first.', v_lines,
      CASE WHEN v_gigs IS NOT NULL THEN format(', including the loose items list of %s', v_gigs) ELSE '' END
      USING ERRCODE = '23503';
  END IF;
  DELETE FROM public.equipment_items WHERE id = p_item_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.delete_equipment_item(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_equipment_item(uuid) TO authenticated;

-- 6. Equipment added in a hurry -------------------------------------------------------------------------------
-- Cleared by the first save that sets a cost or links a purchase.
CREATE OR REPLACE FUNCTION public.assets_clear_quick_added()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.quick_added AND (NEW.item_cost IS NOT NULL OR NEW.purchase_id IS NOT NULL OR NEW.purchase_line_id IS NOT NULL) THEN
    NEW.quick_added := false;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER assets_clear_quick_added
  BEFORE INSERT OR UPDATE ON public.assets
  FOR EACH ROW EXECUTE FUNCTION public.assets_clear_quick_added();

-- One item (an existing one when the name and category match) and one lot of the quantity under it, flagged.
CREATE OR REPLACE FUNCTION public.quick_add_equipment(p_org uuid, p_name text, p_category text, p_quantity integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_item uuid;
  v_asset uuid;
  v_reused boolean;
BEGIN
  IF auth.uid() IS NULL OR NOT public.user_is_admin_or_manager_of_org(p_org, auth.uid()) THEN
    RAISE EXCEPTION 'Permission denied: Only Admins and Managers of this organization can change equipment' USING ERRCODE = '42501';
  END IF;
  IF btrim(coalesce(p_name, '')) = '' THEN
    RAISE EXCEPTION 'Give the equipment a name' USING ERRCODE = '23514';
  END IF;
  IF btrim(coalesce(p_category, '')) = '' THEN
    RAISE EXCEPTION 'Choose a category' USING ERRCODE = '23514';
  END IF;
  IF p_quantity IS NULL OR p_quantity < 1 THEN
    RAISE EXCEPTION 'The quantity must be at least 1' USING ERRCODE = '23514';
  END IF;
  SELECT id INTO v_item FROM public.equipment_items
   WHERE organization_id = p_org
     AND public.equipment_match_key(manufacturer_model) = public.equipment_match_key(p_name)
     AND public.equipment_match_key(category) = public.equipment_match_key(p_category);
  v_reused := v_item IS NOT NULL;
  IF NOT v_reused THEN
    v_item := public.equipment_item_for(p_org, p_name, p_category, NULL, NULL, NULL, auth.uid());
  END IF;
  INSERT INTO public.assets (organization_id, equipment_item_id, acquisition_date, quantity, status, quick_added, created_by, updated_by)
  VALUES (p_org, v_item, current_date, p_quantity, 'Active', true, auth.uid(), auth.uid())
  RETURNING id INTO v_asset;
  RETURN jsonb_build_object('item_id', v_item, 'asset_id', v_asset, 'reused', v_reused);
END $$;
REVOKE EXECUTE ON FUNCTION public.quick_add_equipment(uuid, text, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.quick_add_equipment(uuid, text, text, integer) TO authenticated;
