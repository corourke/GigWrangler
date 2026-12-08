/**
 * Which gigs Previous and Next go to from a gig page (#477): the gigs either side of this one in
 * the list it was opened from, or, with no such list, in date order across all the organization's
 * gigs.
 */
export interface NavGig {
  id: string;
  title: string;
  start: string;
}

export interface GigStep {
  id: string;
  title: string;
}

export interface GigNeighbours {
  /** `list`: stepping through the list as last seen. `date`: through all the gigs by date. */
  mode: 'list' | 'date';
  prev: GigStep | null;
  next: GigStep | null;
  /** Where this gig is in the list (1-based). Only when stepping through a list. */
  position?: { index: number; total: number };
}

const step = (g: NavGig): GigStep => ({ id: g.id, title: g.title });
const time = (g: NavGig) => new Date(g.start).getTime() || 0;

/**
 * @param listIds the order of the list this gig was opened from, or null when there is none
 * @param gigs the organization's gigs (for titles, for dropping gigs that no longer exist, and for date order)
 * @returns null when there is nothing to step through
 */
export function gigNeighbours(listIds: readonly string[] | null, gigs: readonly NavGig[], gigId: string): GigNeighbours | null {
  const byId = new Map(gigs.map((g) => [g.id, g]));

  if (listIds) {
    const ids = listIds.filter((id) => byId.has(id));
    const at = ids.indexOf(gigId);
    if (at !== -1) {
      if (ids.length < 2) return null;
      return {
        mode: 'list',
        prev: at > 0 ? step(byId.get(ids[at - 1])!) : null,
        next: at < ids.length - 1 ? step(byId.get(ids[at + 1])!) : null,
        position: { index: at + 1, total: ids.length },
      };
    }
  }

  // No list to follow (or this gig is not in it): all the gigs by start, earliest first.
  const sorted = [...gigs].sort((a, b) => time(a) - time(b) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  const at = sorted.findIndex((g) => g.id === gigId);
  if (at === -1 || sorted.length < 2) return null;
  return {
    mode: 'date',
    prev: at > 0 ? step(sorted[at - 1]) : null,
    next: at < sorted.length - 1 ? step(sorted[at + 1]) : null,
  };
}
