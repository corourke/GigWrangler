import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../utils/idb/store', () => ({
  idbStore: {
    getDayOfShow: vi.fn(),
    putDayOfShow: vi.fn(async () => {}),
    getAllDayOfShow: vi.fn(async () => []),
    deleteDayOfShow: vi.fn(async () => {}),
    getGigs: vi.fn(async () => []),
  },
}));
vi.mock('../gig.service', () => ({ getGig: vi.fn() }));
vi.mock('../gigParticipantContacts.service', () => ({ getAllGigContacts: vi.fn() }));
vi.mock('../attachment.service', () => ({ getEntityAttachments: vi.fn() }));
vi.mock('./myAssignments.service', () => ({ loadMyUpcomingAssignments: vi.fn() }));
vi.mock('./crewArrival.service', () => ({ fetchMyArrival: vi.fn(async () => null), fetchCrewArrivals: vi.fn(async () => []) }));
vi.mock('./crewRoster.service', () => ({ fetchGigCrewRoster: vi.fn(async () => []), rosterToCrew: vi.fn((rows: any[]) => rows.map((r) => ({ key: `roster-${r.assignment_id}`, name: r.first_name, role: r.role_name, user_id: r.user_id, organization_id: r.organization_id }))) }));
vi.mock('./dayOfShowFiles.service', () => ({
  removeSavedDocumentsForGig: vi.fn(async () => {}),
  saveDayOfShowDocument: vi.fn(async () => ({ saved: true })),
  isAutoSaveType: (name: string) => /\.(pdf|png|jpe?g)$/i.test(name),
}));
vi.mock('./packingList.service', () => ({ packingListService: { fetchUpcomingGigs: vi.fn() } }));

import { idbStore } from '../../utils/idb/store';
import { getGig } from '../gig.service';
import { getAllGigContacts } from '../gigParticipantContacts.service';
import { getEntityAttachments } from '../attachment.service';
import { loadMyUpcomingAssignments } from './myAssignments.service';
import { fetchMyArrival, fetchCrewArrivals } from './crewArrival.service';
import { fetchGigCrewRoster } from './crewRoster.service';
import { packingListService } from './packingList.service';
import { removeSavedDocumentsForGig, saveDayOfShowDocument } from './dayOfShowFiles.service';
import {
  buildDayOfShowSheet,
  loadDayOfShowSheet,
  loadTodayCandidates,
  pruneDayOfShow,
  shouldSaveAhead,
  keepDayOfShowSheet,
  forgetDayOfShowSheet,
} from './dayOfShow.service';

const GIG = {
  id: 'gig-1',
  title: 'Test Show',
  start: '2026-11-10T20:00:00Z',
  end: '2026-11-11T01:00:00Z',
  timezone: 'America/Los_Angeles',
  all_day: false,
  status: 'Booked',
  owner_organization_id: 'org-owner',
  notes: 'Load in at the dock.',
  financials: [{ amount: 1000 }],
  participants: [
    { id: 'p-venue', role: 'Venue', organization_id: 'org-v', organization: { id: 'org-v', name: 'Test Hall', address_line1: '1 Main St', city: 'Town', state: 'CA', postal_code: '90000', phone_number: '555-0100', notes: 'internal' } },
    { id: 'p-act', role: 'Act', organization_id: 'org-a', is_client: true, organization: { id: 'org-a', name: 'Test Band', phone_number: '555-0200' } },
  ],
  schedule_entries: [
    { id: 's2', activity_type: 'Doors', start_time: '2026-11-11T03:00:00Z', end_time: null, label: null, act_participant: null },
    { id: 's1', activity_type: 'LoadIn', start_time: '2026-11-10T22:00:00Z', end_time: '2026-11-10T23:00:00Z', label: 'Load in', notes: 'Dock B', act_participant: null },
  ],
  staff_slots: [
    {
      id: 'slot-1', role: 'FOH Engineer', organization_id: 'org-staff', notes: 'slot secret',
      staff_assignments: [
        { id: 'as-1', user_id: 'u1', status: 'Confirmed', rate: 50, fee: 300, notes: 'assignment secret', user: { id: 'u1', first_name: 'Sam', last_name: 'Crew', phone: '555-0101', email: 's@example.com' } },
        { id: 'as-2', user_id: 'u2', status: 'Declined', fee: 200, user: { id: 'u2', first_name: 'No', last_name: 'Show', phone: '555-0102' } },
      ],
    },
  ],
};
const CONTACTS = [
  { id: 'c1', gig_id: 'gig-1', organization_id: 'org-v', user_id: 'u9', is_primary_contact: true, title: 'Production manager', created_at: '', user: { id: 'u9', first_name: 'Pat', last_name: 'Venue', email: 'p@example.com', phone: '555-0109' } },
];
const DOCS = [{ id: 'att-1', file_name: 'stage-plot.pdf', file_path: 'org/att-1.pdf', entity_attachment_id: 'ea-1' }];

