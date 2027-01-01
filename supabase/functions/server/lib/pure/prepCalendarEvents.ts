// Google Calendar events for off-span Prep entries (#513): no Deno/network imports of its own, so it runs under Vitest; the route
// passes in fetch and logging. A Prep entry that reaches outside its gig's own start and end is its own timed event,
// "<gig> · <entry>", for each connected person. The desired set is worked out from the gig and its entries and compared with the
// ledger (schedule_entry_sync_status), so an edit, a delete, a move back inside the gig and a cancelled gig all need no flow of
// their own: whatever is no longer wanted is removed.

export interface PrepGig {
  id: string;
  title: string;
  start: string;
  end: string;
  timezone?: string | null;
  all_day?: boolean | null;
  status?: string | null;
}

export interface PrepEntry {
  id: string;
  gig_id: string;
  activity_type: string;
  start_time: string;
  end_time?: string | null;
}

export interface PrepEventBody {
  summary: string;
  description: string;
  start: { dateTime: string; timeZone: string };
  end: { dateTime: string; timeZone: string };
  /** A deleted event keeps its id: writing it again as confirmed restores it. */
  status: 'confirmed';
}

export interface DesiredPrepEvent {
  entryId: string;
  eventId: string;
  hash: string;
  body: PrepEventBody;
}

export interface LedgerRow {
  entry_id: string;
  google_event_id: string;
  content_hash: string | null;
  sync_status: 'synced' | 'failed' | 'pending';
}

const HOUR_MS = 3_600_000;

/**
 * The id we give Google for an entry's event: "prep" and the entry's uuid without hyphens. Google takes client-chosen ids of
 * base32hex only (a-v and 0-9, 5 to 1024 characters); a uuid's hex digits are a-f and 0-9, so it always fits.
 */
export function prepEventId(entryId: string): string {
  return `prep${entryId.replace(/-/g, '').toLowerCase()}`;
}

// ---- the gig's span (as src/utils/effectiveRange.ts: an all-day gig takes its whole local days, a timed one start to end)

const isNoonUTC = (iso: string) => new Date(iso).toISOString().endsWith('T12:00:00.000Z');

function timezoneOffsetMs(date: Date, timeZone: string): number {
  try {
    const parts: Record<string, string> = {};
    for (const p of new Intl.DateTimeFormat('en-US', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
    }).formatToParts(date)) parts[p.type] = p.value;
    const hour = parts.hour === '24' ? '00' : parts.hour;
    const local = new Date(`${parts.year}-${parts.month}-${parts.day}T${hour}:${parts.minute}:${parts.second}Z`);
    return date.getTime() - local.getTime();
  } catch {
    return 0;
  }
}

function gigSpan(gig: PrepGig): { start: Date; end: Date } {
  const allDay = typeof gig.all_day === 'boolean' ? gig.all_day : isNoonUTC(gig.start) || isNoonUTC(gig.end);
  if (!allDay) return { start: new Date(gig.start), end: new Date(gig.end) };
  const tz = gig.timezone || 'UTC';
  const dayOf = (iso: string) => {
    const d = new Date(iso);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  };
  const localMidnight = (day: string) => {
    const midnight = new Date(`${day}T00:00:00Z`);
    return new Date(midnight.getTime() + timezoneOffsetMs(midnight, tz));
  };
  const lastDay = new Date(gig.end).getTime() > new Date(gig.start).getTime() ? dayOf(gig.end) : dayOf(gig.start);
  return { start: localMidnight(dayOf(gig.start)), end: new Date(localMidnight(lastDay).getTime() + 24 * HOUR_MS - 1) };
}

/** A short, stable fingerprint of an event body, to tell whether an entry changed since its event was written. */
function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/**
 * The events that should exist for a gig's Prep entries: one for each entry that reaches outside the gig's span (an entry with no
 * end counts as an hour, as on the app's calendar). A Cancelled gig has none. Entry notes are not sent.
 */
export function desiredPrepEvents(gig: PrepGig, entries: readonly PrepEntry[], gigUrl: string): DesiredPrepEvent[] {
  if (gig.status === 'Cancelled') return [];
  const span = gigSpan(gig);
  const timeZone = gig.timezone || 'UTC';
  const out: DesiredPrepEvent[] = [];
  for (const e of entries) {
    const start = new Date(e.start_time);
    const end = e.end_time && new Date(e.end_time) > start ? new Date(e.end_time) : new Date(start.getTime() + HOUR_MS);
    if (start >= span.start && end <= span.end) continue;
    const body: PrepEventBody = {
      summary: `${gig.title} · ${e.activity_type}`,
      description: `Prep for ${gig.title}\n\n[View in GigWrangler](${gigUrl})`,
      start: { dateTime: start.toISOString(), timeZone },
      end: { dateTime: end.toISOString(), timeZone },
      status: 'confirmed',
    };
    out.push({ entryId: e.id, eventId: prepEventId(e.id), hash: fingerprint(JSON.stringify(body)), body });
  }
  return out;
}

export interface PrepSyncPlan {
  create: DesiredPrepEvent[];
  update: DesiredPrepEvent[];
  remove: LedgerRow[];
}

/** What to do to bring a person's calendar in line: create the new, rewrite what changed or failed last time, remove what is gone. */
export function planPrepSync(desired: readonly DesiredPrepEvent[], ledger: readonly LedgerRow[]): PrepSyncPlan {
  const have = new Map(ledger.map((r) => [r.entry_id, r]));
  const wanted = new Set(desired.map((d) => d.entryId));
  const plan: PrepSyncPlan = { create: [], update: [], remove: ledger.filter((r) => !wanted.has(r.entry_id)) };
  for (const d of desired) {
    const row = have.get(d.entryId);
    if (!row) plan.create.push(d);
    else if (row.content_hash !== d.hash || row.sync_status !== 'synced') plan.update.push(d);
  }
  return plan;
}

