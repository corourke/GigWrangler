import { describe, it, expect, vi } from 'vitest';
import { desiredPrepEvents, planPrepSync, prepEventId, reconcilePrepEvents, removePrepEventsForAllUsers, type LedgerRow, type DesiredPrepEvent } from './prepCalendarEvents';
import { prepCalendarItems } from '../../../../../src/utils/prepCalendarItems';

// #513: a Prep entry outside its gig's own start and end is its own Google Calendar event, "<gig> · <entry>", for each connected
// person; editing the entry updates it, deleting it (or moving it inside the gig, or cancelling the gig) removes it.
const NY = 'America/New_York';
const gig = { id: 'g1', title: 'Demo Festival', start: '2026-07-11T18:00:00Z', end: '2026-07-11T22:00:00Z', timezone: NY, status: 'Booked' };
const entry = (id: string, start: string, end: string | null, name = 'Load-in prep') => ({ id, gig_id: 'g1', activity_type: name, start_time: start, end_time: end });
const UUID_A = '3f2b8c1e-5d4a-4e7b-9c1d-0a1b2c3d4e5f';
const LINK = 'https://app.example/gigs/g1';

describe('prepEventId', () => {
  it('is "prep" plus the entry id without hyphens, and Google accepts it (base32hex: a-v and 0-9, 5 to 1024 characters)', () => {
    const id = prepEventId(UUID_A);
    expect(id).toBe('prep3f2b8c1e5d4a4e7b9c1d0a1b2c3d4e5f');
    expect(id).toMatch(/^[a-v0-9]{5,1024}$/);
  });
  it('never contains a letter past v, whatever the uuid (hex only uses a-f)', () => {
    for (const u of ['ffffffff-ffff-ffff-ffff-ffffffffffff', '00000000-0000-0000-0000-000000000000', 'ABCDEF12-3456-7890-ABCD-EF1234567890']) {
      expect(prepEventId(u)).toMatch(/^[a-v0-9]{5,1024}$/);
    }
  });
});