const setOnline = (on: boolean) => Object.defineProperty(navigator, 'onLine', { value: on, configurable: true });

describe('buildDayOfShowSheet', () => {
  it('keeps the schedule, venue, contacts, crew and documents, sorted', () => {
    const sheet = buildDayOfShowSheet(GIG, CONTACTS as any, DOCS, 1000);
    expect(sheet.gig_id).toBe('gig-1');
    expect(sheet.saved_at).toBe(1000);
    expect(sheet.schedule.map((e) => e.id)).toEqual(['s1', 's2']);
    expect(sheet.venue).toMatchObject({ name: 'Test Hall', address_line1: '1 Main St', city: 'Town', phone_number: '555-0100' });
    expect(sheet.contacts).toEqual([
      expect.objectContaining({ name: 'Pat Venue', title: 'Production manager', org_name: 'Test Hall', org_role: 'Venue', phone: '555-0109' }),
    ]);
    expect(sheet.crew).toEqual([expect.objectContaining({ name: 'Sam Crew', role: 'FOH Engineer', phone: '555-0101', user_id: 'u1', status: 'Confirmed', organization_id: 'org-staff' })]);
    // #458 part 3: who owns the gig, so the sheet knows who may manage arrivals.
    expect(sheet.gig.owner_organization_id).toBe('org-owner');
    expect(sheet.documents).toEqual([{ id: 'att-1', file_name: 'stage-plot.pdf', file_path: 'org/att-1.pdf' }]);
  });

  it('carries each entry\'s type, so the phone can label it (#503)', () => {
    const sheet = buildDayOfShowSheet({ ...GIG, schedule_entries: [{ ...(GIG as any).schedule_entries[0], entry_type: 'prep' }] } as any, CONTACTS as any, DOCS, 1000);
    expect(sheet.schedule[0].entry_type).toBe('prep');
  });

  it('saves no money, rates, fees or internal notes', () => {
    const text = JSON.stringify(buildDayOfShowSheet(GIG, CONTACTS as any, DOCS, 1000));
    expect(text).not.toMatch(/financials|"rate"|"fee"|"amount"|slot secret|assignment secret|internal/);
  });

  // Plan #470 (Cameron 11-24): the gig's notes and each schedule entry's note, as the web sheet shows them.
  describe('notes (#470)', () => {
    it("keeps the gig's notes and each schedule entry's note", () => {
      const sheet = buildDayOfShowSheet(GIG, CONTACTS as any, DOCS, 1000);
      expect(sheet.gig.notes).toBe('Load in at the dock.');
      expect(sheet.gig.notes_truncated).toBeFalsy();
      expect(sheet.schedule.find((e) => e.id === 's1')?.notes).toBe('Dock B');
      expect(sheet.schedule.find((e) => e.id === 's2')?.notes ?? null).toBeNull();
    });
    it('stores up to 10,000 characters of the gig notes, and says when it cut', () => {
      const exact = buildDayOfShowSheet({ ...GIG, notes: 'a'.repeat(10000) }, [], [], 1);
      expect(exact.gig.notes).toHaveLength(10000);
      expect(exact.gig.notes_truncated).toBeFalsy();
      const cut = buildDayOfShowSheet({ ...GIG, notes: 'a'.repeat(10001) }, [], [], 1);
      expect(cut.gig.notes).toHaveLength(10000);
      expect(cut.gig.notes_truncated).toBe(true);
    });
    it('stores up to 500 characters of a schedule note, and says when it cut', () => {
      const entries = [
        { id: 'x1', activity_type: 'Doors', start_time: '2026-11-10T22:00:00Z', notes: 'b'.repeat(500) },
        { id: 'x2', activity_type: 'Set', start_time: '2026-11-10T23:00:00Z', notes: 'c'.repeat(501) },
      ];
      const sheet = buildDayOfShowSheet({ ...GIG, schedule_entries: entries }, [], [], 1);
      expect(sheet.schedule[0].notes).toHaveLength(500);
      expect(sheet.schedule[0].notes_truncated).toBeFalsy();
      expect(sheet.schedule[1].notes).toHaveLength(500);
      expect(sheet.schedule[1].notes_truncated).toBe(true);
    });
    it('has no notes when there are none', () => {
      const sheet = buildDayOfShowSheet({ ...GIG, notes: null }, [], [], 1);
      expect(sheet.gig.notes ?? null).toBeNull();
    });
  });

  // Plan #470: every organization on the gig, its role, the client, and its contacts with the primary first.
  describe('participants (#470)', () => {
    const more = [
      { id: 'c2', gig_id: 'gig-1', organization_id: 'org-v', user_id: 'u8', is_primary_contact: false, title: 'Stage manager', created_at: '', user: { id: 'u8', first_name: 'Lee', last_name: 'Stage', email: null, phone: null } },
      { id: 'c3', gig_id: 'gig-1', organization_id: 'org-v', user_id: null, is_primary_contact: false, title: null, created_at: '', user: null },
    ];
    it('lists each organization with its role, client mark and own phone', () => {
      const sheet = buildDayOfShowSheet(GIG, CONTACTS as any, DOCS, 1);
      expect(sheet.participants).toEqual([
        expect.objectContaining({ org_name: 'Test Hall', role: 'Venue', is_client: false, org_phone: '555-0100' }),
        expect.objectContaining({ org_name: 'Test Band', role: 'Act', is_client: true, org_phone: '555-0200', contacts: [] }),
      ]);
    });
    it("lists an organization's contacts, primary first and marked, leaving out rows with no person", () => {
      const sheet = buildDayOfShowSheet(GIG, [...more, ...CONTACTS] as any, DOCS, 1);
      const venue = sheet.participants?.find((p) => p.role === 'Venue');
      expect(venue?.contacts.map((c) => [c.name, c.is_primary])).toEqual([['Pat Venue', true], ['Lee Stage', false]]);
      expect(venue?.contacts[0]).toMatchObject({ title: 'Production manager', phone: '555-0109', email: 'p@example.com' });
    });
    it('saves no organization notes or other private fields', () => {
      const text = JSON.stringify(buildDayOfShowSheet(GIG, CONTACTS as any, DOCS, 1).participants);
      expect(text).not.toMatch(/internal|notes/);
    });
  });
});

