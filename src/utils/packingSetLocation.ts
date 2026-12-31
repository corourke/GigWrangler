import type { EquipmentLine, PackingListRow } from '../services/inventoryManagement.service';

type GigRef = { id: string; title: string | null };

/**
 * Why a packing row can't be set yet; null when it can. An "Any" line is set only for the units and lots packed for it: with none
 * packed, the hint depends on whether they were packed here and returned (#624) or never packed.
 */
export function rowBlockedReason(row: PackingListRow): string | null {
  if (row.kind !== 'any' || (row.packed_units?.length ?? 0) > 0) return null;
  return (row.returned ?? 0) > 0 ? 'Already returned; nothing is packed to set a location on' : 'Scan or count these on the phone first';
}

/**
 * A packing-list row as the lines to set the status and location of, at the pieces each has at the gig (E2): a unit or lot at the
 * kit it is packed under, a case as itself, an "Any" line as the records packed for it. Never-scanned rows are settable: they have no status yet.
 */
export function rowLines(row: PackingListRow, gig: GigRef): EquipmentLine[] {
  const common = { gig_id: gig.id, gig_title: gig.title, kit_id: row.kit_id || null, kit_name: row.kit_name ?? null, is_container: row.is_container };
  if (row.kind === 'any') {
    return (row.packed_units ?? []).map((u) => ({
      ...common, asset_id: u.asset_id, name: row.asset_name ?? 'Item', tag_number: u.tag_number ?? null,
      quantity: Math.max(1, Number(u.quantity ?? 1) || 1), lot_of: null, status: u.status ?? null, location: u.location ?? null,
    }));
  }
  return [{
    ...common, asset_id: row.asset_id ?? null, name: row.asset_name ?? row.kit_name ?? 'Item', tag_number: row.tag_number ?? null,
    quantity: Math.max(1, Number(row.quantity ?? 1) || 1), lot_of: row.lot_of ?? null, status: row.status ?? null, location: row.location ?? null,
  }];
}

/** Every line of some rows, each record at each kit once. */
function linesOf(rows: PackingListRow[], gig: GigRef): EquipmentLine[] {
  const seen = new Set<string>();
  const out: EquipmentLine[] = [];
  for (const row of rows) {
    for (const line of rowLines(row, gig)) {
      const key = `${line.kit_id ?? ''}|${line.asset_id ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(line);
    }
  }
  return out;
}

/** The lines of one kit on the list: the rows packed under it. */
export const groupLines = (rows: PackingListRow[], groupKitId: string, gig: GigRef): EquipmentLine[] =>
  linesOf(rows.filter((r) => r.group_kit_id === groupKitId), gig);

/** The lines of the whole list. */
export const allLines = (rows: PackingListRow[], gig: GigRef): EquipmentLine[] => linesOf(rows, gig);
