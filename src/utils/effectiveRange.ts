import { isNoonUTC } from './dateUtils';

function getTimezoneOffsetMs(date: Date, timeZone: string): number {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(date);
    const p: Record<string, string> = {};
    parts.forEach(part => { p[part.type] = part.value; });
    const h = p.hour === '24' ? '00' : p.hour;
    const localStr = `${p.year}-${p.month}-${p.day}T${h}:${p.minute}:${p.second}`;
    const localDate = new Date(localStr + 'Z');
    return date.getTime() - localDate.getTime();
  } catch {
    return 0;
  }
}

/**
 * The time a gig takes up: an all-day gig its whole local day, a timed gig its start to end.
 * allDay is the gig's all_day (A12); without it, a 12:00 UTC start or end counts as all-day, as before.
 */
export function effectiveRange(start: string, end: string, timezone?: string, allDay?: boolean | null): { effectiveStart: Date; effectiveEnd: Date } {
  const isDateOnly = typeof allDay === 'boolean' ? allDay : isNoonUTC(start) || isNoonUTC(end);
  if (isDateOnly) {
    const tz = timezone || 'UTC';
    const calendarDateOf = (iso: string) => {
      const d = new Date(iso);
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    };
    const localMidnight = (calendarDate: string) => {
      const midnight = new Date(`${calendarDate}T00:00:00Z`);
      return new Date(midnight.getTime() + getTimezoneOffsetMs(midnight, tz));
    };
    const effectiveStart = localMidnight(calendarDateOf(start));
    // Every day through the end date (a one-day gig, or an end before the start, is its start day).
    const lastDay = new Date(end).getTime() > new Date(start).getTime() ? calendarDateOf(end) : calendarDateOf(start);
    const effectiveEnd = new Date(localMidnight(lastDay).getTime() + 24 * 60 * 60 * 1000 - 1);
    return { effectiveStart, effectiveEnd };
  }
  return { effectiveStart: new Date(start), effectiveEnd: new Date(end) };
}
