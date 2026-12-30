import { isRetired } from './equipmentItems';
import { buildKitCoverage, type CoverageLine } from './kitCoverage';
import type { ItemKitLine } from '../services/equipmentItem.service';

export interface UsedKit { id: string; name: string; /** In the kit only through an "N × any" line of the item, not a line naming this unit or lot. */ any: boolean }

/**
 * The kits each unit or lot of an item is in, for the item page's Used in kits column. The same rule as the Items list's Kits column
 * (kitCoverage): a line naming a record puts it in that kit; an "N × any" line covers that many pieces of the item no record line
 * covers, spread over its active records oldest first (marked `any`: it is not tied to the record); a nested kit's own lines are on
 * that kit, so a record is listed in the kit that holds it. The hidden per-gig kits are left out. Records in no kit are absent.
 */
export function usedInKits(
  itemId: string,
  records: { id: string; quantity?: number | null; created_at?: string | null; status?: string | null; retired_on?: string | null }[],
  lines: readonly ItemKitLine[],
): Map<string, UsedKit[]> {
  const real: CoverageLine[] = lines
    .filter((l) => l.kit && !l.kit.loose && (l.asset_id || l.equipment_item_id === itemId))
    .map((l) => ({ asset_id: l.asset_id, equipment_item_id: l.asset_id ? null : l.equipment_item_id, quantity: l.quantity, kit: { id: l.kit!.id, name: l.kit!.name } }));
  const coverage = buildKitCoverage(real, [{ id: itemId, records }]);

  const named = new Map<string, Set<string>>();
  for (const l of real) {
    if (!l.asset_id) continue;
    named.set(l.asset_id, (named.get(l.asset_id) ?? new Set()).add(l.kit.id));
  }
  const out = new Map<string, UsedKit[]>();
  for (const r of records) {
    // A retired unit or lot lists nothing, even where a line names it.
    if (isRetired({ status: r.status ?? 'Active', retired_on: r.retired_on ?? null })) continue;
    const entry = coverage.get(r.id);
    if (!entry || entry.kits.length === 0) continue;
    const ids = named.get(r.id) ?? new Set<string>();
    const kits = entry.kits.map((k) => ({ id: k.id, name: k.name, any: !ids.has(k.id) }));
    // The kits that name the record first, then the ones that only count it by item.
    out.set(r.id, [...kits.filter((k) => !k.any), ...kits.filter((k) => k.any)]);
  }
  return out;
}
