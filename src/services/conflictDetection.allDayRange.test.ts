import { describe, it, expect } from 'vitest';
import { effectiveRange } from './conflictDetection.service';

// All-day gigs are stored at noon UTC on their start and end dates.
describe('effectiveRange: all-day gigs', () => {
  const la = 'America/Los_Angeles';

  it('a one-day all-day gig takes up its own local day', () => {
    const { effectiveStart, effectiveEnd } = effectiveRange('2026-10-10T12:00:00Z', '2026-10-10T12:00:00Z', la, true);
    expect(effectiveStart.toISOString()).toBe('2026-10-10T07:00:00.000Z');
    expect(effectiveEnd.toISOString()).toBe('2026-10-11T06:59:59.999Z');
  });

  it('a multi-day all-day gig takes up every day through its end date', () => {
    const { effectiveStart, effectiveEnd } = effectiveRange('2026-10-10T12:00:00Z', '2026-10-12T12:00:00Z', la, true);
    expect(effectiveStart.toISOString()).toBe('2026-10-10T07:00:00.000Z');
    // through the end of Oct 12 in Los Angeles
    expect(effectiveEnd.toISOString()).toBe('2026-10-13T06:59:59.999Z');
  });

  it('a clash on the last day of a multi-day all-day gig overlaps', () => {
    const gig = effectiveRange('2026-10-10T12:00:00Z', '2026-10-12T12:00:00Z', la, true);
    const lastDay = effectiveRange('2026-10-12T12:00:00Z', '2026-10-12T12:00:00Z', la, true);
    expect(lastDay.effectiveStart <= gig.effectiveEnd && lastDay.effectiveEnd >= gig.effectiveStart).toBe(true);
  });

  it('works without a stated all_day flag (noon UTC start and end) and in UTC', () => {
    const { effectiveEnd } = effectiveRange('2026-10-10T12:00:00Z', '2026-10-12T12:00:00Z');
    expect(effectiveEnd.toISOString()).toBe('2026-10-12T23:59:59.999Z');
  });

  it('a timed gig is unchanged', () => {
    const { effectiveStart, effectiveEnd } = effectiveRange('2026-10-11T03:00:00Z', '2026-10-12T06:00:00Z', la, false);
    expect(effectiveStart.toISOString()).toBe('2026-10-11T03:00:00.000Z');
    expect(effectiveEnd.toISOString()).toBe('2026-10-12T06:00:00.000Z');
  });
});
