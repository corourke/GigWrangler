/**
 * The day-of-show sheet (§3e): one gig's schedule, venue, contacts, crew and documents, saved on
 * the phone so it still opens at a venue with poor signal. The device copy holds only what the
 * signed-in person could already read (RLS) and no money, rates, fees or notes; it is cleared with
 * the rest of the offline copy at sign-out (offlineOwner).
 */
import { idbStore } from '../../utils/idb/store';
import { getGig } from '../gig.service';
import { getAllGigContacts, type GigParticipantContact } from '../gigParticipantContacts.service';
import { getEntityAttachments } from '../attachment.service';
import { loadMyUpcomingAssignments } from './myAssignments.service';
import { packingListService } from './packingList.service';
import { isAutoSaveType, removeSavedDocumentsForGig, saveDayOfShowDocument } from './dayOfShowFiles.service';
import { fetchCrewArrivals, fetchMyArrival } from './crewArrival.service';
import { fetchGigCrewRoster, rosterToCrew } from './crewRoster.service';
import type { CrewArrival, MyArrival } from '../../utils/crewArrival';
import { pickTodayGigs, type TodayGigLike } from '../../utils/todayGig';
import type { UserRole } from '../../utils/supabase/types';

export interface DayOfShowGig extends TodayGigLike {
  title: string;
  /** The organization that owns the gig; its Admins and Managers may manage crew arrivals (#458). */
  owner_organization_id?: string | null;
  /** The gig's notes (#470), shared gig data: whoever can open the gig reads them. Markdown. */
  notes?: string | null;
  /** The notes were longer than the phone keeps and were cut. */
  notes_truncated?: boolean;
}

export interface DayOfShowPlace {
  name: string;
  address_line1?: string | null;
  address_line2?: string | null;
  city?: string | null;
  state?: string | null;
  postal_code?: string | null;
  phone_number?: string | null;
}

export interface DayOfShowScheduleEntry {
  id: string;
  activity_type: string;
  /** The entry's type (#503); absent on sheets saved before types. */
  entry_type?: string | null;
  label?: string | null;
  start_time: string;
  end_time?: string | null;
  act_name?: string | null;
  /** This entry's note (#470), plain text. */
  notes?: string | null;
  notes_truncated?: boolean;
}

export interface DayOfShowPerson {
  key: string;
  name: string;
  /** A contact's title, or a crew member's role. */
  title?: string | null;
  phone?: string | null;
  email?: string | null;
  /** For a contact: the participating organization and its role on the gig. */
  org_name?: string | null;
  org_role?: string | null;
  /** In Participants: the organization's primary contact on the gig (#470). */
  is_primary?: boolean;
}

/** One organization on the gig, with its contacts (#470): what the web gig sheet's Participants table shows. */
export interface DayOfShowParticipant {
  key: string;
  org_name: string;
  role: string;
  is_client: boolean;
  /** The organization's own phone, used when it has no contact with one. */
  org_phone?: string | null;
  /** Primary first. */
  contacts: DayOfShowPerson[];
}

export interface DayOfShowDocument {
  id: string;
  file_name: string;
  file_path: string;
}

export type DayOfShowCrew = DayOfShowPerson & { role: string; user_id?: string | null; status?: string | null; organization_id?: string | null };