describe('loadDayOfShowSheet', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (getGig as any).mockResolvedValue(GIG);
    (getAllGigContacts as any).mockResolvedValue(CONTACTS);
    (getEntityAttachments as any).mockResolvedValue(DOCS);
    (idbStore.getAllDayOfShow as any).mockResolvedValue([]);
  });

  it('hands over the saved copy first, then saves and returns the fresh one', async () => {
    setOnline(true);
    const saved = { gig_id: 'gig-1', saved_at: 1 };
    (idbStore.getDayOfShow as any).mockResolvedValue(saved);
    const onCached = vi.fn();
    const sheet = await loadDayOfShowSheet('gig-1', onCached);
    expect(onCached).toHaveBeenCalledWith(saved);
    expect(sheet?.venue?.name).toBe('Test Hall');
    expect(idbStore.putDayOfShow).toHaveBeenCalledWith(expect.objectContaining({ gig_id: 'gig-1' }));
  });

  // #458: the person's own arrival time rides on the sheet, so it shows offline too.
  it('adds the signed-in person\'s own arrival to the fresh sheet', async () => {
    setOnline(true);
    (idbStore.getDayOfShow as any).mockResolvedValue(undefined);
    vi.mocked(fetchMyArrival).mockResolvedValueOnce({ arrived_at: '2026-11-10T22:00:00Z', by_manager: false });
    const sheet = await loadDayOfShowSheet('gig-1', vi.fn());
    expect(fetchMyArrival).toHaveBeenCalledWith('gig-1');
    expect(sheet?.my_arrival).toEqual({ arrived_at: '2026-11-10T22:00:00Z', by_manager: false });
    expect(idbStore.putDayOfShow).toHaveBeenCalledWith(expect.objectContaining({ my_arrival: { arrived_at: '2026-11-10T22:00:00Z', by_manager: false } }));
  });

  it('keeps an arrival still waiting to be sent over what the server has', async () => {
    setOnline(true);
    const waiting = { arrived_at: '2026-11-10T22:42:00Z', by_manager: false, pending: true };
    (idbStore.getDayOfShow as any).mockResolvedValue({ gig_id: 'gig-1', saved_at: 1, my_arrival: waiting });
    expect((await loadDayOfShowSheet('gig-1', vi.fn()))?.my_arrival).toEqual(waiting);
    expect(fetchMyArrival).not.toHaveBeenCalled();
  });

  it('a sheet still loads when the arrival cannot be read, keeping what the phone had', async () => {
    setOnline(true);
    const had = { arrived_at: '2026-11-10T22:00:00Z', by_manager: false };
    (idbStore.getDayOfShow as any).mockResolvedValue({ gig_id: 'gig-1', saved_at: 1, my_arrival: had });
    vi.mocked(fetchMyArrival).mockRejectedValueOnce(new Error('network'));
    const sheet = await loadDayOfShowSheet('gig-1', vi.fn());
    expect(sheet?.venue?.name).toBe('Test Hall');
    expect(sheet?.my_arrival).toEqual(had);
  });

  // #458 part 3: Admins and Managers see their crew's arrival times, kept on the phone's copy.
  it("adds the crew's arrival times the signed-in person can see", async () => {
    setOnline(true);
    (idbStore.getDayOfShow as any).mockResolvedValue(undefined);
    vi.mocked(fetchCrewArrivals).mockResolvedValueOnce([{ user_id: 'u1', arrived_at: '2026-11-10T22:00:00Z' }]);
    const sheet = await loadDayOfShowSheet('gig-1', vi.fn());
    expect(sheet?.crew_arrivals).toEqual([{ user_id: 'u1', arrived_at: '2026-11-10T22:00:00Z' }]);
    expect(idbStore.putDayOfShow).toHaveBeenCalledWith(expect.objectContaining({ crew_arrivals: [{ user_id: 'u1', arrived_at: '2026-11-10T22:00:00Z' }] }));
  });

  it('keeps the last crew times the phone had when they cannot be read', async () => {
    setOnline(true);
    const had = [{ user_id: 'u1', arrived_at: '2026-11-10T22:00:00Z' }];
    (idbStore.getDayOfShow as any).mockResolvedValue({ gig_id: 'gig-1', saved_at: 1, crew_arrivals: had });
    vi.mocked(fetchCrewArrivals).mockRejectedValueOnce(new Error('network'));
    expect((await loadDayOfShowSheet('gig-1', vi.fn()))?.crew_arrivals).toEqual(had);
  });

  // #466: other organizations' crew, for Admins and Managers of any organization on the gig.
  it("adds other organizations' crew to the fresh sheet as crew_others", async () => {
    setOnline(true);
    (idbStore.getDayOfShow as any).mockResolvedValue(undefined);
    vi.mocked(fetchGigCrewRoster).mockResolvedValueOnce([{ assignment_id: 'zz', first_name: 'Sam', role_name: 'Tech', user_id: 'u9', organization_id: 'org-b' } as any]);
    const sheet = await loadDayOfShowSheet('gig-1', vi.fn());
    expect(fetchGigCrewRoster).toHaveBeenCalledWith('gig-1');
    expect(sheet?.crew_others?.map((c) => c.key)).toEqual(['roster-zz']);
    expect(idbStore.putDayOfShow).toHaveBeenCalledWith(expect.objectContaining({ crew_others: expect.any(Array) }));
  });

  it("keeps the last other-organization crew the phone had when they cannot be read", async () => {
    setOnline(true);
    const had = [{ key: 'roster-old', name: 'Sam', role: 'Tech' }];
    (idbStore.getDayOfShow as any).mockResolvedValue({ gig_id: 'gig-1', saved_at: 1, crew_others: had });
    vi.mocked(fetchGigCrewRoster).mockRejectedValueOnce(new Error('network'));
    const sheet = await loadDayOfShowSheet('gig-1', vi.fn());
    expect(sheet?.venue?.name).toBe('Test Hall');
    expect(sheet?.crew_others).toEqual(had);
  });

  // #453: a sheet asked for the person's arrival, the crew's arrivals and the other organizations' crew one after another; they do not
  // depend on each other, so all three are asked for together.
  it('asks for the arrival, the crew arrivals and the other crew together, not one after another', async () => {
    setOnline(true);
    (idbStore.getDayOfShow as any).mockResolvedValue(undefined);
    const open: Array<() => void> = [];
    const hold = <T,>(value: T) => new Promise<T>((resolve) => { open.push(() => resolve(value)); });
    vi.mocked(fetchMyArrival).mockImplementationOnce(() => hold(null));
    vi.mocked(fetchCrewArrivals).mockImplementationOnce(() => hold([]));
    vi.mocked(fetchGigCrewRoster).mockImplementationOnce(() => hold([]));
    const loading = loadDayOfShowSheet('gig-1', vi.fn());
    await vi.waitFor(() => expect(open.length).toBe(3), { timeout: 500 }); // all three in flight before any answers
    open.forEach((release) => release());
    const sheet = await loading;
    expect(sheet?.gig_id).toBe('gig-1');
  });

  it('offline, returns the saved copy without asking the server', async () => {
    setOnline(false);
    const saved = { gig_id: 'gig-1', saved_at: 1 };
    (idbStore.getDayOfShow as any).mockResolvedValue(saved);
    expect(await loadDayOfShowSheet('gig-1', vi.fn())).toBe(saved);
    expect(getGig).not.toHaveBeenCalled();
    setOnline(true);
  });

  it('offline with nothing saved, returns null', async () => {
    setOnline(false);
    (idbStore.getDayOfShow as any).mockResolvedValue(undefined);
    expect(await loadDayOfShowSheet('gig-1', vi.fn())).toBeNull();
    setOnline(true);
  });

  it('keeps the saved copy when the server cannot be reached (poor signal)', async () => {
    setOnline(true);
    const saved = { gig_id: 'gig-1', saved_at: 1 };
    (idbStore.getDayOfShow as any).mockResolvedValue(saved);
    (getAllGigContacts as any).mockRejectedValue(new Error('Failed to fetch'));
    expect(await loadDayOfShowSheet('gig-1', vi.fn())).toBe(saved);
    expect(idbStore.putDayOfShow).not.toHaveBeenCalled();
  });

  it('with nothing saved, a failed load is an error', async () => {
    setOnline(true);
    (idbStore.getDayOfShow as any).mockResolvedValue(undefined);
    (getGig as any).mockRejectedValue(new Error('Failed to fetch'));
    await expect(loadDayOfShowSheet('gig-1', vi.fn())).rejects.toThrow('Failed to fetch');
  });
});

