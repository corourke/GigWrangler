import { vi, describe, it, expect, beforeEach } from 'vitest';
import { createClient } from '../utils/supabase/client';

vi.mock('../utils/supabase/client', () => ({ createClient: vi.fn() }));

// Per-item counts come from the needs loader; each test sets what it returns.
const needs = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock('./equipmentNeeds.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./equipmentNeeds.service')>();
  return { ...actual, loadEquipmentNeeds: needs.load };
});
const noNeeds = () => ({ ctx: { kits: new Map(), lines: new Map(), assetItem: new Map() }, counts: new Map(), lotHas: new Map() });

type Row = Record<string, any>;
/** A fake client over in-memory tables: select, eq, neq, in, is, not, lte, gte, order, range. */
function fakeDb(tables: Record<string, Row[]>, log: string[] = []) {
  return {
    from: (name: string) => {
      log.push(name);
      let out = tables[name] ?? [];
      const q: any = {
        select: () => q,
        eq: (c: string, v: any) => { out = out.filter((r) => r[c] === v); return q; },
        neq: (c: string, v: any) => { out = out.filter((r) => r[c] !== v); return q; },
        in: (c: string, v: any[]) => { out = out.filter((r) => v.includes(r[c])); return q; },
        is: (c: string, v: any) => { out = out.filter((r) => (r[c] ?? null) === v); return q; },
        not: () => q,
        lte: (c: string, v: any) => { out = out.filter((r) => r[c] <= v); return q; },
        gte: (c: string, v: any) => { out = out.filter((r) => r[c] >= v); return q; },
        order: () => q, range: () => q,
        then: (res: any, rej: any) => Promise.resolve({ data: out, error: null }).then(res, rej),
      };
      return q;
    },
  };
}
const use = (tables: Record<string, Row[]>, log: string[] = []) => (createClient as any).mockReturnValue(fakeDb(tables, log));

const prep = (id: string, gig_id: string, start: string, end: string) => ({ id, gig_id, entry_type: 'prep', activity_type: 'Equipment check', start_time: start, end_time: end });
const SHOW = { start: '2026-07-12T19:00:00Z', end: '2026-07-13T04:00:00Z' }; // gig-1, the one checked
const staffTables = (extra: Record<string, Row[]> = {}) => ({
  gig_staff_slots: [{ id: 's1', gig_id: 'gig-1' }],
  gig_staff_assignments: [{ slot_id: 's1', user_id: 'u1', user: { id: 'u1', first_name: 'Sam', last_name: 'Roadie' } }],
  ...extra,
});
const gig2 = (over: Row = {}) => ({
  id: 'gig-2', title: 'Other Gig', status: 'Booked', start: '2026-07-20T19:00:00Z', end: '2026-07-21T04:00:00Z',
  staff_slots: [{ assignments: [{ user_id: 'u1', user: { id: 'u1', first_name: 'Sam', last_name: 'Roadie' } }] }],
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
  needs.load.mockResolvedValue(noNeeds());
});

describe('Prep windows: the staff check (#503)', () => {
  const check = async () => (await import('./conflictDetection.service')).checkStaffConflicts('gig-1', SHOW.start, SHOW.end, 'America/New_York');

  it('reports a clash through another gig\'s Prep window, found even though that gig\'s span is elsewhere', async () => {
    use(staffTables({
      gigs: [gig2()],
      gig_schedule_entries: [prep('p', 'gig-2', '2026-07-12T21:00:00Z', '2026-07-12T23:00:00Z')],
    }));
    const { conflicts } = await check();
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      gig_id: 'gig-2', type: 'staff', start: '2026-07-12T21:00:00.000Z', end: '2026-07-12T23:00:00.000Z',
      prep: { other_gig: { start: '2026-07-12T21:00:00.000Z', end: '2026-07-12T23:00:00.000Z' } },
    });
  });

  it('reports a clash through this gig\'s own Prep window', async () => {
    use(staffTables({
      gigs: [gig2({ id: 'gig-2', start: '2026-07-05T09:00:00Z', end: '2026-07-05T13:00:00Z' })],
      gig_schedule_entries: [prep('mine', 'gig-1', '2026-07-05T10:00:00Z', '2026-07-05T12:00:00Z')],
    }));
    const { conflicts } = await check();
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].prep).toEqual({ this_gig: { start: '2026-07-05T10:00:00.000Z', end: '2026-07-05T12:00:00.000Z' } });
    expect(conflicts[0].start).toBe('2026-07-05T09:00:00Z'); // the other gig's own span, as before
  });

  it('a gig with no Prep entries: the same result as before, not marked, and two small Prep reads in all', async () => {
    const log: string[] = [];
    use(staffTables({ gigs: [gig2({ start: '2026-07-12T20:00:00Z', end: '2026-07-12T23:00:00Z' })] }), log);
    const { conflicts, warnings } = await check();
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).not.toHaveProperty('prep');
    expect(conflicts[0]).toMatchObject({ start: '2026-07-12T20:00:00Z', end: '2026-07-12T23:00:00Z' });
    expect(warnings).toEqual([]);
    expect(log.filter((t) => t === 'gig_schedule_entries')).toHaveLength(2);
  });

  it('a Prep entry inside this gig\'s own span changes nothing', async () => {
    use(staffTables({
      gigs: [gig2()],
      gig_schedule_entries: [prep('in', 'gig-1', '2026-07-12T20:00:00Z', '2026-07-12T21:00:00Z')],
    }));
    expect(await check()).toEqual({ conflicts: [], warnings: [] });
  });

  it('a cancelled gig\'s Prep window is left out, as its span is', async () => {
    use(staffTables({
      gigs: [gig2({ status: 'Cancelled' })],
      gig_schedule_entries: [prep('p', 'gig-2', '2026-07-12T21:00:00Z', '2026-07-12T23:00:00Z')],
    }));
    expect(await check()).toEqual({ conflicts: [], warnings: [] });
  });

  it('when the Prep read fails, the check still runs on the spans', async () => {
    (createClient as any).mockReturnValue({
      from: (t: string) => (t === 'gig_schedule_entries' ? { select: () => { throw new Error('down'); } } : fakeDb(staffTables({ gigs: [gig2({ start: '2026-07-12T20:00:00Z', end: '2026-07-12T23:00:00Z' })] })).from(t)),
    });
    const { conflicts } = await check();
    expect(conflicts).toHaveLength(1);
  });
});

