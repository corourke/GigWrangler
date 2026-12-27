import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createClient } from '../utils/supabase/client';
import { requireAuth } from '../utils/supabase/auth-utils';
import { previewMoveKitComponent, moveKitComponent } from './kitMove.service';

vi.mock('../utils/supabase/client', () => ({ createClient: vi.fn() }));
vi.mock('../utils/supabase/auth-utils', () => ({ requireAuth: vi.fn() }));

type Filter = [string, any];
type Answer = (table: string, filters: Filter[], verb: string, payload?: any) => { data: any; error: any };

/** A client that answers each query from `answer`, and records the writes. */
function client(answer: Answer) {
  const writes: { table: string; verb: string; payload?: any; filters: Filter[] }[] = [];
  const from = (table: string) => {
    let verb = 'select';
    let payload: any;
    const filters: Filter[] = [];
    const c: any = {};
    const run = () => {
      if (verb !== 'select') writes.push({ table, verb, payload, filters: [...filters] });
      return answer(table, filters, verb, payload);
    };
    for (const m of ['select', 'limit', 'order']) c[m] = vi.fn().mockReturnValue(c);
    c.update = vi.fn((p: any) => { verb = 'update'; payload = p; return c; });
    c.delete = vi.fn(() => { verb = 'delete'; return c; });
    c.eq = vi.fn((col: string, v: any) => { filters.push([col, v]); return c; });
    c.maybeSingle = vi.fn(() => Promise.resolve(run()));
    c.single = vi.fn(() => Promise.resolve(run()));
    c.then = (res: any, rej: any) => Promise.resolve(run()).then(res, rej);
    return c;
  };
  return { from, writes };
}

const has = (filters: Filter[], col: string, v?: any) => filters.some(([c, x]) => c === col && (v === undefined || x === v));
const kits: Record<string, any> = {
  'kit-a': { id: 'kit-a', organization_id: 'org-1', loose_for_gig_id: null },
  'kit-b': { id: 'kit-b', organization_id: 'org-1', loose_for_gig_id: null },
  'kit-x': { id: 'kit-x', organization_id: 'org-2', loose_for_gig_id: null },
  'kit-loose': { id: 'kit-loose', organization_id: 'org-1', loose_for_gig_id: 'gig-1' },
};

function setup(source: any, destLine: any | null, assetQty = 10) {
  const c = client((table, filters, verb) => {
    if (table === 'kit_components' && verb === 'select' && has(filters, 'id')) return { data: source, error: null };
    if (table === 'kit_components' && verb === 'select' && has(filters, 'kit_id')) return { data: destLine, error: null };
    if (table === 'kits') return { data: kits[filters.find(([col]) => col === 'id')![1]] ?? null, error: null };
    if (table === 'assets') return { data: { id: source?.asset_id, quantity: assetQty }, error: null };
    return { data: null, error: null };
  });
  (createClient as any).mockReturnValue(c);
  (requireAuth as any).mockResolvedValue({ supabase: c, user: { id: 'u1' } });
  return c;
}