describe('pruneDayOfShow', () => {
  it('removes sheets for gigs that ended more than a day ago', async () => {
    const now = new Date('2026-11-10T12:00:00Z').getTime();
    (idbStore.getAllDayOfShow as any).mockResolvedValue([
      { gig_id: 'old', gig: { end: '2026-11-09T06:00:00Z', start: '2026-11-09T01:00:00Z' } },
      { gig_id: 'recent', gig: { end: '2026-11-10T06:00:00Z', start: '2026-11-10T01:00:00Z' } },
      { gig_id: 'soon', gig: { end: '2026-11-12T06:00:00Z', start: '2026-11-12T01:00:00Z' } },
    ]);
    await pruneDayOfShow(now);
    expect(idbStore.deleteDayOfShow).toHaveBeenCalledTimes(1);
    expect(idbStore.deleteDayOfShow).toHaveBeenCalledWith('old');
  });

  it("removes those gigs' saved documents too", async () => {
    vi.mocked(removeSavedDocumentsForGig).mockClear();
    const now = new Date('2026-11-10T12:00:00Z').getTime();
    (idbStore.getAllDayOfShow as any).mockResolvedValue([
      { gig_id: 'old', gig: { end: '2026-11-09T06:00:00Z', start: '2026-11-09T01:00:00Z' } },
      { gig_id: 'soon', gig: { end: '2026-11-12T06:00:00Z', start: '2026-11-12T01:00:00Z' } },
    ]);
    await pruneDayOfShow(now);
    expect(removeSavedDocumentsForGig).toHaveBeenCalledTimes(1);
    expect(removeSavedDocumentsForGig).toHaveBeenCalledWith('old');
  });
});

