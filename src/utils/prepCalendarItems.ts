import { effectiveRange } from './effectiveRange';

/** The parts of a gig these helpers read. */
export interface PrepGig {
  id: string;
  title: string;
  start: string;
  end: string;
  timezone?: string | null;
  all_day?: boolean | null;
}

/** A Prep schedule entry (entry_type 'prep'). */
export interface PrepEntry {
  id: string;
  gig_id: string;
  activity_type: string;
  start_time: string;
  end_time?: string | null;
}

export interface PrepCalendarItem {
  id: string;
  gigId: string;
  /** "{gig name} · {entry name}" */
  title: string;
  entryName: string;
  start: Date;
  end: Date;
}

const HOUR_MS = 3_600_000;

const entryRange = (e: PrepEntry) => {
  const start = new Date(e.start_time);
  const end = e.end_time && new Date(e.end_time) > start ? new Date(e.end_time) : new Date(start.getTime() + HOUR_MS);
  return { start, end };
};

const gigRange = (g: PrepGig) => {
  const { effectiveStart, effectiveEnd } = effectiveRange(g.start, g.end, g.timezone ?? undefined, g.all_day);
  return { start: effectiveStart, end: effectiveEnd };
};

/**
 * Calendar items for Prep entries (#503): each Prep entry that reaches outside its gig's span is a
 * separate item on its own day(s), labelled "gig name · entry name". One entirely inside the span
 * is not shown: the gig's bar already covers it.
 */
export function prepCalendarItems(gigs: readonly PrepGig[], entries: readonly PrepEntry[]): PrepCalendarItem[] {
  const byId = new Map(gigs.map((g) => [g.id, g]));
  const items: PrepCalendarItem[] = [];
  for (const e of entries) {
    const gig = byId.get(e.gig_id);
    if (!gig) continue;
    const { start, end } = entryRange(e);
    const span = gigRange(gig);
    if (start >= span.start && end <= span.end) continue;
    items.push({ id: `prep-${e.id}`, gigId: gig.id, title: `${gig.title} · ${e.activity_type}`, entryName: e.activity_type, start, end });
  }
  return items;
}

/**
 * The time ranges outside the gig's span that its Prep entries take up (#503): the parts before the
 * gig's start and after its end, overlapping ones merged, so a gig's ranges never overlap each other
 * or its own span.
 */
export function prepWindowsOutsideGig(gig: PrepGig, entries: readonly PrepEntry[]): { start: Date; end: Date }[] {
  const span = gigRange(gig);
  const parts: { start: Date; end: Date }[] = [];
  for (const e of entries) {
    const { start, end } = entryRange(e);
    if (start < span.start) parts.push({ start, end: end < span.start ? end : span.start });
    if (end > span.end) parts.push({ start: start > span.end ? start : span.end, end });
  }
  parts.sort((a, b) => a.start.getTime() - b.start.getTime());
  const merged: { start: Date; end: Date }[] = [];
  for (const p of parts) {
    const last = merged[merged.length - 1];
    if (last && p.start <= last.end) {
      if (p.end > last.end) last.end = p.end;
    } else {
      merged.push({ start: p.start, end: p.end });
    }
  }
  return merged;
}
