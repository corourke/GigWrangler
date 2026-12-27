import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createClient } from '../utils/supabase/client';
import { requireAuth } from '../utils/supabase/auth-utils';
import {
  ensureGigLooseKit, quickAddEquipmentItem, kitHasTrackingOnGig,
} from './gigLooseKit.service';

vi.mock('../utils/supabase/client', () => ({ createClient: vi.fn() }));
vi.mock('../utils/supabase/auth-utils', () => ({ requireAuth: vi.fn() }));

function chain(result: { data: any; error: any; count?: number }) {
  const c: any = {};
  for (const m of ['select', 'eq', 'is', 'in', 'limit', 'neq', 'not', 'order']) c[m] = vi.fn().mockReturnValue(c);
  c.then = (res: any, rej: any) => Promise.resolve(result).then(res, rej);
  c.maybeSingle = vi.fn().mockResolvedValue(result);
  return c;
}

describe('gigLooseKit.service (Stage 3)', () => {
  let supabase: any;
  beforeEach(() => {
    vi.clearAllMocks();
    supabase = { from: vi.fn(), rpc: vi.fn() };
    (createClient as any).mockReturnValue(supabase);
    (requireAuth as any).mockResolvedValue({ supabase, user: { id: 'u1' } });
  });

  describe('ensureGigLooseKit', () => {
    it('asks the database for the organization\'s hidden kit for the gig, and returns its id', async () => {
      supabase.rpc.mockResolvedValue({ data: 'kit-1', error: null });
      await expect(ensureGigLooseKit('gig-1', 'org-1')).resolves.toBe('kit-1');
      expect(supabase.rpc).toHaveBeenCalledWith('ensure_gig_loose_kit', { p_gig: 'gig-1', p_org: 'org-1' });
    });
    it('passes the database\'s refusal on', async () => {
      supabase.rpc.mockResolvedValue({ data: null, error: { message: 'An Inactive organization can\'t add equipment to the gig.' } });
      await expect(ensureGigLooseKit('gig-1', 'org-1')).rejects.toMatchObject({ message: expect.stringContaining('Inactive') });
    });
  });

  describe('quickAddEquipmentItem', () => {
    it('adds a lot under the item, and says whether it reused an existing item', async () => {
      supabase.rpc.mockResolvedValue({ data: { item_id: 'i1', asset_id: 'a1', reused: true }, error: null });
      await expect(quickAddEquipmentItem({ organizationId: 'org-1', name: ' XLR Cable ', category: 'Audio', quantity: 4 }))
        .resolves.toEqual({ itemId: 'i1', assetId: 'a1', reusedItem: true });
      expect(supabase.rpc).toHaveBeenCalledWith('quick_add_equipment', { p_org: 'org-1', p_name: 'XLR Cable', p_category: 'Audio', p_quantity: 4 });
    });
    it('a new item is not "reused"', async () => {
      supabase.rpc.mockResolvedValue({ data: { item_id: 'i2', asset_id: 'a2', reused: false }, error: null });
      await expect(quickAddEquipmentItem({ organizationId: 'org-1', name: 'Gaffer tape', category: 'Staging', quantity: 1 }))
        .resolves.toMatchObject({ reusedItem: false });
    });
    it('needs a name, a category and a whole quantity of at least 1, before asking the database', async () => {
      await expect(quickAddEquipmentItem({ organizationId: 'o', name: '  ', category: 'Audio', quantity: 1 })).rejects.toThrow(/name/i);
      await expect(quickAddEquipmentItem({ organizationId: 'o', name: 'x', category: ' ', quantity: 1 })).rejects.toThrow(/category/i);
      await expect(quickAddEquipmentItem({ organizationId: 'o', name: 'x', category: 'Audio', quantity: 0 })).rejects.toThrow(/quantity/i);
      await expect(quickAddEquipmentItem({ organizationId: 'o', name: 'x', category: 'Audio', quantity: 1.5 })).rejects.toThrow(/quantity/i);
      expect(supabase.rpc).not.toHaveBeenCalled();
    });
  });

  describe('kitHasTrackingOnGig', () => {
    it('is true when the kit has scan rows on that gig', async () => {
      const c = chain({ data: [{ id: 't1' }], error: null });
      supabase.from.mockReturnValue(c);
      await expect(kitHasTrackingOnGig('kit-1', 'gig-1')).resolves.toBe(true);
      expect(supabase.from).toHaveBeenCalledWith('inventory_tracking');
      expect(c.eq).toHaveBeenCalledWith('kit_id', 'kit-1');
      expect(c.eq).toHaveBeenCalledWith('gig_id', 'gig-1');
    });
    it('is false when it has none', async () => {
      supabase.from.mockReturnValue(chain({ data: [], error: null }));
      await expect(kitHasTrackingOnGig('kit-1', 'gig-1')).resolves.toBe(false);
    });
    it('throws when the lookup fails, rather than saying there is nothing', async () => {
      supabase.from.mockReturnValue(chain({ data: null, error: { message: 'boom' } }));
      await expect(kitHasTrackingOnGig('kit-1', 'gig-1')).rejects.toBeTruthy();
    });
  });
});
