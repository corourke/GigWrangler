import { getSupabase } from './base/dataAccess';
import { containerPiecesByItem, isRetired, recordItemMaps, recordKind, summarizeItem } from '../utils/equipmentItems';
import { gigNeeds, type ItemCounts, type ItemNeed, type KitLine, type KitMeta, type NeedsContext } from '../utils/equipmentNeeds';
import { looseKitLabel } from '../utils/gigLooseKits';

/** Nested kits are followed this many levels deep at most (the editor warns past 6). */
const MAX_DEPTH = 12;

export interface EquipmentNeedsData {
  ctx: NeedsContext;
  /** Owned, available, in maintenance and in containers, per item asked for. */
  counts: Map<string, ItemCounts>;
  /** Each lot's size, a written-off lot at 0 (#242: "asks for 6, lot has 4"). Units aren't in it. */
  lotHas: Map<string, number>;
}

/**
 * Kits that aren't in the kits table, with their lines and records' items: what a gig had added
 * at pack-out on its own (#185), as one kit per gig.
 */
export interface ExtraNeeds {
  kits: readonly KitMeta[];
  lines: ReadonlyMap<string, KitLine[]>;
  assetItem: ReadonlyMap<string, string>;
}

/**
 * Everything needed to count what a set of kits asks for per item (#184): their
 * lines through nested kits, each record's item, and each item's counts.
 */
export async function loadEquipmentNeeds(kitIds: readonly string[], organizationId?: string, extra?: ExtraNeeds): Promise<EquipmentNeedsData> {
  const supabase = getSupabase();
  const kits = new Map<string, KitMeta & { organization_id?: string }>();
  const lines = new Map<string, KitLine[]>();
  const assetItem = new Map<string, string>();
  for (const k of extra?.kits ?? []) kits.set(k.id, k);
  for (const [id, l] of extra?.lines ?? []) lines.set(id, l);
  for (const [id, item] of extra?.assetItem ?? []) assetItem.set(id, item);
  const empty = { ctx: { kits, lines, assetItem }, counts: new Map<string, ItemCounts>(), lotHas: new Map<string, number>() };
  if (kitIds.length === 0 && kits.size === 0) return empty;

  // The kits and their lines, level by level through nested kits.
  let frontier = Array.from(new Set(kitIds)).filter((id) => !lines.has(id));
  for (let depth = 0; frontier.length && depth < MAX_DEPTH; depth++) {
    const [meta, rows] = await Promise.all([
      // includes gig-loose kits: the gig's own loose items count toward what it needs
      (supabase.from('kits') as any).select('id, name, is_container, organization_id, loose_for_gig_id, gig:gigs!kits_loose_for_gig_id_fkey(title)').in('id', frontier),
      (supabase.from('kit_components') as any).select('kit_id, asset_id, equipment_item_id, child_kit_id, quantity').in('kit_id', frontier),
    ]);
    if (meta.error) throw meta.error;
    if (rows.error) throw rows.error;
    // A gig's loose items are named by the gig wherever a shortage says where its equipment is asked for.
    for (const k of meta.data ?? []) kits.set(k.id, { id: k.id, name: k.loose_for_gig_id ? looseKitLabel(k.gig?.title) : k.name, is_container: !!k.is_container, organization_id: k.organization_id });
    for (const id of frontier) lines.set(id, []);
    for (const r of rows.data ?? []) lines.get(r.kit_id)?.push(r);
    frontier = Array.from(new Set((rows.data ?? []).map((r: KitLine) => r.child_kit_id).filter((id: string | null | undefined): id is string => !!id && !lines.has(id))));
  }

  // Each specific unit's item.
  const assetIds = Array.from(new Set([...lines.values()].flat().map((l) => l.asset_id).filter((id): id is string => !!id && !assetItem.has(id))));
  if (assetIds.length) {
    const { data, error } = await (supabase.from('assets') as any).select('id, equipment_item_id').in('id', assetIds);
    if (error) throw error;
    for (const a of data ?? []) if (a.equipment_item_id) assetItem.set(a.id, a.equipment_item_id);
  }

  // The items asked for, with their records.
  const ctx: NeedsContext = { kits, lines, assetItem };
  const itemIds = Array.from(new Set(Array.from(kits.keys()).flatMap((id) => [...gigNeeds([id], ctx).keys()])));
  if (itemIds.length === 0) return { ctx, counts: new Map(), lotHas: new Map() };
  const { data: items, error: itemsError } = await (supabase.from('equipment_items') as any)
    .select('id, manufacturer_model, records:assets(id, quantity, status, retired_on, serial_number, tag_number)')
    .in('id', itemIds);
  if (itemsError) throw itemsError;

  // Pieces inside container kits are never free for others. Only Active ones
  // come off what's free: a unit in Maintenance isn't free anyway (#184 review).
  const { all: recordItem, available: availableRecords } = recordItemMaps(items ?? []);
  // The viewing organization's containers; without one, each kit's organization's.
  const orgIds = organizationId ? [organizationId]
    : Array.from(new Set([...kits.values()].map((k) => k.organization_id).filter((id): id is string => !!id)));
  const inContainers = new Map<string, number>();
  const activeInContainers = new Map<string, number>();
  for (const orgId of orgIds) {
    const [all, active] = await containerPieces(supabase, orgId, [recordItem, availableRecords]);
    for (const [k, n] of all) inContainers.set(k, (inContainers.get(k) ?? 0) + n);
    for (const [k, n] of active) activeInContainers.set(k, (activeInContainers.get(k) ?? 0) + n);
  }

  const lotHas = new Map<string, number>();
  for (const i of items ?? []) {
    for (const r of i.records ?? []) {
      if (recordKind(r) === 'lot') lotHas.set(r.id, isRetired(r) ? 0 : Math.max(0, Number(r.quantity ?? 1) || 0));
    }
  }
  const counts = new Map<string, ItemCounts>();
  for (const i of items ?? []) {
    const s = summarizeItem(i.records ?? [], activeInContainers.get(i.id) ?? 0);
    counts.set(i.id, { name: i.manufacturer_model, owned: s.owned, available: s.available, inMaintenance: s.inMaintenance, inContainers: inContainers.get(i.id) ?? 0 });
  }
  return { ctx, counts, lotHas };
}