export interface DayOfShowSheet {
  gig_id: string;
  /** When this copy was fetched (ms since epoch). */
  saved_at: number;
  gig: DayOfShowGig;
  venue: DayOfShowPlace | null;
  schedule: DayOfShowScheduleEntry[];
  contacts: DayOfShowPerson[];
  /** Every organization on the gig with its contacts (#470). Sheets saved before it have none and show Contacts. */
  participants?: DayOfShowParticipant[];
  crew: DayOfShowCrew[];
  /** Other organizations' crew, for Admins and Managers of any organization on the gig (#466). No pay. */
  crew_others?: DayOfShowCrew[];
  documents: DayOfShowDocument[];
  /** Saved on the phone by the person (#445): kept until removed, or 30 days after the gig. */
  kept?: boolean;
  /** When the person saved it (ms): a kept sheet stays 30 days from the later of this and the gig's end. */
  kept_at?: number;
  /** The signed-in person's own arrival at this gig (#458); null when there is none. */
  my_arrival?: MyArrival | null;
  /** Crew arrival times the signed-in person can see (Admins and Managers see their crew's; #458). */
  crew_arrivals?: CrewArrival[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** How long after its gig a sheet the person saved stays on the phone. */
export const KEEP_DAYS = 30;

const fullName = (u?: { first_name?: string | null; last_name?: string | null } | null) =>
  u ? `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim() : '';

const place = (org: any): DayOfShowPlace | null =>
  org
    ? {
        name: org.name ?? '',
        address_line1: org.address_line1 ?? null,
        address_line2: org.address_line2 ?? null,
        city: org.city ?? null,
        state: org.state ?? null,
        postal_code: org.postal_code ?? null,
        phone_number: org.phone_number ?? null,
      }
    : null;

/** How much of the gig's notes, and of one schedule entry's note, the phone keeps (#470). */
export const GIG_NOTES_MAX = 10000;
export const ENTRY_NOTE_MAX = 500;

const capNote = (text: unknown, max: number): { text: string | null; truncated: boolean } => {
  if (typeof text !== 'string' || !text.trim()) return { text: null, truncated: false };
  return text.length > max ? { text: text.slice(0, max), truncated: true } : { text, truncated: false };
};

/**
 * The sheet from a gig as getGig returns it, its contacts and its attachments. Picks fields one by
 * one, so nothing else the gig carries (financials, rates, fees, staffing and organization notes) is
 * saved on the phone. The gig's notes and each schedule entry's note are shared gig data, so they
 * are kept (up to the caps above), as the web gig sheet shows them (#470).
 */
export function buildDayOfShowSheet(
  gig: any,
  contacts: GigParticipantContact[],
  attachments: any[],
  savedAt: number = Date.now(),
): DayOfShowSheet {
  const participants: any[] = gig.participants ?? [];
  const orgById = new Map<string, any>(participants.map((p) => [p.organization_id, p]));

  const schedule: DayOfShowScheduleEntry[] = [...(gig.schedule_entries ?? [])]
    .sort((a: any, b: any) => String(a.start_time).localeCompare(String(b.start_time)))
    .map((e: any) => {
      const note = capNote(e.notes, ENTRY_NOTE_MAX);
      return {
        id: e.id,
        activity_type: e.activity_type,
        entry_type: e.entry_type ?? null,
        label: e.label ?? null,
        start_time: e.start_time,
        end_time: e.end_time ?? null,
        act_name: e.act_participant?.organization?.name ?? null,
        notes: note.text,
        ...(note.truncated ? { notes_truncated: true } : {}),
      };
    });

  const people: DayOfShowPerson[] = (contacts ?? [])
    .filter((c) => c.user)
    .map((c) => {
      const p = orgById.get(c.organization_id);
      return {
        key: c.id,
        name: fullName(c.user),
        title: c.title ?? null,
        phone: c.user.phone ?? null,
        email: c.user.email ?? null,
        org_name: p?.organization?.name ?? null,
        org_role: p?.role ?? null,
      };
    });

  // Participants (#470): each organization on the gig, as the web gig sheet's table lists them
  // (Inactive ones too). Its contacts, the primary first.
  const participantList: DayOfShowParticipant[] = participants.map((p: any) => ({
    key: String(p.id),
    org_name: p.organization?.name ?? '',
    role: p.role,
    is_client: !!p.is_client,
    org_phone: p.organization?.phone_number ?? null,
    contacts: (contacts ?? [])
      .filter((c) => c.user && c.organization_id === p.organization_id)
      .map((c) => ({
        key: c.id,
        name: fullName(c.user),
        title: c.title ?? null,
        phone: c.user.phone ?? null,
        email: c.user.email ?? null,
        is_primary: !!c.is_primary_contact,
      }))
      .sort((a, b) => Number(b.is_primary) - Number(a.is_primary)),
  }));
  const gigNotes = capNote(gig.notes, GIG_NOTES_MAX);

  const crew = (gig.staff_slots ?? []).flatMap((slot: any) => {
    const role = slot.role || slot.role_info?.name || 'Crew';
    return (slot.staff_assignments ?? slot.assignments ?? [])
      .filter((a: any) => a.user_id && a.user && a.status !== 'Declined')
      .map((a: any) => ({
        key: String(a.id),
        name: fullName(a.user),
        role,
        title: role,
        user_id: a.user_id,
        status: a.status ?? null,
        organization_id: slot.organization_id ?? null,
        phone: a.user.phone ?? null,
        email: a.user.email ?? null,
      }));
  });

  return {
    gig_id: gig.id,
    saved_at: savedAt,
    gig: {
      id: gig.id,
      title: gig.title ?? '',
      start: gig.start,
      end: gig.end ?? null,
      timezone: gig.timezone ?? null,
      all_day: gig.all_day ?? null,
      status: gig.status ?? null,
      owner_organization_id: gig.owner_organization_id ?? null,
      notes: gigNotes.text,
      ...(gigNotes.truncated ? { notes_truncated: true } : {}),
    },
    venue: place(participants.find((p) => p.role === 'Venue')?.organization),
    schedule,
    contacts: people,
    participants: participantList,
    crew,
    documents: (attachments ?? []).map((a: any) => ({ id: a.id, file_name: a.file_name, file_path: a.file_path })),
  };
}

/** How long a sheet only viewed (not kept, not coming up) stays on the phone. */
export const VIEWED_DAYS = 7;

/**
 * Removes saved sheets, and their saved documents:
 * - whose gig ended more than a day ago, or 30 days ago for a sheet the person kept (#445);
 * - only viewed (not kept) more than 7 days ago, for a gig not on today or starting within 24 hours.
 */
export async function pruneDayOfShow(now: number = Date.now()): Promise<void> {
  const saved = await idbStore.getAllDayOfShow();
  for (const sheet of saved as DayOfShowSheet[]) {
    const gigEnd = new Date(sheet.gig?.end ?? sheet.gig?.start ?? 0).getTime();
    // A saved sheet is kept 30 days from the later of the gig's end and when it was saved, so
    // saving a gig that ended long ago doesn't prune it at once. Older saves have no kept_at.
    const keptFrom = sheet.kept ? (sheet.kept_at ?? (typeof sheet.saved_at === 'number' ? sheet.saved_at : 0)) : 0;
    const end = Number.isNaN(gigEnd) ? gigEnd : Math.max(gigEnd, keptFrom);
    const keepFor = sheet.kept ? KEEP_DAYS * DAY_MS : DAY_MS;
    const ended = Number.isNaN(end) || end < now - keepFor;
    const staleView =
      !sheet.kept &&
      typeof sheet.saved_at === 'number' &&
      sheet.saved_at < now - VIEWED_DAYS * DAY_MS &&
      !!sheet.gig &&
      !shouldSaveAhead(sheet.gig, new Date(now));
    if (ended || staleView) {
      await idbStore.deleteDayOfShow(sheet.gig_id);
      await removeSavedDocumentsForGig(sheet.gig_id).catch(() => {});
    }
  }
}

/**
 * The signed-in person's own arrival for the sheet (#458): the server's, except an arrival still
 * waiting to be sent from this phone stays as it is. If it can't be read, what the phone had.
 */
async function arrivalForSheet(gigId: string, cached: DayOfShowSheet | null | undefined): Promise<MyArrival | null> {
  if (cached?.my_arrival?.pending) return cached.my_arrival;
  try {
    return await fetchMyArrival(gigId);
  } catch {
    return cached?.my_arrival ?? null;
  }
}

/** The crew's arrival times the signed-in person can see; if they can't be read, what the phone had. */
async function crewArrivalsForSheet(gigId: string, cached: DayOfShowSheet | null | undefined): Promise<CrewArrival[]> {
  try {
    return await fetchCrewArrivals(gigId);
  } catch {
    return cached?.crew_arrivals ?? [];
  }
}

/** Other organizations' crew (#466); if they can't be read, what the phone had. */
async function crewOthersForSheet(sheet: DayOfShowSheet, cached: DayOfShowSheet | null | undefined): Promise<DayOfShowCrew[]> {
  try {
    const rows = await fetchGigCrewRoster(sheet.gig_id);
    return rosterToCrew(rows, new Set(sheet.crew.map((c) => c.key)));
  } catch {
    return cached?.crew_others ?? [];
  }
}

/**
 * Hands the device copy to `onCached` straight away, then (online) fetches a fresh sheet, saves
 * it and returns it. Offline, or when the server can't be reached, returns the device copy; with
 * no device copy, null offline, or the error online.
 */
export async function loadDayOfShowSheet(
  gigId: string,
  onCached: (cached: DayOfShowSheet) => void,
): Promise<DayOfShowSheet | null> {
  const cached = ((await idbStore.getDayOfShow(gigId).catch(() => undefined)) ?? null) as DayOfShowSheet | null;
  if (cached) onCached(cached);
  if (!navigator.onLine) return cached;

  let fresh: DayOfShowSheet;
  try {
    const [gig, contacts, attachments] = await Promise.all([
      getGig(gigId),
      getAllGigContacts(gigId),
      getEntityAttachments('gig', gigId),
    ]);
    fresh = buildDayOfShowSheet(gig, contacts, attachments ?? []);
    if (cached?.kept) { fresh.kept = true; if (cached.kept_at !== undefined) fresh.kept_at = cached.kept_at; }
    // Independent of each other (each keeps what the phone had when it cannot be read), so asked for together (#453).
    [fresh.my_arrival, fresh.crew_arrivals, fresh.crew_others] = await Promise.all([
      arrivalForSheet(gigId, cached),
      crewArrivalsForSheet(gigId, cached),
      crewOthersForSheet(fresh, cached),
    ]);
  } catch (error) {
    if (cached) return cached;
    throw error;
  }
  await idbStore.putDayOfShow(fresh).catch(() => {});
  await pruneDayOfShow().catch(() => {});
  return fresh;
}

/**
 * Save on this phone (#445): fetches the sheet, keeps it (until removed, or 30 days after the gig)
 * and saves its PDFs and images within the usual limits. Needs a connection. `roomShort` when some
 * documents didn't fit.
 */
export async function keepDayOfShowSheet(gigId: string): Promise<{ roomShort: boolean }> {
  if (!navigator.onLine) throw new Error('Saving a gig needs a connection');
  const [gig, contacts, attachments] = await Promise.all([
    getGig(gigId),
    getAllGigContacts(gigId),
    getEntityAttachments('gig', gigId),
  ]);
  const cachedCopy = ((await idbStore.getDayOfShow(gigId).catch(() => undefined)) ?? null) as DayOfShowSheet | null;
  const sheet: DayOfShowSheet = {
    ...buildDayOfShowSheet(gig, contacts, attachments ?? []),
    kept: true,
    kept_at: Date.now(),
  };
  // Independent of each other (each keeps what the phone had when it cannot be read), so asked for together (#453).
  [sheet.my_arrival, sheet.crew_arrivals, sheet.crew_others] = await Promise.all([
    arrivalForSheet(gigId, cachedCopy),
    crewArrivalsForSheet(gigId, cachedCopy),
    crewOthersForSheet(sheet, cachedCopy),
  ]);
  await idbStore.putDayOfShow(sheet);
  let roomShort = false;
  for (const doc of sheet.documents) {
    if (!isAutoSaveType(doc.file_name)) continue;
    const result = await saveDayOfShowDocument(gigId, doc);
    if (!result.saved && result.reason !== 'error') roomShort = true;
  }
  return { roomShort };
}

/** Remove (#445): takes a saved sheet and its documents off the phone. */
export async function forgetDayOfShowSheet(gigId: string): Promise<void> {
  await idbStore.deleteDayOfShow(gigId);
  await removeSavedDocumentsForGig(gigId).catch(() => {});
}

/** Whether to save a gig's sheet ahead of time: it is on today, or starts within 24 hours. */
export function shouldSaveAhead(gig: TodayGigLike, now: Date = new Date()): boolean {
  if (gig.status === 'Cancelled') return false;
  if (pickTodayGigs([gig], now).today.length > 0) return true;
  const start = new Date(gig.start).getTime();
  return start > now.getTime() && start - now.getTime() <= DAY_MS;
}

const asCandidate = (g: any): DayOfShowGig => ({
  id: g.id,
  title: g.title ?? '',
  start: g.start,
  end: g.end ?? null,
  timezone: g.timezone ?? null,
  all_day: g.all_day ?? null,
  status: g.status ?? null,
});

const inOrg = (orgId: string) => (g: any) =>
  (g.participants ?? []).some((p: any) => p.organization_id === orgId);

/**
 * The gigs the Today tab chooses from. Staff: their own assignments (My Schedule's list, next 7
 * days). Admin and Manager: the selected organization's gigs over the same days. The device copy
 * goes to `onCached` first; offline, or when the server can't be reached, it is the answer.
 */
export async function loadTodayCandidates(
  { role, orgId }: { role: UserRole | null | undefined; orgId: string },
  onCached: (cached: DayOfShowGig[]) => void,
): Promise<DayOfShowGig[]> {
  if (role === 'Staff') {
    const list = await loadMyUpcomingAssignments((cached) => onCached(cached.map((a) => asCandidate(a.gig))));
    return (list ?? []).map((a) => asCandidate(a.gig));
  }
  const onDevice = async () =>
    ((await idbStore.getGigs().catch(() => [])) as any[]).filter(inOrg(orgId)).map(asCandidate);
  if (!navigator.onLine) return onDevice();
  try {
    return ((await packingListService.fetchUpcomingGigs()) ?? []).filter(inOrg(orgId)).map(asCandidate);
  } catch (error) {
    const saved = await onDevice();
    if (saved.length > 0) return saved;
    throw error;
  }
}
