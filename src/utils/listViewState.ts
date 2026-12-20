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
/** The order of the list a gig was last opened from (#477), for Next / Previous on the gig page. */
const NAV_PREFIX = 'gw.gigNav.';
/** The Equipment list's one search (#548), kept the same way. */
const EQUIPMENT_PREFIX = 'gw.equipmentListView.';
const MAX_NAV_IDS = 5000;
const MAX_SEARCH_LENGTH = 200;
const keyFor = (userId: string, orgId: string) => `${PREFIX}${userId}.${orgId}`;
const navKeyFor = (userId: string, orgId: string) => `${NAV_PREFIX}${userId}.${orgId}`;
const equipmentKeyFor = (userId: string, orgId: string) => `${EQUIPMENT_PREFIX}${userId}.${orgId}`;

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
    if (key && (key.startsWith(PREFIX) || key.startsWith(NAV_PREFIX) || key.startsWith(EQUIPMENT_PREFIX))) keys.push(key);
  }
  return keys;
}

/** Forgets what was remembered for every user and organization except this one. */
export function clearListViewStateExcept(userId: string, orgId: string): void {
  try {
    const keep = [keyFor(userId, orgId), navKeyFor(userId, orgId), equipmentKeyFor(userId, orgId)];
    for (const key of listKeys()) if (!keep.includes(key)) sessionStorage.removeItem(key);
  } catch {
    // Nothing to forget if storage is unavailable.
  }
}

/** What the Equipment list's search box held, or '' when nothing is remembered. */
export function readEquipmentSearch(userId: string, orgId: string): string {
  try {
    const raw = sessionStorage.getItem(equipmentKeyFor(userId, orgId));
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    const search = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>).search : undefined;
    return typeof search === 'string' && search.length <= MAX_SEARCH_LENGTH ? search : '';
  } catch {
    return '';
  }
}

/** Remembers the Equipment list's search; an empty one is forgotten. */
export function saveEquipmentSearch(userId: string, orgId: string, search: string): void {
  try {
    if (search === '') sessionStorage.removeItem(equipmentKeyFor(userId, orgId));
    else sessionStorage.setItem(equipmentKeyFor(userId, orgId), JSON.stringify({ search: search.slice(0, MAX_SEARCH_LENGTH) }));
  } catch {
    // Storage blocked or full: nothing is remembered, the list works as before.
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

/** The gig ids, in the order the list showed them when a gig was opened from it. */
export function saveGigNavContext(userId: string, orgId: string, ids: readonly string[]): void {
  try {
    sessionStorage.setItem(navKeyFor(userId, orgId), JSON.stringify(ids.slice(0, MAX_NAV_IDS)));
  } catch {
    // Storage blocked or full: Next / Previous fall back to date order.
  }
}

/** The recorded order, or null when there is none (or it is not a list of ids). */
export function readGigNavContext(userId: string, orgId: string): string[] | null {
  try {
    const raw = sessionStorage.getItem(navKeyFor(userId, orgId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.every((id) => typeof id === 'string') ? (parsed as string[]) : null;
  } catch {
    return null;
  }
}

/** A gig opened from somewhere that is not a list (the calendar) leaves no order to follow. */
export function clearGigNavContext(userId: string, orgId: string): void {
  try {
    sessionStorage.removeItem(navKeyFor(userId, orgId));
  } catch {
    // Nothing to forget if storage is unavailable.
  }
}