/** Pieces per item inside the organization's container kits, once for each record-to-item map. */
async function containerPieces(supabase: any, organizationId: string, assetItems: readonly ReadonlyMap<string, string>[]) {
  // includes gig-loose kits: they are never containers
  const { data: containers, error } = await supabase.from('kits').select('id').eq('organization_id', organizationId).eq('is_container', true);
  if (error) throw error;
  const ids: string[] = (containers ?? []).map((k: { id: string }) => k.id);
  if (ids.length === 0) return assetItems.map(() => new Map<string, number>());
  const [components, unitCache, itemCache] = await Promise.all([
    supabase.from('kit_components').select('kit_id, child_kit_id').in('kit_id', ids),
    supabase.from('kit_flattened_cache').select('kit_id, asset_id, total_quantity').in('kit_id', ids),
    supabase.from('kit_flattened_item_cache').select('kit_id, equipment_item_id, total_quantity').in('kit_id', ids),
  ]);
  for (const r of [components, unitCache, itemCache]) if (r.error) throw r.error;
  const containerKitIds = new Set(ids);
  const nestedContainerIds = new Set<string>(
    (components.data ?? []).map((c: { child_kit_id: string | null }) => c.child_kit_id).filter((id: string | null): id is string => !!id && containerKitIds.has(id)),
  );
  return assetItems.map((assetItem) =>
    containerPiecesByItem({ containerKitIds, nestedContainerIds, assetItem, unitCache: unitCache.data ?? [], itemCache: itemCache.data ?? [] }));
}

/** A gig's needs per item, from its assigned kits. */
export const needsOf = (kitIds: readonly string[], data: EquipmentNeedsData): Map<string, ItemNeed> => gigNeeds(kitIds, data.ctx);
