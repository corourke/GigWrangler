import { describe, it, expect, afterEach, vi } from 'vitest';
import { addDays, subDays } from 'date-fns';
import {
  applyDateFilter,
  DATE_FILTER_FUTURE,
  DATE_FILTER_PAST,
  FUTURE_FILTER_LABEL,
  PAST_FILTER_LABEL,
} from './gigDateFilter';

const NOW = new Date('2026-12-08T18:00:00Z');
const gig = (start: Date) => ({ start: start.toISOString() });

afterEach(() => vi.useRealTimers());

// Plan #477 (Cameron 12-08): two new entries, +90d and -90d, in the existing style.
describe('the 90-day date entries (#477)', () => {
  it('are labelled in the existing short style', () => {
    expect(FUTURE_FILTER_LABEL['future-90']).toBe('+90d');
    expect(PAST_FILTER_LABEL['past-90']).toBe('-90d');
  });

  it('sit after the 30-day entry and before All', () => {
    expect(DATE_FILTER_FUTURE.map((o) => o.key)).toEqual(['future-7', 'future-14', 'future-30', 'future-90', 'future-all']);
    expect(DATE_FILTER_PAST.map((o) => o.key)).toEqual(['past-7', 'past-14', 'past-30', 'past-90', 'past-all']);
    expect(DATE_FILTER_FUTURE.find((o) => o.key === 'future-90')?.label).toBe('+90d');
    expect(DATE_FILTER_PAST.find((o) => o.key === 'past-90')?.label).toBe('-90d');
  });

  it('+90d keeps gigs from now up to 90 days ahead, and nothing else', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const inside = gig(addDays(NOW, 89));
    const edge = gig(addDays(NOW, 90));
    const justOutside = gig(new Date(addDays(NOW, 90).getTime() + 60_000));
    const past = gig(subDays(NOW, 1));
    const gigs = [past, inside, edge, justOutside];
    expect(applyDateFilter(gigs, 'future-90', 'none')).toEqual([inside, edge]);
  });

  it('-90d keeps gigs from 90 days ago up to now, and nothing else', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const inside = gig(subDays(NOW, 89));
    const edge = gig(subDays(NOW, 90));
    const justOutside = gig(new Date(subDays(NOW, 90).getTime() - 60_000));
    const upcoming = gig(addDays(NOW, 1));
    const gigs = [justOutside, edge, inside, upcoming];
    expect(applyDateFilter(gigs, 'none', 'past-90')).toEqual([edge, inside]);
  });

  it('together they keep the 90 days either side of now', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const gigs = [gig(subDays(NOW, 91)), gig(subDays(NOW, 40)), gig(addDays(NOW, 40)), gig(addDays(NOW, 91))];
    expect(applyDateFilter(gigs, 'future-90', 'past-90')).toEqual([gigs[1], gigs[2]]);
  });

  it('leave the other entries as they were', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const gigs = [gig(subDays(NOW, 60)), gig(addDays(NOW, 60))];
    expect(applyDateFilter(gigs, 'future-30', 'none')).toEqual([]);
    expect(applyDateFilter(gigs, 'none', 'past-30')).toEqual([]);
    expect(applyDateFilter(gigs, 'future-all', 'none')).toEqual([gigs[1]]);
    expect(applyDateFilter(gigs, 'none', 'past-all')).toEqual([gigs[0]]);
  });
});
