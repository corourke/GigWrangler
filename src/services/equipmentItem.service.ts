import { getSupabase, getCurrentUser, getRecord, listRecords, fetchAllPages, inChunks } from './base/dataAccess';
import { handleApiError } from '../utils/api-error-utils';
import type { DbAsset, DbEquipmentItem } from '../utils/supabase/types';
import { looseKitLabel } from '../utils/gigLooseKits';
import { ITEM_NOT_FOUND_MESSAGE, containerPiecesByItem, recordItemMaps, type ContainerPieces, type ItemRecord } from '../utils/equipmentItems';

// Equipment items (#162, #182): what a piece of equipment is. Its units and
// lots are rows in `assets`, each pointing at its item (migration 20261014000000).

export type EquipmentItemWithRecords = DbEquipmentItem & { records: DbAsset[] };

/** The fields an item shares with every unit and lot it has. */
export const ITEM_FIELDS = ['category', 'manufacturer_model', 'type', 'description', 'insurance_class'] as const;
export type ItemFields = Partial<Pick<DbEquipmentItem, (typeof ITEM_FIELDS)[number]>>;

/**
 * An item with its units and lots. A record has no category, name, type or insurance class of its own
 * (#529): each is read here with its item's, as withItemFields does for a record read with its item, so the
 * Items list, the item page and the pickers show them. The record's own notes (description) stay; the item's
 * come beside them as item_notes.
 */
const withRecords = (row: any): EquipmentItemWithRecords => {
  const { records, ...item } = row ?? {};
  const fields = {
    category: item.category, manufacturer_model: item.manufacturer_model, type: item.type,
    insurance_class: item.insurance_class, item_notes: item.description ?? null,
  };
  return { ...item, records: (records ?? []).map((r: any) => ({ ...r, ...fields })) } as EquipmentItemWithRecords;
};

/** The organization's items, each with its units and lots. */
export async function getItems(organizationId: string): Promise<EquipmentItemWithRecords[]> {
  const supabase = getSupabase();
  try {
    // Every item, a page at a time (A3); id breaks ties so pages don't overlap.
    const data = await fetchAllPages<any>((from, to) => (supabase.from('equipment_items') as any)
      .select('*, records:assets(*)') // item fields merged by withRecords
      .eq('organization_id', organizationId)
      .order('manufacturer_model')
      .order('id')
      .range(from, to));
    return data.map(withRecords);
  } catch (err) {
    return handleApiError(err, 'fetch equipment items');
  }
}

/** One item with its units and lots. */
export async function getItem(itemId: string): Promise<EquipmentItemWithRecords> {
  const data = await getRecord('equipment_items', itemId, {
    // item fields merged by withRecords
    select: '*, records:assets(*)',
    context: 'fetch equipment item',
  });
  if (!data) throw new Error(ITEM_NOT_FOUND_MESSAGE);
  return withRecords(data);
}

/**
 * Change what an item is. The item is the one place these fields live (#529): nothing is
 * copied onto its units and lots here. Until their old copies are dropped, the database
 * keeps the four that belong to the item (not the notes) in step with it.
 */
export async function updateItem(itemId: string, fields: ItemFields): Promise<DbEquipmentItem> {
  try {
    const user = await getCurrentUser();
    const supabase = getSupabase();
    // Trimmed; a cleared optional field (type, description, insurance class) is null.
    const shared = Object.fromEntries(ITEM_FIELDS.filter((f) => f in fields).map((f) => {
      const value = typeof fields[f] === 'string' ? (fields[f] as string).trim() : fields[f];
      return [f, value === '' && f !== 'category' && f !== 'manufacturer_model' ? null : value];
    }));

    const { data, error } = await (supabase.from('equipment_items') as any)
      .update({ ...shared, updated_by: user.id })
      .eq('id', itemId)
      .select()
      .single();
    if (error) {
      if (error.code === '23505') {
        throw new Error('Another item already has this manufacturer & model and category.');
      }
      throw error;
    }

    return data;
  } catch (err) {
    return handleApiError(err, 'update equipment item');
  }
}

/**
 * Moves one lot or unit to another item of the same organization (#516). Its purchase line, cost,
 * dates, tax treatment and its kit and scan references stay as they are; the database refuses
 * another organization's item and, for depreciated equipment in a filed year, another category.
 */
export async function moveEquipmentToItem(assetId: string, itemId: string): Promise<void> {
  try {
    const { error } = await getSupabase().rpc('move_equipment_to_item', { p_asset_id: assetId, p_item_id: itemId });
    if (error) throw error;
  } catch (err) {
    return handleApiError(err, 'move equipment to another item');
  }
}

/**
 * Finds the item with this name and category (case and spacing aside), or makes it (#529). An item
 * that already exists is left as it is; the other fields are used only for a new one. Returns its id.
 */
