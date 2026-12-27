// Stage 3: each organization on a gig can have one hidden kit for that gig's own loose items
// (kits.loose_for_gig_id). It is real gear on the gig (packing, conflicts, equipment needs include it) but never a saved
// kit: kit lists, pickers, nesting and kit counts leave it out. Every place that reads kits decides which (a guard test
// fails otherwise): filter with excludeGigLooseKits, or say `// includes gig-loose kits`.

/** What the hidden kit is called in the database. */
export const LOOSE_KIT_NAME = 'Loose items';

/** What a gig's packing list calls it (a card, not a kit). */
export const LOOSE_ITEMS_CARD = 'Loose Items';

/** How messages name it: "Loose items (<gig title>)". */
export function looseKitLabel(gigTitle?: string | null): string {
  const title = (gigTitle ?? '').trim();
  return title ? `${LOOSE_KIT_NAME} (${title})` : LOOSE_KIT_NAME;
}

export const isGigLooseKit = (kit: { loose_for_gig_id?: string | null } | null | undefined): boolean => !!kit?.loose_for_gig_id;

/**
 * Leaves the hidden kit out of a query. `embed` names an embedded kit (a read of gig_kit_assignments with `kit:kits!inner(...)`),
 * so the column is `<embed>.loose_for_gig_id`.
 */
export function excludeGigLooseKits<Q extends { is: (column: string, value: null) => Q }>(query: Q, embed?: string): Q {
  return query.is(embed ? `${embed}.loose_for_gig_id` : 'loose_for_gig_id', null);
}

/** A gig's kit assignments without the hidden kit's (a copy of a gig starts with none). */
export function withoutGigLooseAssignments<T extends { kit?: { loose_for_gig_id?: string | null } | null }>(rows: readonly T[]): T[] {
  return rows.filter((r) => !isGigLooseKit(r.kit));
}
