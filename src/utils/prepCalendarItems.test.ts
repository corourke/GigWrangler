import { describe, it, expect } from 'vitest';
import { prepCalendarItems, prepWindowsOutsideGig } from './prepCalendarItems';

const gig = { id: 'g1', title: 'Spring Show', start: '2026-07-12T19:00:00.000Z', end: '2026-07-13T04:00:00.000Z', timezone: 'America/New_York', all_day: false };
const prep = (id: string, over: Record<string, unknown> = {}) => ({
  id, gig_id: 'g1', activity_type: 'Equipment check', start_time: '2026-07-10T14:00:00.000Z', end_time: '2026-07-10T16:00:00.000Z', ...over,
});

describe('prepCalendarItems (#503)', () => {
  it('makes an item for a Prep entry outside the gig\'s span, labelled gig name and entry name', () => {
    const [item] = prepCalendarItems([gig], [prep('p1')]);
    expect(item).toMatchObject({ id: 'prep-p1', gigId: 'g1', title: 'Spring Show · Equipment check' });
    expect(item.start.toISOString()).toBe('2026-07-10T14:00:00.000Z');
    expect(item.end.toISOString()).toBe('2026-07-10T16:00:00.000Z');
  });

  it('shows nothing for a Prep entry inside the span (the gig bar already covers it)', () => {
    expect(prepCalendarItems([gig], [prep('in', { start_time: '2026-07-12T20:00:00.000Z', end_time: '2026-07-12T21:00:00.000Z' })])).toEqual([]);
  });

  it('shows the part-outside Prep entry (one that starts before the gig and runs into it)', () => {
    const items = prepCalendarItems([gig], [prep('edge', { start_time: '2026-07-12T17:00:00.000Z', end_time: '2026-07-12T20:00:00.000Z' })]);
    expect(items).toHaveLength(1);
  });

  it('gives an entry with no end a one-hour item, and skips entries of gigs not listed', () => {
    const [item] = prepCalendarItems([gig], [prep('open', { end_time: null }), prep('other', { gig_id: 'nope' })]);
    expect(item.end.getTime() - item.start.getTime()).toBe(3_600_000);
    expect(prepCalendarItems([gig], [prep('other', { gig_id: 'nope' })])).toEqual([]);
  });

  it('for an all-day gig, the span is its days: a Prep entry on another day shows, one on its days does not', () => {
    const allDay = { ...gig, all_day: true, start: '2026-07-12T12:00:00.000Z', end: '2026-07-13T12:00:00.000Z' };
    expect(prepCalendarItems([allDay], [prep('a', { start_time: '2026-07-13T15:00:00.000Z', end_time: '2026-07-13T16:00:00.000Z' })])).toEqual([]);
    expect(prepCalendarItems([allDay], [prep('b')])).toHaveLength(1);
  });
});

describe('prepWindowsOutsideGig (#503)', () => {
  it('lists the Prep windows outside the span, merging ones that overlap each other', () => {
    const windows = prepWindowsOutsideGig(gig, [
      prep('p1'),
      prep('p2', { start_time: '2026-07-10T15:00:00.000Z', end_time: '2026-07-10T18:00:00.000Z' }),
      prep('in', { start_time: '2026-07-12T20:00:00.000Z', end_time: '2026-07-12T21:00:00.000Z' }),
    ]);
    expect(windows.map((w) => [w.start.toISOString(), w.end.toISOString()])).toEqual([['2026-07-10T14:00:00.000Z', '2026-07-10T18:00:00.000Z']]);
  });
});
