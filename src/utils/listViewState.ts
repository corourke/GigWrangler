/**
 * What the gig list remembers while the person is in the app (#477): the desktop Upcoming/Past
 * tab and scroll position, the phone's search, and the calendar's date and view. Kept in
 * sessionStorage (this browser tab only, gone when it closes), separately for each user and
 * organization. Dropped at sign-out, and for every other organization once this one shows.
 * Anything missing or unrecognised reads as nothing remembered; storage that is blocked or full is
 * ignored.
 */
export type ListTimeframe = 'upcoming' | 'past';
export type ListCalendarView = 'month' | 'week';

export interface GigListViewState {
  timeframe: ListTimeframe;
  scrollTop: number;
  search: string;
  /** The calendar's date, as an ISO timestamp. */
  calendarDate: string;
  calendarView: ListCalendarView;
}

const PREFIX = 'gw.gigListView.';
const MAX_SEARCH_LENGTH = 200;
const keyFor = (userId: string, orgId: string) => `${PREFIX}${userId}.${orgId}`;

/** Keeps only the fields that hold a value this version understands. */
function clean(raw: unknown): Partial<GigListViewState> {
  if (!raw || typeof raw !== 'object') return {};
  const r = raw as Record<string, unknown>;
  const out: Partial<GigListViewState> = {};
  if (r.timeframe === 'upcoming' || r.timeframe === 'past') out.timeframe = r.timeframe;
  if (typeof r.scrollTop === 'number' && Number.isFinite(r.scrollTop) && r.scrollTop >= 0) out.scrollTop = r.scrollTop;
  if (typeof r.search === 'string' && r.search.length <= MAX_SEARCH_LENGTH) out.search = r.search;
  if (typeof r.calendarDate === 'string' && !Number.isNaN(new Date(r.calendarDate).getTime())) out.calendarDate = r.calendarDate;
  if (r.calendarView === 'month' || r.calendarView === 'week') out.calendarView = r.calendarView;
  return out;
}

export function readListViewState(userId: string, orgId: string): Partial<GigListViewState> {
  try {
    const raw = sessionStorage.getItem(keyFor(userId, orgId));
    return raw ? clean(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

/** Adds to what is remembered (fields not named are kept); an empty search is forgotten. */
export function saveListViewState(userId: string, orgId: string, patch: Partial<GigListViewState>): void {
  try {
    const next: Partial<GigListViewState> = { ...readListViewState(userId, orgId), ...patch };
    if (next.search === '') delete next.search;
    sessionStorage.setItem(keyFor(userId, orgId), JSON.stringify(next));
  } catch {
    // Storage blocked or full: nothing is remembered, the list works as before.
  }
}

function listKeys(): string[] {
  const keys: string[] = [];
  for (let i = 0; i < sessionStorage.length; i++) {
    const key = sessionStorage.key(i);
    if (key && key.startsWith(PREFIX)) keys.push(key);
  }
  return keys;
}

/** Forgets what was remembered for every user and organization except this one. */
export function clearListViewStateExcept(userId: string, orgId: string): void {
  try {
    const keep = keyFor(userId, orgId);
    for (const key of listKeys()) if (key !== keep) sessionStorage.removeItem(key);
  } catch {
    // Nothing to forget if storage is unavailable.
  }
}

/** Sign-out: forgets all of it. */
export function clearAllListViewState(): void {
  try {
    for (const key of listKeys()) sessionStorage.removeItem(key);
  } catch {
    // Nothing to forget if storage is unavailable.
  }
}
