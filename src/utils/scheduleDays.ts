import { formatInTimeZone } from './dateUtils';

/** A schedule day heading as the gig page shows it: "Sat, Jul 11" in the gig's time zone. */
export const scheduleDayLabel = (iso: string, timeZone?: string) =>
  formatInTimeZone(iso, timeZone, { weekday: 'short', month: 'short', day: 'numeric' });

export interface ScheduleDayRow<T> {
  entry: T;
  /** The day's heading, for a row that starts a new day when the schedule spans more than one. */
  dayHeading: string | null;
}

/**
 * Schedule entries in time order, each with the day heading it opens (the web gig page's rule,
 * shared with the phone): days are read in the gig's time zone, and headings appear only when the
 * entries fall on more than one day.
 */
export function scheduleByDay<T extends { start_time: string }>(
  entries: readonly T[],
  timeZone?: string,
): { rows: ScheduleDayRow<T>[]; days: string[] } {
  const sorted = [...entries].sort((a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime());
  const days = [...new Set(sorted.map((e) => scheduleDayLabel(e.start_time, timeZone)))];
  const rows = sorted.map((entry, i) => ({
    entry,
    dayHeading:
      days.length > 1 && (i === 0 || scheduleDayLabel(sorted[i - 1].start_time, timeZone) !== scheduleDayLabel(entry.start_time, timeZone))
        ? scheduleDayLabel(entry.start_time, timeZone)
        : null,
  }));
  return { rows, days };
}