describe('desiredPrepEvents', () => {
  it('makes a timed event for an entry before the gig: "gig · entry", in the gig\'s time zone, with a link, no notes', () => {
    const events = desiredPrepEvents(gig, [entry(UUID_A, '2026-07-10T14:00:00Z', '2026-07-10T16:00:00Z')], LINK);
    expect(events).toHaveLength(1);
    expect(events[0].entryId).toBe(UUID_A);
    expect(events[0].eventId).toBe(prepEventId(UUID_A));
    expect(events[0].body).toEqual({
      summary: 'Demo Festival · Load-in prep',
      description: `Prep for Demo Festival\n\n[View in GigWrangler](${LINK})`,
      start: { dateTime: '2026-07-10T14:00:00.000Z', timeZone: NY },
      end: { dateTime: '2026-07-10T16:00:00.000Z', timeZone: NY },
      status: 'confirmed',
    });
  });

  it('skips an entry entirely inside the gig, and one with no end counts as an hour', () => {
    expect(desiredPrepEvents(gig, [entry('e1', '2026-07-11T19:00:00Z', '2026-07-11T20:00:00Z')], LINK)).toEqual([]);
    const late = desiredPrepEvents(gig, [entry('e2', '2026-07-11T21:30:00Z', null)], LINK); // 21:30 to 22:30: reaches past the end
    expect(late).toHaveLength(1);
    expect(late[0].body.end.dateTime).toBe('2026-07-11T22:30:00.000Z');
  });

  it('a Cancelled gig has no prep events', () => {
    expect(desiredPrepEvents({ ...gig, status: 'Cancelled' }, [entry(UUID_A, '2026-07-10T14:00:00Z', '2026-07-10T16:00:00Z')], LINK)).toEqual([]);
  });

  it('the hash changes when the entry or the gig changes, and not otherwise', () => {
    const a = desiredPrepEvents(gig, [entry(UUID_A, '2026-07-10T14:00:00Z', '2026-07-10T16:00:00Z')], LINK)[0];
    const same = desiredPrepEvents(gig, [entry(UUID_A, '2026-07-10T14:00:00Z', '2026-07-10T16:00:00Z')], LINK)[0];
    const moved = desiredPrepEvents(gig, [entry(UUID_A, '2026-07-10T15:00:00Z', '2026-07-10T16:00:00Z')], LINK)[0];
    const renamed = desiredPrepEvents({ ...gig, title: 'Other Title' }, [entry(UUID_A, '2026-07-10T14:00:00Z', '2026-07-10T16:00:00Z')], LINK)[0];
    expect(same.hash).toBe(a.hash);
    expect(moved.hash).not.toBe(a.hash);
    expect(renamed.hash).not.toBe(a.hash);
  });

  it('agrees with the app calendar about which entries are off the gig\'s span (timed and all-day gigs)', () => {
    const cases = [
      { g: gig, e: entry('a1', '2026-07-10T14:00:00Z', '2026-07-10T16:00:00Z') },
      { g: gig, e: entry('a2', '2026-07-11T19:00:00Z', '2026-07-11T20:00:00Z') },
      { g: gig, e: entry('a3', '2026-07-11T21:00:00Z', '2026-07-11T23:30:00Z') },
      { g: gig, e: entry('a4', '2026-07-11T22:00:00Z', null) },
      { g: { ...gig, start: '2026-07-11T12:00:00Z', end: '2026-07-11T12:00:00Z', all_day: true }, e: entry('a5', '2026-07-11T14:00:00Z', '2026-07-11T15:00:00Z') },
      { g: { ...gig, start: '2026-07-11T12:00:00Z', end: '2026-07-11T12:00:00Z', all_day: true }, e: entry('a6', '2026-07-10T14:00:00Z', '2026-07-10T15:00:00Z') },
      { g: { ...gig, start: '2026-07-11T12:00:00Z', end: '2026-07-13T12:00:00Z', all_day: true }, e: entry('a7', '2026-07-14T03:00:00Z', '2026-07-14T05:00:00Z') },
    ];
    for (const { g, e } of cases) {
      const app = prepCalendarItems([g], [e]).length > 0;
      expect(desiredPrepEvents(g, [e], LINK).length > 0, `entry ${e.id}`).toBe(app);
    }
  });
});

describe('planPrepSync', () => {
  const want = (id: string, hash = 'h'): DesiredPrepEvent => ({ entryId: id, eventId: prepEventId(id), hash, body: {} as any });
  const row = (id: string, hash = 'h', status: LedgerRow['sync_status'] = 'synced'): LedgerRow => ({ entry_id: id, google_event_id: prepEventId(id), content_hash: hash, sync_status: status });

  it('creates what is new, updates what changed or failed, removes what is gone, and leaves the rest', () => {
    const plan = planPrepSync([want('new'), want('same'), want('changed', 'h2'), want('failed')], [row('same'), row('changed', 'h1'), row('failed', 'h', 'failed'), row('gone')]);
    expect(plan.create.map((d) => d.entryId)).toEqual(['new']);
    expect(plan.update.map((d) => d.entryId).sort()).toEqual(['changed', 'failed']);
    expect(plan.remove.map((r) => r.entry_id)).toEqual(['gone']);
  });

  it('an entry moved inside the gig (no longer desired) is removed, and one moved outside again is created again', () => {
    expect(planPrepSync([], [row('moved')]).remove.map((r) => r.entry_id)).toEqual(['moved']);
    expect(planPrepSync([want('moved')], []).create.map((d) => d.entryId)).toEqual(['moved']);
  });
});