// ---- writing to Google (fetch and logging are passed in)

export interface LedgerUpsert {
  entry_id: string;
  google_event_id: string;
  content_hash: string | null;
  sync_status: 'synced' | 'failed';
  sync_error: string | null;
  last_synced_at: string;
}

export interface ReconcileResult {
  upserts: LedgerUpsert[];
  /** Entry ids whose ledger rows can go: their events are removed. */
  deletes: string[];
  /** Google asked us to slow down or is having trouble: the rest waits for the next sync. */
  stopped: boolean;
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{
  ok: boolean; status: number; json: () => Promise<any>; body?: { cancel: () => Promise<void> } | null;
}>;

const CALENDAR_API = 'https://www.googleapis.com/calendar/v3';

const failureText = (status: number) =>
  status === 403 ? 'No permission to change events in this calendar' : `Google Calendar error ${status}`;

/**
 * Carries out a plan against one person's calendar. Creates use the event id we chose; a 409 means the event once existed (a deleted
 * event keeps its id), so it is written again as confirmed. A 429 or 5xx stops the run. Nothing secret is logged or returned: only
 * entry ids and status codes.
 */
export async function reconcilePrepEvents(opts: {
  calendarId: string;
  accessToken: string;
  plan: PrepSyncPlan;
  fetchFn: FetchLike;
  log?: (event: string, data: Record<string, unknown>) => void;
}): Promise<ReconcileResult> {
  const { calendarId, accessToken, plan, fetchFn } = opts;
  const log = opts.log ?? (() => {});
  const base = `${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events`;
  const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };
  const result: ReconcileResult = { upserts: [], deletes: [], stopped: false };
  const now = () => new Date().toISOString();
  const drop = async (r: { body?: { cancel: () => Promise<void> } | null }) => { try { await r.body?.cancel(); } catch { /* nothing to read */ } };
  const halts = (status: number) => status === 429 || status >= 500;

  const write = async (d: DesiredPrepEvent, creating: boolean) => {
    const put = () => fetchFn(`${base}/${encodeURIComponent(d.eventId)}`, { method: 'PUT', headers, body: JSON.stringify(d.body) });
    let response = creating
      ? await fetchFn(base, { method: 'POST', headers, body: JSON.stringify({ ...d.body, id: d.eventId }) })
      : await put();
    if (creating && response.status === 409) { await drop(response); response = await put(); }
    if (response.ok) {
      await drop(response);
      result.upserts.push({ entry_id: d.entryId, google_event_id: d.eventId, content_hash: d.hash, sync_status: 'synced', sync_error: null, last_synced_at: now() });
      return;
    }
    await drop(response);
    log('calendar.prep_write_failed', { entry_id: d.entryId, status: response.status });
    if (halts(response.status)) { result.stopped = true; return; }
    result.upserts.push({ entry_id: d.entryId, google_event_id: d.eventId, content_hash: null, sync_status: 'failed', sync_error: failureText(response.status), last_synced_at: now() });
  };

  for (const d of plan.create) { if (result.stopped) break; await write(d, true); }
  for (const d of plan.update) { if (result.stopped) break; await write(d, false); }
  for (const r of plan.remove) {
    if (result.stopped) break;
    const response = await fetchFn(`${base}/${encodeURIComponent(r.google_event_id)}`, { method: 'DELETE', headers });
    await drop(response);
    if (response.ok || response.status === 404 || response.status === 410) { result.deletes.push(r.entry_id); continue; }
    log('calendar.prep_delete_failed', { entry_id: r.entry_id, status: response.status });
    if (halts(response.status)) result.stopped = true;
  }
  return result;
}

export interface RemoveAllResult {
  /** Per person: the entry ids whose events are gone (so their ledger rows can go too). */
  removed: Record<string, string[]>;
  /** People with no usable connection or no calendar chosen: nothing to remove from, nothing sent. */
  skipped: string[];
  /** People Google asked to slow down on, or failed for: the rest of their events stay. */
  stopped: string[];
}

/**
 * When a gig is deleted (#513): every connected person's Prep events go from their own calendar, each with their own connection, not
 * only the person who deleted it. `connectionFor` gives a person's access token and chosen calendar (null or a throw when the
 * connection is gone or revoked: that person is skipped, logged without anything secret, and the others go on).
 */
export async function removePrepEventsForAllUsers(opts: {
  rowsByUser: ReadonlyMap<string, readonly LedgerRow[]>;
  connectionFor: (userId: string) => Promise<{ accessToken: string; calendarId: string | null } | null>;
  fetchFn: FetchLike;
  log?: (event: string, data: Record<string, unknown>) => void;
}): Promise<RemoveAllResult> {
  const log = opts.log ?? (() => {});
  const out: RemoveAllResult = { removed: {}, skipped: [], stopped: [] };
  for (const [userId, rows] of opts.rowsByUser) {
    let connection: { accessToken: string; calendarId: string | null } | null = null;
    try {
      connection = await opts.connectionFor(userId);
    } catch {
      connection = null;
    }
    if (!connection || !connection.calendarId) {
      log('calendar.prep_remove_skipped', { user_id: userId });
      out.skipped.push(userId);
      continue;
    }
    const result = await reconcilePrepEvents({
      calendarId: connection.calendarId,
      accessToken: connection.accessToken,
      plan: { create: [], update: [], remove: [...rows] },
      fetchFn: opts.fetchFn,
      log,
    });
    if (result.deletes.length > 0) out.removed[userId] = result.deletes;
    if (result.stopped) out.stopped.push(userId);
  }
  return out;
}