// Plan #445 (A1b): a gig the person saves on the phone is kept until they remove it, or 30 days
// after it ends; sheets saved automatically still go a day after the gig.
describe('pruneDayOfShow: sheets the person saved', () => {
  const now = new Date('2026-11-10T12:00:00Z').getTime();
  it('keeps a saved sheet until 30 days after its gig, then removes it and its documents', async () => {
    vi.mocked(idbStore.deleteDayOfShow).mockClear();
    vi.mocked(removeSavedDocumentsForGig).mockClear();
    (idbStore.getAllDayOfShow as any).mockResolvedValue([
      { gig_id: 'kept-recent', kept: true, gig: { end: '2026-10-20T06:00:00Z', start: '2026-10-20T01:00:00Z' } },
      { gig_id: 'kept-old', kept: true, gig: { end: '2026-10-09T06:00:00Z', start: '2026-10-09T01:00:00Z' } },
      { gig_id: 'auto-old', gig: { end: '2026-11-08T06:00:00Z', start: '2026-11-08T01:00:00Z' } },
    ]);
    await pruneDayOfShow(now);
    expect(vi.mocked(idbStore.deleteDayOfShow).mock.calls.map((c) => c[0]).sort()).toEqual(['auto-old', 'kept-old']);
    expect(removeSavedDocumentsForGig).toHaveBeenCalledWith('kept-old');
  });
});

