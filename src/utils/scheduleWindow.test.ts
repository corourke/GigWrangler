import { describe, it, expect } from 'vitest';
import { widenGigToSchedule } from './scheduleWindow';

const gig = { start: '2026-07-12T19:00:00.000Z', end: '2026-07-13T04:00:00.000Z' }; // noon–9 PM PDT

describe('widenGigToSchedule (#12)', () => {
  it('leaves the gig alone when the schedule fits inside it', () => {
    expect(widenGigToSchedule(gig, [{ start_time: '2026-07-12T22:00:00.000Z', end_time: '2026-07-13T01:00:00.000Z' }], false)).toBeNull();
  });

  it('moves the end out to the last item end (or start, when it has no end)', () => {
    expect(widenGigToSchedule(gig, [{ start_time: '2026-07-13T06:30:00.000Z', end_time: null }], false))
      .toEqual({ start: gig.start, end: '2026-07-13T06:30:00.000Z' });
    expect(widenGigToSchedule(gig, [{ start_time: '2026-07-13T03:00:00.000Z', end_time: '2026-07-13T05:00:00.000Z' }], false))
      .toEqual({ start: gig.start, end: '2026-07-13T05:00:00.000Z' });
  });

  it('moves the start back to the earliest item', () => {
    expect(widenGigToSchedule(gig, [{ start_time: '2026-07-12T17:00:00.000Z', end_time: null }], false))
      .toEqual({ start: '2026-07-12T17:00:00.000Z', end: gig.end });
  });

  it('widens both ends at once', () => {
    expect(widenGigToSchedule(gig, [
      { start_time: '2026-07-12T16:00:00.000Z', end_time: null },
      { start_time: '2026-07-13T06:00:00.000Z', end_time: '2026-07-13T07:00:00.000Z' },
    ], false)).toEqual({ start: '2026-07-12T16:00:00.000Z', end: '2026-07-13T07:00:00.000Z' });
  });

  it('never changes an all-day gig', () => {
    expect(widenGigToSchedule(gig, [{ start_time: '2026-07-14T06:30:00.000Z', end_time: null }], true)).toBeNull();
  });

  it('ignores items without a time and invalid dates', () => {
    expect(widenGigToSchedule(gig, [{ start_time: '', end_time: null }, { start_time: 'nope', end_time: null }], false)).toBeNull();
  });
});

// Typed entries: only the type decides, and Prep never stretches the gig.
describe('widenGigToSchedule: entry types', () => {
  const before = { start_time: '2026-07-12T10:00:00.000Z', end_time: '2026-07-12T11:00:00.000Z' };
  const after = { start_time: '2026-07-13T06:00:00.000Z', end_time: '2026-07-13T07:00:00.000Z' };

  it('a Prep entry outside the span leaves the gig\'s start and end alone', () => {
    expect(widenGigToSchedule(gig, [{ ...before, entry_type: 'prep' }], false)).toBeNull();
    expect(widenGigToSchedule(gig, [{ ...after, entry_type: 'prep' }], false)).toBeNull();
  });

  it('a Load-in outside the span still extends it', () => {
    expect(widenGigToSchedule(gig, [{ ...before, entry_type: 'load_in' }], false)).toEqual({ start: before.start_time, end: gig.end });
  });

  it('every other type extends, as before', () => {
    for (const entry_type of ['travel', 'soundcheck', 'show', 'load_out', 'other']) {
      expect(widenGigToSchedule(gig, [{ ...after, entry_type }], false), entry_type).toEqual({ start: gig.start, end: after.end_time });
    }
  });

  it('an entry with no type (as saved before types) extends, as before', () => {
    expect(widenGigToSchedule(gig, [after], false)).toEqual({ start: gig.start, end: after.end_time });
  });

  it('a Prep entry does not stop other entries from extending the gig', () => {
    expect(widenGigToSchedule(gig, [{ ...before, entry_type: 'prep' }, { ...after, entry_type: 'show' }], false))
      .toEqual({ start: gig.start, end: after.end_time });
  });

  it('an all-day gig is still never changed', () => {
    expect(widenGigToSchedule(gig, [{ ...after, entry_type: 'load_in' }], true)).toBeNull();
  });
});

