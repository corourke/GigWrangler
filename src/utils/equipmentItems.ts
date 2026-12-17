// Counting for equipment items (#162, #182): an item is what a piece of
// equipment is; its records in `assets` are what we own, each a unit (a
// serial number or tag, quantity 1) or a lot (neither, any quantity).
// Owned, available and value are worked out here, never typed in.

export interface ItemRecord {
  id: string;
  quantity?: number | null;
  serial_number?: string | null;
  tag_number?: string | null;
  status?: string | null;
  replacement_value?: number | string | null;
  /** Set when the equipment is retired: gone, like Disposed (Cameron, 10-09). */
  retired_on?: string | null;
  /** Maintenance (#186): where it is, and a flag waiting for it to come home from a gig. */
  maintenance_location?: string | null;
  maintenance_pending?: boolean | null;
  maintenance_pending_gig_id?: string | null;
  maintenance_pending_quantity?: number | null;
  maintenance_from?: string | null;
}

export type RecordKind = 'unit' | 'lot';

const filled = (s: string | null | undefined) => !!s && s.trim() !== '';

/** A record with a serial number or a tag is a unit; with neither, a lot. */
export function recordKind(r: Pick<ItemRecord, 'serial_number' | 'tag_number'>): RecordKind {
  return filled(r.serial_number) || filled(r.tag_number) ? 'unit' : 'lot';
}

/** Statuses for equipment we still own. Disposed and Returned are gone. */
export const IN_SERVICE_STATUSES = ['Active', 'Inactive', 'Maintenance'] as const;

export function isInService(status: string | null | undefined): boolean {
  return (IN_SERVICE_STATUSES as readonly string[]).includes(status ?? 'Active');
}

/** Gone for good: Disposed, Returned, or retired (a retirement date). */
export function isRetired(r: Pick<ItemRecord, 'status' | 'retired_on'>): boolean {
  return !isInService(r.status) || filled(r.retired_on);
}

/** Available for use: Active and not retired. Inactive and Maintenance aren't (#184). */
export function isAvailable(r: Pick<ItemRecord, 'status' | 'retired_on'>): boolean {
  return (r.status ?? 'Active') === 'Active' && !filled(r.retired_on);
}

/** Record id → item id: for every record, and for the available ones only. */
export function recordItemMaps(
  items: ReadonlyArray<{ id: string; records?: ReadonlyArray<ItemRecord> | null }>,
): { all: Map<string, string>; available: Map<string, string> } {
  const all = new Map<string, string>();
  const available = new Map<string, string>();
  for (const i of items) for (const r of i.records ?? []) {
    all.set(r.id, i.id);
    if (isAvailable(r)) available.set(r.id, i.id);
  }
  return { all, available };
}

/** Pieces of each item inside container kits: all of them, and the available ones. */
export interface ContainerPieces {
  all: Map<string, number>;
  active: Map<string, number>;
}

const num = (v: number | string | null | undefined): number => {
  const n = v == null ? NaN : parseFloat(String(v));
  return Number.isFinite(n) ? n : 0;
};
const pieces = (r: ItemRecord) => (r.quantity == null ? 1 : num(r.quantity));

export interface ItemSummary {
  /** Pieces still owned (in-service units and lots). */
  owned: number;
  units: number;
  lots: number;
  /** Active pieces not committed to a container kit. */
  available: number;
  inMaintenance: number;
  inContainers: number;
  /** Pieces written off as missing (#185): no longer owned, shown apart. */
  missing: number;
  /** Sum of replacement value × quantity. */
  totalValue: number;
  minValue: number | null;
  maxValue: number | null;
}

/**
 * Owned, available and value for one item's records. `inContainers` is how
 * many of its pieces sit inside container kits (never free for other kits).
 */
/** `inContainers`: every piece inside container kits (shown). `activeInContainers`:
 *  the Active, not-retired ones among them, the only ones "available" loses. */