describe('Prep windows: the venue and act check (#503)', () => {
  const orgs = (inactive = false) => [{ role: 'Venue', inactive, organization: { id: 'org-v', name: 'The Hall' } }];
  const tables = (inactive = false) => ({
    gig_participants: [{ gig_id: 'gig-1', organization_id: 'org-v', role: 'Venue', inactive: false }],
    gigs: [{ id: 'gig-2', title: 'Other Gig', status: 'Booked', start: '2026-07-20T19:00:00Z', end: '2026-07-21T04:00:00Z', participants: orgs(inactive) }],
    gig_schedule_entries: [prep('p', 'gig-2', '2026-07-12T21:00:00Z', '2026-07-12T23:00:00Z')],
  });
  const check = async () => (await import('./conflictDetection.service')).checkParticipantConflicts('gig-1', SHOW.start, SHOW.end, 'America/New_York');

  it('reports the venue clash through the other gig\'s Prep window, labelled', async () => {
    use(tables());
    const { conflicts } = await check();
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({ type: 'venue', gig_id: 'gig-2', prep: { other_gig: expect.any(Object) } });
  });

  it('leaves out an organization that is Inactive on the other gig, Prep window or not', async () => {
    use(tables(true));
    expect(await check()).toEqual({ conflicts: [], warnings: [] });
  });
});

