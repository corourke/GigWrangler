import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createClient } from '../utils/supabase/client';
import { requireAuth } from '../utils/supabase/auth-utils';
import { getKitUpcomingGigs, duplicateKitForGig } from './kitGigs.service';
import { duplicateKit } from './kit.service';

vi.mock('../utils/supabase/client', () => ({ createClient: vi.fn() }));
vi.mock('../utils/supabase/auth-utils', () => ({ requireAuth: vi.fn() }));
vi.mock('./kit.service', () => ({ duplicateKit: vi.fn() }));

type Call = { table: string; verb: string; payload?: any; ops: [string, ...unknown[]][] };

function client(answer: (c: Call) => { data: any; error: any }) {
  const calls: Call[] = [];
  const from = (table: string) => {
    const call: Call = { table, verb: 'select', ops: [] };
    calls.push(call);
    const c: any = {};
    for (const m of ['select', 'eq', 'neq', 'gte', 'in', 'order', 'limit']) c[m] = (...a: unknown[]) => { call.ops.push([m, ...a]); return c; };
    c.insert = (p: any) => { call.verb = 'insert'; call.payload = p; return c; };
    c.delete = () => { call.verb = 'delete'; return c; };
    c.maybeSingle = () => Promise.resolve(answer(call));
    c.single = () => Promise.resolve(answer(call));
    c.then = (res: any, rej: any) => Promise.resolve(answer(call)).then(res, rej);
    return c;
  };
  return { supabase: { from }, calls };
}
const used = (c: Call, m: string, col: string, v?: unknown) => c.ops.some(([op, a, b]) => op === m && a === col && (v === undefined || b === v));

describe('getKitUpcomingGigs (the live-kit banner)', () => {
  beforeEach(() => vi.clearAllMocks());
  const setup = (rows: any[]) => {
    const { supabase, calls } = client(() => ({ data: rows, error: null }));
    (createClient as any).mockReturnValue(supabase);
    (requireAuth as any).mockResolvedValue({ supabase, user: { id: 'u1' } });
    return calls;
  };

  it("counts this organization's assignments of the kit on gigs that end today or later and are not cancelled", async () => {
    const calls = setup([
      { id: 'a1', gig_id: 'g1', gig: { id: 'g1', title: 'Spring Gala', start: '2026-12-30T18:00:00Z', end: '2026-12-30T23:00:00Z', status: 'Confirmed' } },
      { id: 'a2', gig_id: 'g2', gig: { id: 'g2', title: 'Fall Ball', start: '2027-01-02T18:00:00Z', end: '2027-01-02T23:00:00Z', status: 'Confirmed' } },
    ]);
    const gigs = await getKitUpcomingGigs('kit-1', 'org-1', new Date('2026-12-27T15:00:00Z'));
    expect(gigs.map((g) => [g.gigId, g.title, g.assignmentId])).toEqual([['g1', 'Spring Gala', 'a1'], ['g2', 'Fall Ball', 'a2']]);
    const call = calls[0];
    expect(call.table).toBe('gig_kit_assignments');
    expect(used(call, 'eq', 'kit_id', 'kit-1')).toBe(true);
    expect(used(call, 'eq', 'organization_id', 'org-1')).toBe(true);
    expect(used(call, 'neq', 'gig.status', 'Cancelled')).toBe(true);
    expect(call.ops.some(([op, col]) => op === 'gte' && col === 'gig.end')).toBe(true);
    expect(call.ops.find(([op, col]) => op === 'gte' && col === 'gig.end')![2]).toMatch(/^2026-12-2[67]T/);
  });

  it('is empty for a kit on no upcoming gig', async () => {
    setup([]);
    await expect(getKitUpcomingGigs('kit-1', 'org-1')).resolves.toEqual([]);
  });
});

describe('duplicateKitForGig (Duplicate for [Gig])', () => {
  beforeEach(() => vi.clearAllMocks());
  const params = { kitId: 'kit-1', kitName: 'FOH Rack', gigId: 'g1', gigTitle: 'Spring Gala', organizationId: 'org-1' };
  const setup = (opts: { insertError?: any; deleteError?: any } = {}) => {
    const { supabase, calls } = client((c) => {
      if (c.verb === 'insert') return { data: opts.insertError ? null : { id: 'new-a' }, error: opts.insertError ?? null };
      if (c.verb === 'delete') return { data: null, error: opts.deleteError ?? null };
      return { data: { id: 'old-a', notes: 'Stage left' }, error: null };
    });
    (createClient as any).mockReturnValue(supabase);
    (requireAuth as any).mockResolvedValue({ supabase, user: { id: 'u1' } });
    (duplicateKit as any).mockResolvedValue({ id: 'copy-1', name: 'FOH Rack (Spring Gala)' });
    return calls;
  };

  it('copies the kit as "<Kit> (<gig title>)", adds the copy to that gig, THEN removes the old assignment, for that gig only', async () => {
    const calls = setup();
    const copy = await duplicateKitForGig(params);
    expect(duplicateKit).toHaveBeenCalledWith('kit-1', 'FOH Rack (Spring Gala)');
    expect(copy).toMatchObject({ id: 'copy-1' });
    const writes = calls.filter((c) => c.verb !== 'select');
    expect(writes.map((c) => c.verb)).toEqual(['insert', 'delete']);
    expect(writes[0].payload).toMatchObject({ gig_id: 'g1', kit_id: 'copy-1', organization_id: 'org-1', notes: 'Stage left' });
    expect(used(writes[1], 'eq', 'id', 'old-a')).toBe(true);
  });

  it('leaves the gig on the original kit, and removes the copy, if the copy could not be added', async () => {
    const calls = setup({ insertError: { message: 'nope' } });
    await expect(duplicateKitForGig(params)).rejects.toMatchObject({ message: expect.stringContaining('nope') });
    expect(calls.filter((c) => c.verb === 'delete').map((c) => c.table)).toEqual(['kits']);
    expect(calls.some((c) => c.table === 'gig_kit_assignments' && c.verb === 'delete')).toBe(false);
  });

  it('says so if the old assignment could not be removed (the gig lists both)', async () => {
    setup({ deleteError: { message: 'blocked' } });
    await expect(duplicateKitForGig(params)).rejects.toThrow(/blocked/);
  });
});
