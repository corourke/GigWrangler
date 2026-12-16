import { describe, it, expect } from 'vitest';
import { gigWindows, bestClash, prepInfo, loadPrepContext, type GigWindow } from './prepWindows';

const gig = { id: 'g1', title: 'Show', start: '2026-07-12T19:00:00.000Z', end: '2026-07-13T04:00:00.000Z', timezone: 'America/New_York', all_day: false };
const entry = (id: string, start: string, end: string | null, gig_id = 'g1') => ({ id, gig_id, entry_type: 'prep', activity_type: 'Equipment check', start_time: start, end_time: end });
const win = (s: string, e: string, prep = false): GigWindow => ({ start: new Date(s), end: new Date(e), prep });

describe('gigWindows (#503)', () => {
  it('is just the gig\'s span when there are no Prep entries (nothing changes for such a gig)', () => {
    const w = gigWindows(gig, []);
    expect(w).toHaveLength(1);
    expect(w[0].prep).toBe(false);
    expect(w[0].start.toISOString()).toBe(gig.start);
    expect(w[0].end.toISOString()).toBe(gig.end);
  });

  it('adds each Prep window outside the span, after the span, and not one inside it', () => {
    const w = gigWindows(gig, [
      entry('a', '2026-07-10T14:00:00.000Z', '2026-07-10T16:00:00.000Z'),
      entry('in', '2026-07-12T20:00:00.000Z', '2026-07-12T21:00:00.000Z'),
    ]);
    expect(w.map((x) => [x.prep, x.start.toISOString()])).toEqual([[false, gig.start], [true, '2026-07-10T14:00:00.000Z']]);
  });
});

describe('bestClash (#503)', () => {
  it('finds nothing when no windows are near each other', () => {
    expect(bestClash([win('2026-07-12T10:00:00Z', '2026-07-12T12:00:00Z')], [win('2026-07-14T10:00:00Z', '2026-07-14T12:00:00Z')])).toBeNull();
  });

  it('is a conflict when spans overlap, not marked as Prep', () => {
    const c = bestClash([win('2026-07-12T10:00:00Z', '2026-07-12T14:00:00Z')], [win('2026-07-12T13:00:00Z', '2026-07-12T18:00:00Z')])!;
    expect(c.level).toBe('conflict');
    expect(prepInfo(c)).toBeUndefined();
  });

  it('is a warning within the four-hour buffer', () => {
    const c = bestClash([win('2026-07-12T10:00:00Z', '2026-07-12T12:00:00Z')], [win('2026-07-12T15:00:00Z', '2026-07-12T18:00:00Z')])!;
    expect(c.level).toBe('warning');
  });

  it('reports a clash that exists only through the other gig\'s Prep window, with that window', () => {
    const c = bestClash(
      [win('2026-07-10T14:00:00Z', '2026-07-10T18:00:00Z')],
      [win('2026-07-12T19:00:00Z', '2026-07-13T04:00:00Z'), win('2026-07-10T15:00:00Z', '2026-07-10T17:00:00Z', true)],
    )!;
    expect(c.level).toBe('conflict');
    expect(prepInfo(c)).toEqual({ other_gig: { start: '2026-07-10T15:00:00.000Z', end: '2026-07-10T17:00:00.000Z' } });
  });

  it('reports a clash through this gig\'s own Prep window', () => {
    const c = bestClash(
      [win('2026-07-12T19:00:00Z', '2026-07-13T04:00:00Z'), win('2026-07-10T14:00:00Z', '2026-07-10T16:00:00Z', true)],
      [win('2026-07-10T15:00:00Z', '2026-07-10T20:00:00Z')],
    )!;
    expect(prepInfo(c)).toEqual({ this_gig: { start: '2026-07-10T14:00:00.000Z', end: '2026-07-10T16:00:00.000Z' } });
  });

  it('prefers a conflict to a warning, and a main-span clash to a Prep one', () => {
    const c = bestClash(
      [win('2026-07-12T10:00:00Z', '2026-07-12T14:00:00Z'), win('2026-07-10T10:00:00Z', '2026-07-10T12:00:00Z', true)],
      [win('2026-07-12T13:00:00Z', '2026-07-12T18:00:00Z'), win('2026-07-10T11:00:00Z', '2026-07-10T13:00:00Z', true)],
    )!;
    expect(c.level).toBe('conflict');
    expect(prepInfo(c)).toBeUndefined();
  });
});

describe('loadPrepContext (#503)', () => {
  const fakeDb = (rows: any[], seen: string[] = []) => ({
    from: (table: string) => {
      seen.push(table);
      let out = rows;
      const q: any = {
        select: () => q,
        eq: (c: string, v: any) => { out = out.filter((r) => r[c] === v); return q; },
        neq: (c: string, v: any) => { out = out.filter((r) => r[c] !== v); return q; },
        gte: (c: string, v: any) => { out = out.filter((r) => r[c] >= v); return q; },
        lte: (c: string, v: any) => { out = out.filter((r) => r[c] <= v); return q; },
        in: (c: string, v: any[]) => { out = out.filter((r) => v.includes(r[c])); return q; },
        then: (res: any, rej: any) => Promise.resolve({ data: out, error: null }).then(res, rej),
      };
      return q;
    },
  });
  const current = { id: 'g1', start: gig.start, end: gig.end, timezone: 'America/New_York', allDay: false };

  it('with no Prep entries anywhere: one window, the same query range as before, no extra gigs', async () => {
    const ctx = await loadPrepContext(fakeDb([]), current);
    expect(ctx.currentWindows).toHaveLength(1);
    expect(ctx.extraGigIds([])).toEqual([]);
    expect(ctx.windowsOf({ ...gig, id: 'other' })).toHaveLength(1);
  });

  it('widens the range to this gig\'s own Prep window, and finds other gigs that have Prep entries there', async () => {
    const db = fakeDb([
      entry('mine', '2026-07-01T14:00:00.000Z', '2026-07-01T16:00:00.000Z'),
      entry('theirs', '2026-07-01T15:00:00.000Z', '2026-07-01T17:00:00.000Z', 'g2'),
      entry('far', '2026-09-01T15:00:00.000Z', '2026-09-01T17:00:00.000Z', 'g3'),
    ]);
    const ctx = await loadPrepContext(db, current);
    expect(ctx.currentWindows.map((w) => w.prep)).toEqual([false, true]);
    expect(new Date(ctx.queryStart).getTime()).toBeLessThan(new Date('2026-07-01T14:00:00.000Z').getTime());
    expect(ctx.extraGigIds(['g9'])).toEqual(['g2']);
    expect(ctx.extraGigIds(['g2'])).toEqual([]);
  });

  it('a failed read leaves the checks as they are (no Prep windows)', async () => {
    const db = { from: () => { throw new Error('down'); } };
    const ctx = await loadPrepContext(db as any, current);
    expect(ctx.currentWindows).toHaveLength(1);
    expect(ctx.extraGigIds([])).toEqual([]);
  });
});
