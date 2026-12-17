-- #529, stage A: let the app stop copying an item's fields onto its units and lots.
--
-- Records (assets) still have their own category, manufacturer_model, type, insurance_class and
-- description columns; they are dropped in a later stage, once every reader uses the item. Until
-- then the database keeps the four that belong to the item in step with it, so an app that still
-- reads them (an old copy on a phone, a screen not yet changed) shows the right thing:
--   - a record made or pointed at an item with no text of its own takes the item's;
--   - changing an item's category, name, type or insurance class changes its records'.
-- The description is not copied (it becomes the item's Notes only).
-- Also: find_or_create_equipment_item, for the app to make or reuse an item by name and category
-- (the CSV import, Add item and Track as equipment use it once records stop carrying the text).

-- 1. A record takes its item's fields when it has none of its own ------------------------------------
CREATE OR REPLACE FUNCTION public.assets_fill_from_item()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_item public.equipment_items%ROWTYPE;
  v_moved boolean := TG_OP = 'UPDATE' AND NEW.equipment_item_id IS DISTINCT FROM OLD.equipment_item_id;
BEGIN
  IF NEW.equipment_item_id IS NULL OR NOT (TG_OP = 'INSERT' OR v_moved) THEN
    RETURN NEW;
  END IF;
  SELECT * INTO v_item FROM public.equipment_items WHERE id = NEW.equipment_item_id;
  IF NOT FOUND THEN
    RETURN NEW;  -- the foreign key reports it
  END IF;
  -- Blank, or (when the record was pointed at another item) still what the old item said.
  IF NEW.category IS NULL OR btrim(NEW.category) = '' OR (v_moved AND NEW.category IS NOT DISTINCT FROM OLD.category) THEN
    NEW.category := v_item.category;
  END IF;
  IF NEW.manufacturer_model IS NULL OR btrim(NEW.manufacturer_model) = '' OR (v_moved AND NEW.manufacturer_model IS NOT DISTINCT FROM OLD.manufacturer_model) THEN
    NEW.manufacturer_model := v_item.manufacturer_model;
  END IF;
  IF NEW.type IS NULL OR btrim(NEW.type) = '' OR (v_moved AND NEW.type IS NOT DISTINCT FROM OLD.type) THEN
    NEW.type := v_item.type;
  END IF;
  IF NEW.insurance_class IS NULL OR btrim(NEW.insurance_class) = '' OR (v_moved AND NEW.insurance_class IS NOT DISTINCT FROM OLD.insurance_class) THEN
    NEW.insurance_class := v_item.insurance_class;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assets_fill_from_item() FROM PUBLIC, anon, authenticated;

-- Runs after assets_a_link_equipment_item (triggers fire in name order), so a record with no item
-- yet has one by the time this looks.
CREATE TRIGGER assets_b_fill_from_item
  BEFORE INSERT OR UPDATE OF equipment_item_id ON public.assets
  FOR EACH ROW EXECUTE FUNCTION public.assets_fill_from_item();

-- 2. An item's fields follow down to its records --------------------------------------------------------
CREATE OR REPLACE FUNCTION public.equipment_items_sync_records()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.assets
     SET category = NEW.category,
         manufacturer_model = NEW.manufacturer_model,
         type = NEW.type,
         insurance_class = NEW.insurance_class
   WHERE equipment_item_id = NEW.id
     AND (category IS DISTINCT FROM NEW.category
          OR manufacturer_model IS DISTINCT FROM NEW.manufacturer_model
          OR type IS DISTINCT FROM NEW.type
          OR insurance_class IS DISTINCT FROM NEW.insurance_class);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.equipment_items_sync_records() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER equipment_items_sync_records
  AFTER UPDATE OF category, manufacturer_model, type, insurance_class ON public.equipment_items
  FOR EACH ROW EXECUTE FUNCTION public.equipment_items_sync_records();

-- 3. Find or make an item by name and category ------------------------------------------------------------
-- An item that already matches (case and spacing aside) is reused as it is; the other details are
-- used only when a new item is made.
CREATE OR REPLACE FUNCTION public.find_or_create_equipment_item(
  p_org uuid, p_category text, p_model text, p_type text DEFAULT NULL, p_notes text DEFAULT NULL, p_insurance_class text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.user_is_admin_or_manager_of_org(p_org, auth.uid()) THEN
    RAISE EXCEPTION 'Permission denied: Only Admins and Managers of this organization can change equipment' USING ERRCODE = '42501';
  END IF;
  IF btrim(coalesce(p_model, '')) = '' OR btrim(coalesce(p_category, '')) = '' THEN
    RAISE EXCEPTION 'An item needs a manufacturer and model and a category' USING ERRCODE = '23514';
  END IF;
  RETURN public.equipment_item_for(p_org, p_model, p_category, p_type, p_notes, p_insurance_class, auth.uid());
END $$;
REVOKE ALL ON FUNCTION public.find_or_create_equipment_item(uuid, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.find_or_create_equipment_item(uuid, text, text, text, text, text) TO authenticated;