export function summarizeItem(records: readonly ItemRecord[], inContainers = 0, activeInContainers = inContainers): ItemSummary {
  let owned = 0, units = 0, lots = 0, active = 0, inMaintenance = 0, missing = 0, totalValue = 0;
  let minValue: number | null = null;
  let maxValue: number | null = null;
  for (const r of records) {
    if (r.status === 'Missing') missing += pieces(r);
    if (isRetired(r)) continue;
    const n = pieces(r);
    owned += n;
    if (recordKind(r) === 'unit') units++; else lots++;
    const status = r.status ?? 'Active';
    if (status === 'Active') active += n;
    if (status === 'Maintenance') inMaintenance += n;
    if (r.replacement_value != null && r.replacement_value !== '') {
      const v = num(r.replacement_value);
      totalValue += v * n;
      minValue = minValue == null ? v : Math.min(minValue, v);
      maxValue = maxValue == null ? v : Math.max(maxValue, v);
    }
  }
  return {
    owned, units, lots, inMaintenance, inContainers, missing, totalValue, minValue, maxValue,
    available: Math.max(0, active - activeInContainers),
  };
}

export interface ContainerPiecesInput {
  /** Kits whose tracking type is Container. */
  containerKitIds: ReadonlySet<string>;
  /** Container kits nested inside another container kit (counted through the outer one). */
  nestedContainerIds: ReadonlySet<string>;
  /** kit_flattened_cache rows: specific records, quantities multiplied through nesting. */
  unitCache: readonly { kit_id: string; asset_id: string; total_quantity: number }[];
  /** kit_flattened_item_cache rows: "N × any" lines. */
  itemCache: readonly { kit_id: string; equipment_item_id: string; total_quantity: number }[];
  /** Which item each record belongs to. */
  assetItem: ReadonlyMap<string, string>;
}

/** How many pieces of each item sit inside container kits. */
export function containerPiecesByItem(input: ContainerPiecesInput): Map<string, number> {
  const counts = new Map<string, number>();
  const add = (itemId: string | undefined, n: number) => {
    if (itemId) counts.set(itemId, (counts.get(itemId) ?? 0) + n);
  };
  const counted = (kitId: string) => input.containerKitIds.has(kitId) && !input.nestedContainerIds.has(kitId);
  for (const row of input.unitCache) if (counted(row.kit_id)) add(input.assetItem.get(row.asset_id), row.total_quantity);
  for (const row of input.itemCache) if (counted(row.kit_id)) add(row.equipment_item_id, row.total_quantity);
  return counts;
}

/** Search an item by its model, category or type, or any of its records' serial, tag or vendor. */
export function itemMatchesSearch(
  item: { manufacturer_model?: string | null; category?: string | null; type?: string | null },
  records: readonly (ItemRecord & { vendor?: string | null })[],
  query: string,
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const has = (s: string | null | undefined) => !!s && s.toLowerCase().includes(q);
  return has(item.manufacturer_model) || has(item.category) || has(item.type)
    || records.some((r) => has(r.serial_number) || has(r.tag_number) || has(r.vendor));
}

/** The average value of one piece of an item, over the pieces still owned ("any" kit lines, #184). */
export function pieceValue(records: readonly ItemRecord[]): number {
  let n = 0, total = 0;
  for (const r of records) {
    if (isRetired(r) || r.replacement_value == null || r.replacement_value === '') continue;
    n += pieces(r);
    total += num(r.replacement_value) * pieces(r);
  }
  return n ? total / n : 0;
}

/**
 * How an item (or a kit) is matched by name: trimmed, inner spaces collapsed, any case,
 * as the database's equipment_match_key (#162 Q10: model + category make an item).
 */
export function itemMatchKey(s: string | null | undefined): string {
  return (s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/** The select that reads a record's item with it (#529): category, name, type, notes and insurance class live on the item. */
export const ITEM_EMBED = 'item:equipment_items(category, manufacturer_model, type, description, insurance_class)';

/**
 * A record with its item's category, name, type and insurance class in place of its own old copies. The
 * record's own `description` (its notes, per lot) stays; the item's notes come beside it as `item_notes`.
 */
export function withItemFields<T extends Record<string, any>>(row: T): T {
  const { item, ...record } = (row ?? {}) as Record<string, any>;
  if (!item) return record as T;
  const { description: itemNotes, ...fields } = item;
  return { ...record, ...fields, item_notes: itemNotes ?? null } as T;
}

/** A kit line (or flattened row) with its unit or lot read together with its item. */
export const withAssetItem = <T extends { asset?: any }>(row: T): T =>
  (row && row.asset ? { ...row, asset: withItemFields(row.asset) } : row);

/** What an item's page says when the item no longer exists (#523). */
export const ITEM_NOT_FOUND_MESSAGE = 'This item wasn’t found. It may have been deleted.';
