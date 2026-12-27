import { includedKits, type KitLinks } from './kitNesting';

// Stage 3 part 3b: what is worth a second look when a kit, or a unit or lot, is added to a gig's plan. Warnings only: the
// person is asked, never stopped.

interface Ref { id: string; name: string }
interface Contents { assetIds: ReadonlySet<string>; assetLabels: ReadonlyMap<string, string> }

/**
 * Adding a kit: it is already inside a planned kit (at any depth), it includes a planned kit, or it shares a specific unit
 * or lot with one. A planned kit already reported as nested isn't also reported for what the nesting shares.
 */
export function kitAdditionWarnings({ kit, planned, links, summaries }: {
  kit: Ref; planned: readonly Ref[]; links: KitLinks; summaries: ReadonlyMap<string, Contents>;
}): string[] {
  const others = planned.filter((p) => p.id !== kit.id);
  const out = new Set<string>();
  const reported = new Set<string>();
  const inside = new Set(includedKits(kit.id, links).map((k) => k.id));
  for (const p of others) {
    if (includedKits(p.id, links).some((k) => k.id === kit.id)) {
      out.add(`${kit.name} is already inside ${p.name} on this gig.`);
      reported.add(p.id);
    } else if (inside.has(p.id)) {
      out.add(`${kit.name} includes ${p.name}, which is also on this gig.`);
      reported.add(p.id);
    }
  }
  const mine = summaries.get(kit.id);
  if (mine) {
    for (const p of others) {
      if (reported.has(p.id)) continue;
      const theirs = summaries.get(p.id);
      if (!theirs) continue;
      for (const id of mine.assetIds) {
        if (!theirs.assetIds.has(id)) continue;
        out.add(`${theirs.assetLabels.get(id) ?? mine.assetLabels.get(id) ?? 'An item'} is already in ${p.name} on this gig.`);
      }
    }
  }
  return [...out];
}

/** Adding a unit or lot to the gig's loose items when a planned kit already holds it. */
export function recordAdditionWarnings({ record, planned, summaries }: {
  record: Ref; planned: readonly Ref[]; summaries: ReadonlyMap<string, Contents>;
}): string[] {
  return planned.filter((p) => summaries.get(p.id)?.assetIds.has(record.id)).map((p) => `${record.name} is already in ${p.name} on this gig.`);
}
