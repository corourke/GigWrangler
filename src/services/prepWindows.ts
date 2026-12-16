import { effectiveRange } from '../utils/effectiveRange';
import { prepWindowsOutsideGig, type PrepEntry, type PrepGig } from '../utils/prepCalendarItems';

/**
 * Prep windows in the conflict and availability checks (#503, part 2b): a gig takes up its start-to-end
 * span plus the parts of its Prep entries outside that span. All of it reserves the whole gig (its kits
 * and its people). A gig with no Prep entries has one window, its span, and every check behaves as before.
 */

export const WARNING_BUFFER_MS = 4 * 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;

export interface GigWindow {
  start: Date;
  end: Date;
  /** A Prep window outside the gig's own span. */
  prep: boolean;
}

export function rangesOverlap(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart <= bEnd && aEnd >= bStart;
}

export function classifyOverlap(currentStart: Date, currentEnd: Date, gigStart: Date, gigEnd: Date): 'conflict' | 'warning' | null {
  if (rangesOverlap(currentStart, currentEnd, gigStart, gigEnd)) return 'conflict';
  const warningStart = new Date(currentStart.getTime() - WARNING_BUFFER_MS);
  const warningEnd = new Date(currentEnd.getTime() + WARNING_BUFFER_MS);
  if (rangesOverlap(warningStart, warningEnd, gigStart, gigEnd)) return 'warning';
  return null;
}

export function widenedQueryRange(effectiveStart: Date, effectiveEnd: Date) {
  return {
    queryStart: new Date(effectiveStart.getTime() - WARNING_BUFFER_MS - DAY_MS).toISOString(),
    queryEnd: new Date(effectiveEnd.getTime() + WARNING_BUFFER_MS + DAY_MS).toISOString(),
  };
}

interface WindowGig {
  id: string;
  start: string;
  end: string;
  timezone?: string | null;
  all_day?: boolean | null;
}

/** The gig's span first, then the parts of its Prep entries outside it (never overlapping each other). */
export function gigWindows(gig: WindowGig, prepEntries: readonly PrepEntry[]): GigWindow[] {
  const { effectiveStart, effectiveEnd } = effectiveRange(gig.start, gig.end, gig.timezone ?? undefined, gig.all_day);
  const main: GigWindow = { start: effectiveStart, end: effectiveEnd, prep: false };
  if (prepEntries.length === 0) return [main];
  const outside = prepWindowsOutsideGig({ ...gig, title: '' } as PrepGig, prepEntries);
  return [main, ...outside.map((w) => ({ ...w, prep: true }))];
}

export interface Clash {
  level: 'conflict' | 'warning';
  current: GigWindow;
  other: GigWindow;
}

/** The strongest way two gigs' windows meet: a conflict beats a warning, and a clash on the spans beats one through Prep. */
export function bestClash(current: readonly GigWindow[], other: readonly GigWindow[]): Clash | null {
  let best: (Clash & { score: number }) | null = null;
  for (const c of current) {
    for (const o of other) {
      const level = classifyOverlap(c.start, c.end, o.start, o.end);
      if (!level) continue;
      const score = (level === 'conflict' ? 10 : 0) - (c.prep ? 1 : 0) - (o.prep ? 1 : 0);
      if (!best || score > best.score) best = { level, current: c, other: o, score };
    }
  }
  return best ? { level: best.level, current: best.current, other: best.other } : null;
}

/** Which side(s) of a clash are Prep windows, with their times, for labelling it; undefined when neither is. */
export function prepInfo(clash: Clash): { this_gig?: { start: string; end: string }; other_gig?: { start: string; end: string } } | undefined {
  if (!clash.current.prep && !clash.other.prep) return undefined;
  const iso = (w: GigWindow) => ({ start: w.start.toISOString(), end: w.end.toISOString() });
  return {
    ...(clash.current.prep ? { this_gig: iso(clash.current) } : {}),
    ...(clash.other.prep ? { other_gig: iso(clash.other) } : {}),
  };
}

export interface PrepContext {
  /** The checked gig's windows (its span first). */
  currentWindows: GigWindow[];
  /** The range other gigs are looked up in, wide enough for all of the checked gig's windows. */
  queryStart: string;
  queryEnd: string;
  windowsOf(gig: WindowGig): GigWindow[];
  /** Other gigs that have Prep entries in the range and aren't among `knownIds`. */
  extraGigIds(knownIds: readonly string[]): string[];
}

const PREP_COLUMNS = 'id, gig_id, activity_type, start_time, end_time';

/**
 * Reads what the checks need for Prep windows: the checked gig's own Prep entries, then (one more read)
 * every other gig's Prep entries around the range. A failed read means no Prep windows: the checks run
 * as they did before.
 */
export async function loadPrepContext(
  supabase: any,
  current: { id: string; start: string; end: string; timezone?: string | null; allDay?: boolean | null },
): Promise<PrepContext> {
  const currentGig: WindowGig = { id: current.id, start: current.start, end: current.end, timezone: current.timezone, all_day: current.allDay };
  let currentEntries: PrepEntry[] = [];
  try {
    const { data, error } = await supabase.from('gig_schedule_entries').select(PREP_COLUMNS).eq('gig_id', current.id).eq('entry_type', 'prep');
    if (error) throw error;
    currentEntries = (data ?? []) as PrepEntry[];
  } catch (err) {
    console.error('Error reading Prep entries:', err);
  }
  const currentWindows = gigWindows(currentGig, currentEntries);
  const first = currentWindows.reduce((a, w) => (w.start < a ? w.start : a), currentWindows[0].start);
  const last = currentWindows.reduce((a, w) => (w.end > a ? w.end : a), currentWindows[0].end);
  const { queryStart, queryEnd } = widenedQueryRange(first, last);

  // Prep entries are hours long, so one starting a day before the range can't reach into it.
  const prepByGig = new Map<string, PrepEntry[]>();
  try {
    const { data, error } = await supabase
      .from('gig_schedule_entries')
      .select(PREP_COLUMNS)
      .eq('entry_type', 'prep')
      .neq('gig_id', current.id)
      .gte('start_time', new Date(new Date(queryStart).getTime() - DAY_MS).toISOString())
      .lte('start_time', queryEnd);
    if (error) throw error;
    for (const e of (data ?? []) as PrepEntry[]) {
      const list = prepByGig.get(e.gig_id) ?? [];
      list.push(e);
      prepByGig.set(e.gig_id, list);
    }
  } catch (err) {
    console.error('Error reading Prep entries:', err);
  }

  return {
    currentWindows,
    queryStart,
    queryEnd,
    windowsOf: (gig) => gigWindows(gig, prepByGig.get(gig.id) ?? []),
    extraGigIds: (knownIds) => {
      const known = new Set(knownIds);
      return [...prepByGig.keys()].filter((id) => !known.has(id));
    },
  };
}

/** The gigs already found plus the gigs only their Prep entries bring in, read with the same select and filters. */
export async function withPrepGigs(
  supabase: any,
  base: readonly any[],
  ctx: PrepContext,
  select: string,
  refine: (q: any) => any,
): Promise<any[]> {
  const ids = ctx.extraGigIds(base.map((g) => g.id));
  if (ids.length === 0) return [...base];
  try {
    const { data, error } = await refine(supabase.from('gigs').select(select).in('id', ids));
    if (error) throw error;
    const have = new Set(base.map((g) => g.id));
    return [...base, ...((data ?? []) as any[]).filter((g) => !have.has(g.id))];
  } catch (err) {
    console.error('Error reading gigs with Prep entries:', err);
    return [...base];
  }
}