// Smoke fix (#445): saving a gig that ended long ago must not be pruned at once. A kept sheet stays
// until 30 days after the later of the gig's end and the day it was saved.
describe('pruneDayOfShow: a past gig the person saved', () => {
  const now = new Date('2026-11-10T12:00:00Z').getTime();
  const DAY = 24 * 60 * 60 * 1000;
  const oldGig = { end: '2026-10-09T06:00:00Z', start: '2026-10-09T01:00:00Z' };
  const run = async (sheets: any[], at = now) => {
    vi.mocked(idbStore.deleteDayOfShow).mockClear();
    (idbStore.getAllDayOfShow as any).mockResolvedValue(sheets);
    await pruneDayOfShow(at);
    return vi.mocked(idbStore.deleteDayOfShow).mock.calls.map((c) => c[0]);
  };

  it('survives a prune the day it was saved', async () => {
    expect(await run([{ gig_id: 'a', kept: true, kept_at: now, gig: oldGig }])).toEqual([]);
  });

  it('goes 30 days after it was saved', async () => {
    const sheets = [{ gig_id: 'a', kept: true, kept_at: now, gig: oldGig }];
    expect(await run(sheets, now + 29 * DAY)).toEqual([]);
    expect(await run(sheets, now + 31 * DAY)).toEqual(['a']);
  });

  it('still goes 30 days after a gig that ended after it was saved', async () => {
    const gig = { end: '2026-11-20T06:00:00Z', start: '2026-11-20T01:00:00Z' };
    const sheets = [{ gig_id: 'a', kept: true, kept_at: now, gig }];
    expect(await run(sheets, new Date('2026-12-19T00:00:00Z').getTime())).toEqual([]);
    expect(await run(sheets, new Date('2026-12-21T00:00:00Z').getTime())).toEqual(['a']);
  });

  it('a sheet kept before kept_at was stored counts from when it was last saved', async () => {
    expect(await run([{ gig_id: 'a', kept: true, saved_at: now - DAY, gig: oldGig }])).toEqual([]);
  });
});