describe('reconcilePrepEvents (Google is mocked)', () => {
  const body = { summary: 's', description: 'd', start: { dateTime: 'x', timeZone: 'UTC' }, end: { dateTime: 'y', timeZone: 'UTC' }, status: 'confirmed' as const };
  const want = (id: string): DesiredPrepEvent => ({ entryId: id, eventId: prepEventId(id), hash: `h-${id}`, body });
  const row = (id: string): LedgerRow => ({ entry_id: id, google_event_id: prepEventId(id), content_hash: 'old', sync_status: 'synced' });
  const reply = (status: number, json: unknown = {}) => ({ ok: status >= 200 && status < 300, status, json: async () => json, body: { cancel: async () => {} } }) as any;
  const run = async (fetchFn: any, plan: { create?: DesiredPrepEvent[]; update?: DesiredPrepEvent[]; remove?: LedgerRow[] }, logs: unknown[] = []) =>
    reconcilePrepEvents({
      calendarId: 'cal@example.test', accessToken: 'tok-secret-123', fetchFn, log: (event, data) => logs.push({ event, data }),
      plan: { create: plan.create ?? [], update: plan.update ?? [], remove: plan.remove ?? [] },
    });

  it('creates with the event id we chose; a 409 (the event once existed) becomes a PUT that restores it as confirmed', async () => {
    const calls: { url: string; method: string; body: any }[] = [];
    const fetchFn = vi.fn(async (url: string, init: any) => {
      calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : undefined });
      return init.method === 'POST' ? reply(409, { error: { code: 409 } }) : reply(200, { id: prepEventId('e1') });
    });
    const out = await run(fetchFn, { create: [want('e1')] });
    expect(calls.map((c) => c.method)).toEqual(['POST', 'PUT']);
    expect(calls[0].body.id).toBe(prepEventId('e1'));
    expect(calls[1].url).toContain(`/events/${prepEventId('e1')}`);
    expect(calls[1].body.status).toBe('confirmed');
    expect(out.upserts).toEqual([expect.objectContaining({ entry_id: 'e1', google_event_id: prepEventId('e1'), content_hash: 'h-e1', sync_status: 'synced' })]);
  });

  it('updates with PUT, removes with DELETE (404 and 410 count as removed), and reports what to write to the ledger', async () => {
    const fetchFn = vi.fn(async (_url: string, init: any) => (init.method === 'DELETE' ? reply(410) : reply(200, { id: 'x' })));
    const out = await run(fetchFn, { update: [want('u1')], remove: [row('r1')] });
    expect(fetchFn.mock.calls.map((c: any[]) => c[1].method)).toEqual(['PUT', 'DELETE']);
    expect(out.upserts.map((u) => u.entry_id)).toEqual(['u1']);
    expect(out.deletes).toEqual(['r1']);
  });

  it('a refusal (403) marks that entry failed with a short message and carries on', async () => {
    const fetchFn = vi.fn(async (_url: string, init: any) => (init.method === 'POST' && JSON.parse(init.body).summary ? reply(403) : reply(200)));
    const out = await run(fetchFn, { create: [want('a'), want('b')] });
    expect(out.upserts.map((u) => u.sync_status)).toEqual(['failed', 'failed']);
    expect(out.upserts[0].sync_error).toBe('No permission to change events in this calendar');
  });

  it('a rate limit (429) or a Google error (5xx) stops the run and leaves the rest pending for the next sync', async () => {
    const fetchFn = vi.fn(async () => reply(429));
    const out = await run(fetchFn, { create: [want('a'), want('b'), want('c')] });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(out.stopped).toBe(true);
    expect(out.upserts).toEqual([]);
  });

  it('never puts the access token, an Authorization header or a refresh token in a log line or an error message', async () => {
    const logs: unknown[] = [];
    const fetchFn = vi.fn(async () => reply(500, { error: { message: 'Bearer tok-secret-123 rejected' } }));
    const out = await run(fetchFn, { create: [want('a')], remove: [row('r')] }, logs);
    const everything = JSON.stringify({ logs, out });
    expect(everything).not.toMatch(/tok-secret-123|Bearer|Authorization|refresh/i);
  });
});

