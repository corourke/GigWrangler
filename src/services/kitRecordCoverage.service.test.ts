import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getRecordKitCoverage, addRecordsToKit, getKitAssetLines } from './kit.service';
import { createClient } from '../utils/supabase/client';
import { requireAuth } from '../utils/supabase/auth-utils';

vi.mock('../utils/supabase/client', () => ({ createClient: vi.fn() }));
vi.mock('../utils/supabase/auth-utils', () => ({ requireAuth: vi.fn() }));
vi.mock('./writeActivity', () => ({ writeActivity: vi.fn().mockResolvedValue(undefined), actorNameOf: () => 'Tester' }));

function makeChain(result: { data: any; error: any }) {
  const chain: any = {};
  ['select', 'insert', 'update', 'delete', 'eq', 'in', 'not', 'is', 'or', 'order', 'range'].forEach((m) => {
    chain[m] = vi.fn().mockReturnValue(chain);
  });
  chain.single = vi.fn().mockResolvedValue(result);
  chain.maybeSingle = vi.fn().mockResolvedValue(result);
  chain.then = (resolve: any, reject: any) => Promise.resolve(result).then(resolve, reject);
  return chain;
}

describe('record kit coverage (E1)', () => {
  let supabase: any;
  let tables: Record<string, any[]>;
  beforeEach(() => {
    vi.clearAllMocks();
    tables = {};
    supabase = { from: vi.fn((table: string) => {
      const q = tables[table] ?? [];
      return q.shift() ?? makeChain({ data: [], error: null });
    }) };
    (createClient as any).mockReturnValue(supabase);
    (requireAuth as any).mockResolvedValue({ supabase, user: { id: 'user-1' } });
  });
  const queue = (table: string, ...chains: any[]) => { tables[table] = [...(tables[table] ?? []), ...chains]; };

  describe('getRecordKitCoverage', () => {
    it('reads the unit, lot and "any" lines of the organization’s own kits, never the hidden per-gig kits', async () => {
      const chain = makeChain({ data: [
        { asset_id: 'a1', equipment_item_id: null, quantity: 2, kit: { id: 'k1', name: 'FOH Rack' } },
        { asset_id: null, equipment_item_id: 'i1', quantity: 4, kit: { id: 'k1', name: 'FOH Rack' } },
      ], error: null });
      queue('kit_components', chain);
      const lines = await getRecordKitCoverage('org-1');
      expect(lines).toEqual([
        { asset_id: 'a1', equipment_item_id: null, quantity: 2, kit: { id: 'k1', name: 'FOH Rack' } },
        { asset_id: null, equipment_item_id: 'i1', quantity: 4, kit: { id: 'k1', name: 'FOH Rack' } },
      ]);
      const select = chain.select.mock.calls[0][0] as string;
      expect(select).toContain('kits!kit_assets_kit_id_fkey!inner(');
      expect(select).toContain('equipment_item_id');
      // A line names a record or an item; sub-kit lines name neither and are the nested kit's own lines' concern.
      expect(chain.or).toHaveBeenCalledWith('asset_id.not.is.null,equipment_item_id.not.is.null');
      expect(chain.eq).toHaveBeenCalledWith('kit.organization_id', 'org-1');
      expect(chain.is).toHaveBeenCalledWith('kit.loose_for_gig_id', null);
    });
  });

  describe('addRecordsToKit', () => {
    it('adds a new line for a unit or lot that is not on the kit', async () => {
      queue('kit_components', makeChain({ data: [], error: null }));
      queue('assets', makeChain({ data: [{ id: 'a1', quantity: 1 }, { id: 'a2', quantity: 10 }], error: null }));
      const insertChain = makeChain({ data: null, error: null });
      queue('kit_components', insertChain);
      queue('kits', makeChain({ data: { name: 'FOH Rack', organization_id: 'org-1' }, error: null }));

      const result = await addRecordsToKit('k1', [{ asset_id: 'a1', quantity: 1 }, { asset_id: 'a2', quantity: 6 }]);

      expect(result).toEqual({ added: 2, merged: 0, skipped: 0 });
      expect(insertChain.insert).toHaveBeenCalledWith([
        { kit_id: 'k1', asset_id: 'a1', quantity: 1 },
        { kit_id: 'k1', asset_id: 'a2', quantity: 6 },
      ]);
    });

    it('adds to the line a lot already has on the kit, up to what the lot has', async () => {
      queue('kit_components', makeChain({ data: [{ id: 'c1', asset_id: 'a2', quantity: 4 }], error: null }));
      queue('assets', makeChain({ data: [{ id: 'a2', quantity: 10 }], error: null }));
      const updateChain = makeChain({ data: null, error: null });
      queue('kit_components', updateChain);
      queue('kits', makeChain({ data: { name: 'FOH Rack', organization_id: 'org-1' }, error: null }));

      const result = await addRecordsToKit('k1', [{ asset_id: 'a2', quantity: 9 }]);

      expect(result).toEqual({ added: 0, merged: 1, skipped: 0 });
      expect(updateChain.update).toHaveBeenCalledWith({ quantity: 10 });
      expect(updateChain.eq).toHaveBeenCalledWith('id', 'c1');
    });

    it('leaves alone a unit that is already on the kit', async () => {
      queue('kit_components', makeChain({ data: [{ id: 'c1', asset_id: 'a1', quantity: 1 }], error: null }));
      queue('assets', makeChain({ data: [{ id: 'a1', quantity: 1 }], error: null }));
      const result = await addRecordsToKit('k1', [{ asset_id: 'a1', quantity: 1 }]);
      expect(result).toEqual({ added: 0, merged: 0, skipped: 1 });
      expect(supabase.from.mock.calls.filter((c: any[]) => c[0] === 'kit_components')).toHaveLength(1);
    });

    it('asks for nothing when no lines are given', async () => {
      await expect(addRecordsToKit('k1', [])).resolves.toEqual({ added: 0, merged: 0, skipped: 0 });
      expect(supabase.from).not.toHaveBeenCalled();
    });
  });

  describe('getKitAssetLines', () => {
    it('reads what a kit already holds of the given records', async () => {
      const chain = makeChain({ data: [{ id: 'c1', asset_id: 'a2', quantity: 4 }], error: null });
      queue('kit_components', chain);
      await expect(getKitAssetLines('k1', ['a1', 'a2'])).resolves.toEqual([{ id: 'c1', asset_id: 'a2', quantity: 4 }]);
      expect(chain.eq).toHaveBeenCalledWith('kit_id', 'k1');
      expect(chain.in).toHaveBeenCalledWith('asset_id', ['a1', 'a2']);
    });
  });
});