// #447 review: viewing a sheet saves it; one only viewed, outside the save-ahead window, goes after 7 days.
describe('pruneDayOfShow: sheets only viewed', () => {
  const now = new Date('2026-11-10T12:00:00Z').getTime();
  const DAY = 24 * 60 * 60 * 1000;
  it('removes a viewed sheet for a later gig after 7 days, but not a kept one or one for a gig coming up', async () => {
    vi.mocked(idbStore.deleteDayOfShow).mockClear();
    (idbStore.getAllDayOfShow as any).mockResolvedValue([
      { gig_id: 'viewed-old', saved_at: now - 8 * DAY, gig: { start: '2026-12-20T20:00:00Z', end: '2026-12-20T23:00:00Z', status: 'Booked' } },
      { gig_id: 'viewed-recent', saved_at: now - 2 * DAY, gig: { start: '2026-12-20T20:00:00Z', end: '2026-12-20T23:00:00Z', status: 'Booked' } },
      { gig_id: 'kept-old', kept: true, saved_at: now - 8 * DAY, gig: { start: '2026-12-20T20:00:00Z', end: '2026-12-20T23:00:00Z', status: 'Booked' } },
      { gig_id: 'tomorrow-old', saved_at: now - 8 * DAY, gig: { start: '2026-11-11T02:00:00Z', end: '2026-11-11T05:00:00Z', status: 'Booked' } },
    ]);
    await pruneDayOfShow(now);
    expect(vi.mocked(idbStore.deleteDayOfShow).mock.calls.map((c) => c[0])).toEqual(['viewed-old']);
  });
});

describe('keepDayOfShowSheet and forgetDayOfShowSheet', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setOnline(true);
    (getGig as any).mockResolvedValue(GIG);
    (getAllGigContacts as any).mockResolvedValue(CONTACTS);
    (getEntityAttachments as any).mockResolvedValue([
      ...DOCS,
      { id: 'att-2', file_name: 'rider.docx', file_path: 'org/att-2.docx' },
      { id: 'att-3', file_name: 'map.png', file_path: 'org/att-3.png' },
    ]);
    (idbStore.getAllDayOfShow as any).mockResolvedValue([]);
    (idbStore.getDayOfShow as any).mockResolvedValue(undefined);
    vi.mocked(saveDayOfShowDocument).mockResolvedValue({ saved: true });
  });

  it('saving a sheet also asks for the arrival, the crew arrivals and the other crew together', async () => {
    setOnline(true);
    (idbStore.getDayOfShow as any).mockResolvedValue(undefined);
    const open: Array<() => void> = [];
    const hold = <T,>(value: T) => new Promise<T>((resolve) => { open.push(() => resolve(value)); });
    vi.mocked(fetchMyArrival).mockImplementationOnce(() => hold(null));
    vi.mocked(fetchCrewArrivals).mockImplementationOnce(() => hold([]));
    vi.mocked(fetchGigCrewRoster).mockImplementationOnce(() => hold([]));
    const saving = keepDayOfShowSheet('gig-1');
    await vi.waitFor(() => expect(open.length).toBe(3), { timeout: 500 });
    open.forEach((release) => release());
    await saving;
  });

  it("saves the sheet as kept, with its PDFs and images", async () => {
    const result = await keepDayOfShowSheet('gig-1');
    expect(idbStore.putDayOfShow).toHaveBeenLastCalledWith(expect.objectContaining({ gig_id: 'gig-1', kept: true, kept_at: expect.any(Number) }));
    expect(vi.mocked(saveDayOfShowDocument).mock.calls.map((c) => c[1].id)).toEqual(['att-1', 'att-3']);
    expect(result).toEqual({ roomShort: false });
  });

  it("says when the phone hasn't room for all its documents", async () => {
    vi.mocked(saveDayOfShowDocument).mockResolvedValueOnce({ saved: true }).mockResolvedValueOnce({ saved: false, reason: 'phone-full' });
    expect(await keepDayOfShowSheet('gig-1')).toEqual({ roomShort: true });
  });

  it('needs a connection', async () => {
    setOnline(false);
    await expect(keepDayOfShowSheet('gig-1')).rejects.toThrow();
    setOnline(true);
  });

  it('a refresh keeps it kept', async () => {
    (idbStore.getDayOfShow as any).mockResolvedValue({ gig_id: 'gig-1', saved_at: 1, kept: true, kept_at: 5 });
    await loadDayOfShowSheet('gig-1', vi.fn());
    expect(idbStore.putDayOfShow).toHaveBeenLastCalledWith(expect.objectContaining({ gig_id: 'gig-1', kept: true, kept_at: 5 }));
  });

  it('Remove takes the sheet and its documents off the phone', async () => {
    await forgetDayOfShowSheet('gig-1');
    expect(idbStore.deleteDayOfShow).toHaveBeenCalledWith('gig-1');
    expect(removeSavedDocumentsForGig).toHaveBeenCalledWith('gig-1');
  });
});