// Forge's dev test of #662: deleting a gig removes its Prep events from EVERY connected person's calendar (each with their own
// connection), not only the person who deleted it; a person whose connection is gone does not block the others.
describe('removePrepEventsForAllUsers (Google is mocked)', () => {
  const reply = (status: number) => ({ ok: status >= 200 && status < 300, status, json: async () => ({}), body: { cancel: async () => {} } }) as any;
  const row = (id: string): LedgerRow => ({ entry_id: id, google_event_id: prepEventId(id), content_hash: 'h', sync_status: 'synced' });
  const byUser = new Map([['user-a', [row('e1'), row('e2')]], ['user-b', [row('e1'), row('e3')]]]);
  const connection = (user: string) => ({ accessToken: `token-of-${user}-secret`, calendarId: `cal-${user}@example.test` });

  it('deletes each person\'s events from their own calendar with their own token', async () => {
    const calls: { user: string; url: string; auth: string }[] = [];
    const fetchFn = vi.fn(async (url: string, init: any) => {
      calls.push({ user: /token-of-(user-[ab])/.exec(init.headers.Authorization)![1], url, auth: init.headers.Authorization });
      return reply(204);
    });
    const out = await removePrepEventsForAllUsers({ rowsByUser: byUser, connectionFor: async (u) => connection(u), fetchFn });
    expect(calls).toHaveLength(4);
    for (const c of calls) expect(c.url).toContain(`cal-${c.user}%40example.test`);
    expect(calls.filter((c) => c.user === 'user-a').map((c) => c.url.split('/events/')[1])).toEqual([prepEventId('e1'), prepEventId('e2')]);
    expect(out.removed).toEqual({ 'user-a': ['e1', 'e2'], 'user-b': ['e1', 'e3'] });
    expect(out.skipped).toEqual([]);
  });

  it('a person with no connection (revoked or gone) is skipped and logged without the token; the others still go', async () => {
    const logs: { event: string; data: Record<string, unknown> }[] = [];
    const fetchFn = vi.fn(async () => reply(204));
    const out = await removePrepEventsForAllUsers({
      rowsByUser: byUser,
      connectionFor: async (u) => { if (u === 'user-a') throw new Error('revoked'); return connection(u); },
      fetchFn, log: (event, data) => logs.push({ event, data }),
    });
    expect(out.removed).toEqual({ 'user-b': ['e1', 'e3'] });
    expect(out.skipped).toEqual(['user-a']);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(logs)).not.toContain('secret');
    expect(logs.map((l) => l.event)).toContain('calendar.prep_remove_skipped');
  });

  it('a person with no calendar chosen is skipped', async () => {
    const fetchFn = vi.fn(async () => reply(204));
    const out = await removePrepEventsForAllUsers({ rowsByUser: byUser, connectionFor: async () => null, fetchFn });
    expect(out.skipped).toEqual(['user-a', 'user-b']);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('Google asking to slow down (429) or failing (5xx) stops that person only', async () => {
    const fetchFn = vi.fn(async (_url: string, init: any) => (init.headers.Authorization.includes('user-a') ? reply(429) : reply(204)));
    const out = await removePrepEventsForAllUsers({ rowsByUser: byUser, connectionFor: async (u) => connection(u), fetchFn });
    expect(out.removed).toEqual({ 'user-b': ['e1', 'e3'] });
    expect(out.stopped).toEqual(['user-a']);
    // user-a: one call, then no more for that person
    expect(fetchFn.mock.calls.filter((c: any[]) => c[1].headers.Authorization.includes('user-a'))).toHaveLength(1);
  });

  it('an event already gone (404, 410) counts as removed', async () => {
    const fetchFn = vi.fn(async () => reply(410));
    const out = await removePrepEventsForAllUsers({ rowsByUser: new Map([['user-a', [row('e1')]]]), connectionFor: async (u) => connection(u), fetchFn });
    expect(out.removed).toEqual({ 'user-a': ['e1'] });
  });
});