export async function findOrCreateEquipmentItem(
  organizationId: string,
  item: { manufacturer_model: string; category: string; type?: string | null; description?: string | null; insurance_class?: string | null },
): Promise<string> {
  try {
    const blank = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);
    const { data, error } = await getSupabase().rpc('find_or_create_equipment_item', {
      p_org: organizationId,
      p_category: item.category.trim(),
      p_model: item.manufacturer_model.trim(),
      p_type: blank(item.type),
      p_notes: blank(item.description),
      p_insurance_class: blank(item.insurance_class),
    });
    if (error) throw error;
    return data as string;
  } catch (err) {
    return handleApiError(err, 'find or create equipment item');
  }
}

/** Deletes an item with no units or lots left that no kit line uses (#516); the database says why not. */
export async function deleteEquipmentItem(itemId: string): Promise<void> {
  try {
    const { error } = await getSupabase().rpc('delete_equipment_item', { p_item_id: itemId });
    if (error) throw error;
  } catch (err) {
    return handleApiError(err, 'delete equipment item');
  }
}

/**
 * How many pieces of each item sit inside container kits, which are never
 * free for other kits (#162 Q8): all of them (shown as "in container kits"),
 * and the available ones (the only ones "available" loses, #230).
 */
export async function getContainerPieces(
  organizationId: string,
  items: ReadonlyArray<{ id: string; records?: ReadonlyArray<ItemRecord> | null }>,
  /** A kit being edited: its own contents aren't counted against it (#184). */
  excludeKitId?: string | null,
): Promise<ContainerPieces> {
  const supabase = getSupabase();
  try {
    // includes gig-loose kits: they are never containers
    const kits = await fetchAllPages<{ id: string }>((from, to) => (supabase.from('kits') as any)
      .select('id')
      .eq('organization_id', organizationId)
      .eq('is_container', true)
      .order('id')
      .range(from, to));
    const containerKitIds = new Set<string>(kits.map((k) => k.id));
    if (excludeKitId) containerKitIds.delete(excludeKitId);
    if (containerKitIds.size === 0) return { all: new Map(), active: new Map() };
    const ids = [...containerKitIds];

    // Every row (A3): the container ids a chunk at a time, each read a page at a time.
    const [components, unitCache, itemCache] = await Promise.all([
      inChunks(ids, (chunk) => fetchAllPages<any>((from, to) => (supabase.from('kit_components') as any)
        .select('kit_id, child_kit_id').in('kit_id', chunk).not('child_kit_id', 'is', null).order('id').range(from, to))),
      inChunks(ids, (chunk) => fetchAllPages<any>((from, to) => (supabase.from('kit_flattened_cache') as any)
        .select('kit_id, asset_id, total_quantity').in('kit_id', chunk).order('kit_id').order('asset_id').range(from, to))),
      inChunks(ids, (chunk) => fetchAllPages<any>((from, to) => (supabase.from('kit_flattened_item_cache') as any)
        .select('kit_id, equipment_item_id, total_quantity').in('kit_id', chunk).order('kit_id').order('equipment_item_id').range(from, to))),
    ]);

    const nestedContainerIds = new Set<string>(
      components
        .map((c: { child_kit_id: string }) => c.child_kit_id)
        .filter((id: string) => containerKitIds.has(id)),
    );
    const maps = recordItemMaps(items);
    const count = (assetItem: ReadonlyMap<string, string>) => containerPiecesByItem({
      containerKitIds, nestedContainerIds, assetItem,
      unitCache,
      itemCache,
    });
    return { all: count(maps.all), active: count(maps.available) };
  } catch (err) {
    return handleApiError(err, 'count equipment in containers');
  }
}

export interface ItemKitLine {
  id: string;
  quantity: number;
  asset_id: string | null;
  equipment_item_id: string | null;
  kit: { id: string; name: string; tag_number: string | null; is_container: boolean;
    /** The hidden per-gig kit: shown as "Loose items (<gig title>)", and not counted as a kit. */
    loose?: boolean;
  } | null;
}

/**
 * The kit lines that use an item: "N × any" of it, or one of its specific
 * units or lots (`recordIds`).
 */
export async function getItemKitLines(itemId: string, recordIds: readonly string[]): Promise<ItemKitLine[]> {
  const filter = recordIds.length
    ? `equipment_item_id.eq.${itemId},asset_id.in.(${recordIds.join(',')})`
    : `equipment_item_id.eq.${itemId}`;
  // includes gig-loose kits: the item page names them "Loose items (<gig title>)"
  const rows = await listRecords<any>('kit_components', {
    select: 'id, quantity, asset_id, equipment_item_id, kit:kits!kit_assets_kit_id_fkey(id, name, tag_number, is_container, loose_for_gig_id, gig:gigs!kits_loose_for_gig_id_fkey(title))',
    or: filter,
    context: 'fetch the kits that use this item',
  });
  return rows.map((r) => {
    const { kit } = r;
    if (!kit) return r;
    const { loose_for_gig_id, gig, ...rest } = kit;
    return { ...r, kit: loose_for_gig_id
      ? { ...rest, name: looseKitLabel(gig?.title), loose: true }
      : { ...rest, loose: false } };
  });
}