describe('shouldSaveAhead', () => {
  const now = new Date('2026-11-10T12:00:00Z');
  it('saves a gig on today or starting within 24 hours', () => {
    expect(shouldSaveAhead({ ...GIG, start: '2026-11-11T10:00:00Z', end: '2026-11-11T14:00:00Z' }, now)).toBe(true);
    expect(shouldSaveAhead({ ...GIG, start: '2026-11-10T11:00:00Z', end: '2026-11-10T14:00:00Z' }, now)).toBe(true);
  });
  it('does not save one further out, ended, or cancelled', () => {
    expect(shouldSaveAhead({ ...GIG, start: '2026-11-12T20:00:00Z', end: '2026-11-12T23:00:00Z' }, now)).toBe(false);
    expect(shouldSaveAhead({ ...GIG, start: '2026-11-10T01:00:00Z', end: '2026-11-10T05:00:00Z' }, now)).toBe(false);
    expect(shouldSaveAhead({ ...GIG, start: '2026-11-10T14:00:00Z', status: 'Cancelled' }, now)).toBe(false);
  });
});

describe('loadTodayCandidates', () => {
  beforeEach(() => vi.clearAllMocks());

  it("Staff: the person's own assigned gigs (device copy first)", async () => {
    setOnline(true);
    (loadMyUpcomingAssignments as any).mockImplementation(async (onCached: any) => {
      onCached([{ gig: { id: 'cached' } }]);
      return [{ gig: { id: 'g1', title: 'A' } }, { gig: { id: 'g2', title: 'B' } }];
    });
    const onCached = vi.fn();
    const gigs = await loadTodayCandidates({ role: 'Staff', orgId: 'org-1' }, onCached);
    expect(onCached).toHaveBeenCalledWith([expect.objectContaining({ id: 'cached' })]);
    expect(gigs.map((g) => g.id)).toEqual(['g1', 'g2']);
    expect(packingListService.fetchUpcomingGigs).not.toHaveBeenCalled();
  });

  it("Admin and Manager: the selected organization's gigs only", async () => {
    setOnline(true);
    (packingListService.fetchUpcomingGigs as any).mockResolvedValue([
      { id: 'mine', participants: [{ organization_id: 'org-1' }] },
      { id: 'other', participants: [{ organization_id: 'org-2' }] },
    ]);
    const gigs = await loadTodayCandidates({ role: 'Manager', orgId: 'org-1' }, vi.fn());
    expect(gigs.map((g) => g.id)).toEqual(['mine']);
  });

  it('Admin and Manager offline: the gigs saved on the device', async () => {
    setOnline(false);
    (idbStore.getGigs as any).mockResolvedValue([
      { id: 'mine', participants: [{ organization_id: 'org-1' }] },
      { id: 'other', participants: [{ organization_id: 'org-2' }] },
    ]);
    const gigs = await loadTodayCandidates({ role: 'Admin', orgId: 'org-1' }, vi.fn());
    expect(gigs.map((g) => g.id)).toEqual(['mine']);
    expect(packingListService.fetchUpcomingGigs).not.toHaveBeenCalled();
    setOnline(true);
  });

  it('Admin and Manager: falls back to the device copy when the server cannot be reached', async () => {
    setOnline(true);
    (packingListService.fetchUpcomingGigs as any).mockRejectedValue(new Error('Failed to fetch'));
    (idbStore.getGigs as any).mockResolvedValue([{ id: 'mine', participants: [{ organization_id: 'org-1' }] }]);
    const gigs = await loadTodayCandidates({ role: 'Admin', orgId: 'org-1' }, vi.fn());
    expect(gigs.map((g) => g.id)).toEqual(['mine']);
  });
});
