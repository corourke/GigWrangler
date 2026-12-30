// Which of the organization's units and lots are in a kit, and how much of a lot (E1). A record is "in a kit" through a
// line of its own on a kit (an asset_id line): a record held in a nested kit has that line on the nested kit, so nesting
// needs no special case, and "N × any" lines name no record. The hidden per-gig kits are left out when the lines are read.

export interface CoverageLine {
  asset_id: string;
  quantity: number;
  kit: { id: string; name: string };
}

export interface KitRef { id: string; name: string }
export type KitCoverage = Map<string, { placed: number; kits: KitRef[] }>;

/** Each record's pieces on kits, added up across its lines, with each kit named once. */
export function buildKitCoverage(lines: readonly CoverageLine[]): KitCoverage {
  const map: KitCoverage = new Map();
  for (const l of lines) {
    const entry = map.get(l.asset_id) ?? { placed: 0, kits: [] };
    entry.placed += Math.max(0, Number(l.quantity) || 0);
    if (!entry.kits.some((k) => k.id === l.kit.id)) entry.kits.push({ id: l.kit.id, name: l.kit.name });
    map.set(l.asset_id, entry);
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
