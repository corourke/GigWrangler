import { addDays, subDays } from 'date-fns';

export type FutureDateKey = 'none' | 'future-7' | 'future-14' | 'future-30' | 'future-90' | 'future-all';
export type PastDateKey = 'none' | 'past-7' | 'past-14' | 'past-30' | 'past-90' | 'past-all';

export const FUTURE_FILTER_LABEL: Record<FutureDateKey, string> = {
  none: '',
  'future-7': '+7d',
  'future-14': '+14d',
  'future-30': '+30d',
  'future-90': '+90d',
  'future-all': 'All',
};

export const PAST_FILTER_LABEL: Record<PastDateKey, string> = {
  none: '',
  'past-7': '-7d',
  'past-14': '-14d',
  'past-30': '-30d',
  'past-90': '-90d',
  'past-all': 'All',
};

export const DATE_FILTER_FUTURE: { key: FutureDateKey; label: string }[] = [
  { key: 'future-7', label: '+7d' },
  { key: 'future-14', label: '+14d' },
  { key: 'future-30', label: '+30d' },
  { key: 'future-90', label: '+90d' },
  { key: 'future-all', label: 'All' },
];

export const DATE_FILTER_PAST: { key: PastDateKey; label: string }[] = [
  { key: 'past-7', label: '-7d' },
  { key: 'past-14', label: '-14d' },
  { key: 'past-30', label: '-30d' },
  { key: 'past-90', label: '-90d' },
  { key: 'past-all', label: 'All' },
];

/** How many days each bounded entry reaches; "All" has no limit. */
const FUTURE_DAYS: Partial<Record<FutureDateKey, number>> = { 'future-7': 7, 'future-14': 14, 'future-30': 30, 'future-90': 90 };
const PAST_DAYS: Partial<Record<PastDateKey, number>> = { 'past-7': 7, 'past-14': 14, 'past-30': 30, 'past-90': 90 };

/**
 * Keeps the gigs the two filters allow: Future from now to the chosen limit, Past from the chosen
 * limit up to now (counted from the current moment, not from the start of today). With both
 * unset, everything.
 */
export function applyDateFilter<T extends { start: string }>(
  items: T[],
  futureDateFilter: FutureDateKey,
  pastDateFilter: PastDateKey,
): T[] {
  if (futureDateFilter === 'none' && pastDateFilter === 'none') return items;
  const now = new Date();
  const futureDays = FUTURE_DAYS[futureDateFilter];
  const pastDays = PAST_DAYS[pastDateFilter];
  const futureEnd = futureDays !== undefined ? addDays(now, futureDays) : null;
  const pastStart = pastDays !== undefined ? subDays(now, pastDays) : null;
  return items.filter((g) => {
    const start = new Date(g.start);
    const matchesFuture =
      futureDateFilter === 'none' ? false :
      futureEnd ? start >= now && start <= futureEnd :
      start >= now;
    const matchesPast =
      pastDateFilter === 'none' ? false :
      pastStart ? start < now && start >= pastStart :
      start < now;
    return matchesFuture || matchesPast;
  });
}