describe('Prep windows: the equipment checks (#503)', () => {
  const trio = (kitIds: string[]) => ({
    ctx: {
      kits: new Map(kitIds.map((id) => [id, { id, name: id, is_container: false }])),
      lines: new Map(kitIds.map((id) => [id, [{ equipment_item_id: 'trio', quantity: 4 }]])),
      assetItem: new Map(),
    },
    counts: new Map([['trio', { name: 'Trio', owned: 6, available: 6, inMaintenance: 0, inContainers: 0 }]]),
    lotHas: new Map(),
  });
  const tables = (extra: Row[] = []) => ({
    gig_kit_assignments: [{ gig_id: 'gig-1', kit_id: 'kit-a', organization_id: 'org-1' }],
    gigs: [{
      id: 'gig-2', title: 'Other Gig', status: 'Booked', start: '2026-07-20T19:00:00Z', end: '2026-07-21T04:00:00Z',
      kit_assignments: [{ kit_id: 'kit-b', organization_id: 'org-1', kit: { id: 'kit-b', name: 'kit-b' } }],
    }],
    gig_schedule_entries: [prep('p', 'gig-2', '2026-07-12T21:00:00Z', '2026-07-12T23:00:00Z'), ...extra],
  });

  it('the shortage check counts the other gig\'s kits during its Prep window', async () => {
    needs.load.mockResolvedValue(trio(['kit-a', 'kit-b']));
    use(tables());
    const { checkEquipmentConflicts } = await import('./conflictDetection.service');
    const { conflicts } = await checkEquipmentConflicts('gig-1', SHOW.start, SHOW.end, 'America/New_York', 'org-1');
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].details.items_short[0]).toMatchObject({ item_id: 'trio', needed: 8, available: 6, short: 2 });
    expect(conflicts[0].prep?.other_gig).toBeDefined();
  });

  it('the Availability check counts that gig as overlapping, and the peak is in the Prep window', async () => {
    needs.load.mockResolvedValue(trio(['kit-a', 'kit-b']));
    use(tables());
    const { getEquipmentNeeded } = await import('./conflictDetection.service');
    const result = await getEquipmentNeeded('gig-1', SHOW.start, SHOW.end, 'America/New_York', 'org-1');
    expect(result.overlapping).toBe(1);
    expect(result.rows.map((r) => [r.thisGig, r.overlapping, r.needed, r.status])).toEqual([[4, 4, 8, 'short']]);
  });

  it('this gig\'s own Prep window overlapping another gig is the worst window', async () => {
    needs.load.mockResolvedValue(trio(['kit-a', 'kit-b']));
    const t = tables([prep('mine', 'gig-1', '2026-07-19T10:00:00Z', '2026-07-19T14:00:00Z')]);
    t.gig_schedule_entries = [prep('mine', 'gig-1', '2026-07-20T20:00:00Z', '2026-07-20T22:00:00Z')];
    use(t);
    const { getEquipmentNeeded } = await import('./conflictDetection.service');
    const result = await getEquipmentNeeded('gig-1', SHOW.start, SHOW.end, 'America/New_York', 'org-1');
    expect(result.overlapping).toBe(1);
    expect(result.rows[0]).toMatchObject({ needed: 8, short: 2, status: 'short' });
  });

  it('a gig with no Prep entries: the same rows and overlapping count as before', async () => {
    needs.load.mockResolvedValue(trio(['kit-a', 'kit-b']));
    const t = tables();
    t.gig_schedule_entries = [];
    t.gigs[0].start = '2026-07-12T20:00:00Z';
    t.gigs[0].end = '2026-07-12T23:00:00Z';
    use(t);
    const { getEquipmentNeeded } = await import('./conflictDetection.service');
    const result = await getEquipmentNeeded('gig-1', SHOW.start, SHOW.end, 'America/New_York', 'org-1');
    expect(result.overlapping).toBe(1);
    expect(result.rows.map((r) => [r.thisGig, r.overlapping, r.needed, r.status])).toEqual([[4, 4, 8, 'short']]);
  });
});

describe('Prep windows: the gig list flags (#503)', () => {
  const gigs = [
    { id: 'gig-1', title: 'Gig A', start: SHOW.start, end: SHOW.end },
    { id: 'gig-2', title: 'Gig B', start: '2026-07-20T19:00:00Z', end: '2026-07-21T04:00:00Z' },
  ];
  const tables = (extra: Row[] = []) => ({
    gig_staff_slots: [
      { gig_id: 'gig-1', assignments: [{ user_id: 'u1', user: { id: 'u1', first_name: 'Sam', last_name: 'Roadie' } }] },
      { gig_id: 'gig-2', assignments: [{ user_id: 'u1', user: { id: 'u1', first_name: 'Sam', last_name: 'Roadie' } }] },
    ],
    gig_schedule_entries: extra,
  });

  it('flags both gigs for a clash that exists only through a Prep entry, labelled', async () => {
    use(tables([prep('p', 'gig-2', '2026-07-12T21:00:00Z', '2026-07-12T23:00:00Z')]));
    const { checkAllConflictsForGigs } = await import('./conflictDetection.service');
    const result = await checkAllConflictsForGigs(gigs, 'org-1');
    const staff = result.filter((c) => c.type === 'staff');
    expect(staff.map((c) => c.gig_id).sort()).toEqual(['gig-1', 'gig-2']);
    expect(staff.find((c) => c.gig_id === 'gig-2')).toMatchObject({ prep: { other_gig: expect.any(Object) }, start: '2026-07-12T21:00:00.000Z' });
  });

  it('gigs with no Prep entries and no clash: nothing, as before', async () => {
    use(tables());
    const { checkAllConflictsForGigs } = await import('./conflictDetection.service');
    expect(await checkAllConflictsForGigs(gigs, 'org-1')).toEqual([]);
  });

  it('uses the Prep entries it is given, and reads them once for all gigs when it is not given any', async () => {
    const log: string[] = [];
    use(tables(), log);
    const { checkAllConflictsForGigs } = await import('./conflictDetection.service');
    await checkAllConflictsForGigs(gigs, 'org-1');
    expect(log.filter((t) => t === 'gig_schedule_entries')).toHaveLength(1);
    log.length = 0;
    await checkAllConflictsForGigs(gigs, 'org-1', [prep('p', 'gig-2', '2026-07-12T21:00:00Z', '2026-07-12T23:00:00Z')] as any);
    expect(log).not.toContain('gig_schedule_entries');
  });
});