describe('moving a kit line to another kit (Stage 3)', () => {
  beforeEach(() => vi.clearAllMocks());
  const lotLine = { id: 'l1', kit_id: 'kit-a', asset_id: 'lot-1', equipment_item_id: null, child_kit_id: null, quantity: 4 };

  it('a line the destination doesn\'t hold simply moves', async () => {
    const c = setup(lotLine, null);
    await expect(previewMoveKitComponent('l1', 'kit-b')).resolves.toEqual({ action: 'move' });
    await expect(moveKitComponent('l1', 'kit-b')).resolves.toEqual({ action: 'move' });
    expect(c.writes).toEqual([expect.objectContaining({ table: 'kit_components', verb: 'update', payload: { kit_id: 'kit-b' } })]);
  });

  it('a lot already in the destination merges: the quantities add, and the old line goes', async () => {
    const c = setup(lotLine, { id: 'l2', quantity: 3 });
    await expect(previewMoveKitComponent('l1', 'kit-b')).resolves.toEqual({ action: 'merge', existingQuantity: 3, movedQuantity: 4, mergedQuantity: 7, capped: false });
    await moveKitComponent('l1', 'kit-b');
    expect(c.writes.map((w) => [w.verb, w.table])).toEqual([['update', 'kit_components'], ['delete', 'kit_components']]);
    expect(c.writes[0]).toMatchObject({ payload: { quantity: 7 } });
    expect(c.writes[0].filters).toContainEqual(['id', 'l2']);
    expect(c.writes[1].filters).toContainEqual(['id', 'l1']);
  });

  it('a merge never asks for more than the lot holds', async () => {
    const c = setup(lotLine, { id: 'l2', quantity: 8 }, 10);
    await expect(previewMoveKitComponent('l1', 'kit-b')).resolves.toMatchObject({ action: 'merge', mergedQuantity: 10, capped: true });
    await moveKitComponent('l1', 'kit-b');
    expect(c.writes[0]).toMatchObject({ payload: { quantity: 10 } });
  });

  it('"N of any" lines merge by adding, with no cap', async () => {
    const anyLine = { id: 'l1', kit_id: 'kit-a', asset_id: null, equipment_item_id: 'item-1', child_kit_id: null, quantity: 2 };
    setup(anyLine, { id: 'l2', quantity: 5 });
    await expect(previewMoveKitComponent('l1', 'kit-b')).resolves.toEqual({ action: 'merge', existingQuantity: 5, movedQuantity: 2, mergedQuantity: 7, capped: false });
  });

  it('a unit already in the destination can\'t be moved there', async () => {
    const unit = { id: 'l1', kit_id: 'kit-a', asset_id: 'unit-1', equipment_item_id: null, child_kit_id: null, quantity: 1 };
    const c = setup(unit, { id: 'l2', quantity: 1 }, 1);
    await expect(previewMoveKitComponent('l1', 'kit-b')).resolves.toMatchObject({ action: 'blocked', reason: expect.stringMatching(/already/i) });
    await expect(moveKitComponent('l1', 'kit-b')).rejects.toThrow(/already/i);
    expect(c.writes).toEqual([]);
  });

  it('a sub-kit already in the destination can\'t be moved there either', async () => {
    const child = { id: 'l1', kit_id: 'kit-a', asset_id: null, equipment_item_id: null, child_kit_id: 'kit-c', quantity: 1 };
    setup(child, { id: 'l2', quantity: 1 });
    await expect(previewMoveKitComponent('l1', 'kit-b')).resolves.toMatchObject({ action: 'blocked' });
  });

  it('refuses a destination that is another organization\'s, a hidden gig kit, or the line\'s own kit', async () => {
    setup(lotLine, null);
    await expect(moveKitComponent('l1', 'kit-x')).rejects.toThrow(/organization/i);
    await expect(moveKitComponent('l1', 'kit-loose')).rejects.toThrow(/kit/i);
    await expect(moveKitComponent('l1', 'kit-a')).rejects.toThrow(/already in/i);
  });

  it('refuses to move a line out of a hidden gig kit', async () => {
    setup({ ...lotLine, kit_id: 'kit-loose' }, null);
    await expect(moveKitComponent('l1', 'kit-b')).rejects.toThrow(/gig/i);
  });

  it('passes the database\'s refusal of a circular nesting on', async () => {
    const c = client((table, filters, verb) => {
      if (table === 'kit_components' && verb === 'select' && has(filters, 'id')) return { data: { id: 'l1', kit_id: 'kit-a', asset_id: null, equipment_item_id: null, child_kit_id: 'kit-c', quantity: 1 }, error: null };
      if (table === 'kit_components' && verb === 'select') return { data: null, error: null };
      if (table === 'kits') return { data: kits[filters.find(([col]) => col === 'id')![1]] ?? null, error: null };
      if (verb === 'update') return { data: null, error: { code: '23514', message: 'Adding this kit would create a circular reference' } };
      return { data: null, error: null };
    });
    (createClient as any).mockReturnValue(c);
    (requireAuth as any).mockResolvedValue({ supabase: c, user: { id: 'u1' } });
    await expect(moveKitComponent('l1', 'kit-b')).rejects.toMatchObject({ message: expect.stringContaining('circular') });
  });
});
