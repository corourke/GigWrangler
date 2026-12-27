import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createClient } from '../utils/supabase/client';
import { requireAuth } from '../utils/supabase/auth-utils';
import { getKits, getKitOptions, getDistinctKitValues, getKit } from './kit.service';
import { getKitNesting } from './kitNesting.service';
import { getGigKits } from './gigKit.service';
import { getItemKitLines } from './equipmentItem.service';

vi.mock('../utils/supabase/client', () => ({ createClient: vi.fn() }));
vi.mock('../utils/supabase/auth-utils', () => ({ requireAuth: vi.fn() }));

// Stage 3: the hidden per-gig kit never shows in kit lists, pickers, nesting or the gig's kit list, but the
// item page lists it as "Loose items (<gig title>)", apart from the real kits.
type Call = { table: string; ops: [string, ...unknown[]][] };

function recording(data: (table: string) => unknown) {
  const calls: Call[] = [];
  const from = (table: string) => {
    const call: Call = { table, ops: [] };
    calls.push(call);
    const c: any = {};
    for (const m of ['select', 'eq', 'is', 'in', 'or', 'not', 'order', 'limit', 'ilike', 'neq', 'range']) {
      c[m] = (...a: unknown[]) => { call.ops.push([m, ...a]); return c; };
    }
    const result = () => ({ data: data(table), error: null });
    c.maybeSingle = () => Promise.resolve(result());
    c.single = () => Promise.resolve(result());
    c.then = (res: any, rej: any) => Promise.resolve(result()).then(res, rej);
    return c;
  };
  return { client: { from, rpc: vi.fn() }, calls };
}
const asksForNoHiddenKits = (calls: Call[], table = 'kits', column = 'loose_for_gig_id') =>
  calls.filter((c) => c.table === table).some((c) => c.ops.some(([m, col, v]) => m === 'is' && col === column && v === null));

describe('kit readers leave out the hidden gig kit (Stage 3)', () => {
  let rec: ReturnType<typeof recording>;
  const use = (data: (table: string) => unknown = () => []) => {
    rec = recording(data);
    (createClient as any).mockReturnValue(rec.client);
    (requireAuth as any).mockResolvedValue({ supabase: rec.client, user: { id: 'u1' } });
  };
  beforeEach(() => vi.clearAllMocks());

  it('getKits', async () => { use(); await getKits('org-1'); expect(asksForNoHiddenKits(rec.calls)).toBe(true); });
  it('getKitOptions (the pickers)', async () => { use(); await getKitOptions('org-1'); expect(asksForNoHiddenKits(rec.calls)).toBe(true); });
  it('getDistinctKitValues (the category filter)', async () => { use(); await getDistinctKitValues('org-1', 'category'); expect(asksForNoHiddenKits(rec.calls)).toBe(true); });
  it('getKitNesting', async () => { use(); await getKitNesting('org-1'); expect(asksForNoHiddenKits(rec.calls)).toBe(true); });
  it('getKit (a kit opened by id): a hidden kit is not found here', async () => {
    use(() => null);
    await getKit('kit-1');
    expect(asksForNoHiddenKits(rec.calls)).toBe(true);
  });

  it('getGigKits (the gig\'s kit list) returns the real kits only', async () => {
    use((table) => table === 'gig_kit_assignments' ? [
      { id: 'a1', kit_id: 'k1', kit: { id: 'k1', name: 'FOH', loose_for_gig_id: null, kit_components: [] } },
      { id: 'a2', kit_id: 'k2', kit: { id: 'k2', name: 'Loose items', loose_for_gig_id: 'gig-1', kit_components: [] } },
    ] : []);
    const kits = await getGigKits('gig-1', 'org-1');
    expect(kits.map((a: any) => a.id)).toEqual(['a1']);
  });
});

describe('the item page: kit lines, hidden kit labelled by its gig (Stage 3)', () => {
  beforeEach(() => vi.clearAllMocks());
  it('a loose line reads "Loose items (<gig title>)" and is marked, so the kit count stays real kits only', async () => {
    const { client } = recording(() => [
      { id: 'l1', quantity: 2, asset_id: null, equipment_item_id: 'i1', kit: { id: 'k1', name: 'FOH', tag_number: null, is_container: false, loose_for_gig_id: null, gig: null } },
      { id: 'l2', quantity: 1, asset_id: 'a1', equipment_item_id: null, kit: { id: 'k2', name: 'Loose items', tag_number: null, is_container: false, loose_for_gig_id: 'gig-1', gig: { title: 'Spring Gala' } } },
    ]);
    (createClient as any).mockReturnValue(client);
    (requireAuth as any).mockResolvedValue({ supabase: client, user: { id: 'u1' } });
    const lines = await getItemKitLines('i1', ['a1']);
    expect(lines.map((l) => [l.kit?.name, l.kit?.loose])).toEqual([['FOH', false], ['Loose items (Spring Gala)', true]]);
  });
});
