/**
 * Nested kits on a gig (#494): which kits an assigned kit pulls in, at any depth. Pure, and safe
 * on a cycle (the database refuses them, but the page must never loop) and on very deep nesting.
 */

/** Parent kit id -> the kit ids it directly includes. */
export type KitLinks = ReadonlyMap<string, readonly string[]>;

/** Nested kits are followed this many levels deep at most (as the equipment counting does). */
export const MAX_NEST_DEPTH = 12;

export interface IncludedKit {
  id: string;
  /** 1 for a kit the assigned kit holds itself. */
  depth: number;
  parentId: string;
}

export function buildKitLinks(rows: readonly { kit_id: string; child_kit_id: string | null }[]): KitLinks {
  const out = new Map<string, string[]>();
  for (const r of rows) {
    if (!r.child_kit_id) continue;
    const list = out.get(r.kit_id) ?? [];
    list.push(r.child_kit_id);
    out.set(r.kit_id, list);
  }
  return out;
}

/** The kits `kitId` pulls in, parents before their children, each kit once, never `kitId` itself. */
export function includedKits(kitId: string, links: KitLinks): IncludedKit[] {
  const out: IncludedKit[] = [];
  const seen = new Set<string>([kitId]);
  const walk = (parent: string, depth: number) => {
    if (depth > MAX_NEST_DEPTH) return;
    for (const child of links.get(parent) ?? []) {
      if (seen.has(child)) continue;
      seen.add(child);
      out.push({ id: child, depth, parentId: parent });
      walk(child, depth + 1);
    }
  };
  walk(kitId, 1);
  return out;
}

/** For each kit pulled in by an assigned kit: which assigned kits pull it in. */
export function includedVia(assignedIds: readonly string[], links: KitLinks): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const assigned of assignedIds) {
    for (const { id } of includedKits(assigned, links)) {
      if (id === assigned) continue;
      const list = out.get(id) ?? [];
      if (!list.includes(assigned)) list.push(assigned);
      out.set(id, list);
    }
  }
  return out;
}

/** The kits already assigned directly that adding `newKitId` would include (so are now redundant). */
export function redundantDirects(newKitId: string, assignedIds: readonly string[], links: KitLinks): string[] {
  const inside = new Set(includedKits(newKitId, links).map((k) => k.id));
  return assignedIds.filter((id) => id !== newKitId && inside.has(id));
}
