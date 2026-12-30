// Which of the organization's units and lots are in a kit, and how much of a lot (E1). A kit line puts gear in a kit three ways:
// a line naming a unit or lot (asset_id); a line of a sub-kit, whose own lines are on that kit (so nesting and a case's contents
// need no special case); and "N × any" of an item (equipment_item_id), which names no record. The hidden per-gig kits are left out
// when the lines are read.
import { isRetired } from './equipmentItems';

export interface CoverageLine {
  /** A line for a unit or lot; none on an "any" line. */
  asset_id?: string | null;
  /** An "any" line: N of this item, no record named. */
  equipment_item_id?: string | null;
  quantity: number;
  kit: { id: string; name: string };
}

export interface KitRef { id: string; name: string }
export type KitCoverage = Map<string, { placed: number; kits: KitRef[] }>;

/** An item and its units and lots, for spreading its "any" lines over them. */
export interface CoverageItem {
  id: string;
  records: { id: string; quantity?: number | null; created_at?: string | null; status?: string | null; retired_on?: string | null }[];
}

const addKit = (kits: KitRef[], kit: KitRef) => { if (!kits.some((k) => k.id === kit.id)) kits.push({ id: kit.id, name: kit.name }); };

/**
 * Each record's pieces on kits. Lines that name a record are added up per record, never past what it has. An item's "any" lines
 * cover that many pieces of its pool that no record line already covers: spread over its active records oldest first (a line does
 * not say which, so this is an even, stable choice), each kit named on the records it reaches.
 */
export function buildKitCoverage(lines: readonly CoverageLine[], items: readonly CoverageItem[] = []): KitCoverage {
  const map: KitCoverage = new Map();
  const anyByItem = new Map<string, { quantity: number; kits: KitRef[] }>();
  for (const l of lines) {
    if (l.asset_id) {
      const entry = map.get(l.asset_id) ?? { placed: 0, kits: [] };
      entry.placed += Math.max(0, Number(l.quantity) || 0);
      addKit(entry.kits, l.kit);
      map.set(l.asset_id, entry);
    } else if (l.equipment_item_id) {
      const entry = anyByItem.get(l.equipment_item_id) ?? { quantity: 0, kits: [] };
      entry.quantity += Math.max(0, Number(l.quantity) || 0);
      addKit(entry.kits, l.kit);
      anyByItem.set(l.equipment_item_id, entry);
    }
  }
  for (const item of items) {
    const cover = anyByItem.get(item.id);
    if (!cover) continue;
    let remaining = cover.quantity;
    const active = item.records
      .filter((r) => !isRetired({ status: r.status ?? 'Active', retired_on: r.retired_on ?? null }))
      .sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? '') || a.id.localeCompare(b.id));
    for (const r of active) {
      if (remaining <= 0) break;
      const of = Math.max(1, Number(r.quantity ?? 1) || 1);
      const entry = map.get(r.id) ?? { placed: 0, kits: [] };
      const take = Math.min(of - Math.min(entry.placed, of), remaining);
      if (take <= 0) continue;
      entry.placed = Math.min(entry.placed, of) + take;
      remaining -= take;
      for (const kit of cover.kits) addKit(entry.kits, kit);
      map.set(r.id, entry);
    }
  }
  return map;
}

export type CoverageState = 'none' | 'partial' | 'all';

export interface RecordCoverage {
  /** Pieces on kits, never more than the record has. */
  placed: number;
  /** Pieces the record has: a unit is one, a lot its quantity. */
  of: number;
  unplaced: number;
  state: CoverageState;
  kits: KitRef[];
}

export function recordCoverage(record: { id: string; quantity?: number | null }, coverage: KitCoverage): RecordCoverage {
  const of = Math.max(1, Number(record.quantity ?? 1) || 1);
  const entry = coverage.get(record.id);
  const placed = Math.min(entry?.placed ?? 0, of);
  return { placed, of, unplaced: of - placed, state: placed <= 0 ? 'none' : placed >= of ? 'all' : 'partial', kits: entry?.kits ?? [] };
}

export type KitFilter = 'all' | 'not-in-kit' | 'in-kit';

/** "Not in a kit" includes a lot only partly placed; "in a kit" is anything with a piece on a kit. */
export function matchesKitFilter(c: RecordCoverage, filter: KitFilter): boolean {
  if (filter === 'not-in-kit') return c.state !== 'all';
  if (filter === 'in-kit') return c.state !== 'none';
  return true;
}

export function coverageLabel(c: RecordCoverage): string {
  if (c.state === 'none') return 'Not in a kit';
  if (c.state === 'partial') return `${c.placed} of ${c.of} in kits`;
  return c.kits.length === 1 ? c.kits[0].name : `${c.kits.length} kits`;
}
