import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getAssets, getDistinctAssetValues, getAsset, createAsset, updateAsset } from './asset.service';
import { createClient } from '../utils/supabase/client';
import { requireAuth } from '../utils/supabase/auth-utils';

vi.mock('../utils/supabase/client', () => ({
  createClient: vi.fn(),
}));

vi.mock('../utils/supabase/auth-utils', () => ({
  requireAuth: vi.fn(),
}));

vi.mock('./activityLog.service', () => ({
  logActivity: vi.fn().mockResolvedValue({ success: true }),
  getEntityActivity: vi.fn().mockResolvedValue([]),
}));

import { logActivity } from './activityLog.service';
import { duplicateAsset, getAssetDepreciatedDate, createAssets, logAssetSaved } from './asset.service';

function makeChain(result: { data: any; error: any }) {
  const chain: any = {};
  const chainMethods = [
    'select', 'insert', 'update', 'delete',
    'eq', 'neq', 'in', 'not', 'is', 'or',
    'order', 'limit', 'ilike',
  ];
  chainMethods.forEach(m => { chain[m] = vi.fn().mockReturnValue(chain); });
  chain.single = vi.fn().mockResolvedValue(result);
  chain.maybeSingle = vi.fn().mockResolvedValue(result);
  chain.then = (resolve: any, reject: any) => Promise.resolve(result).then(resolve, reject);
  return chain;
}

describe('asset.service', () => {
  let mockSupabase: any;
  const mockUser = { id: 'user-1' };

  beforeEach(() => {
    vi.clearAllMocks();
    mockSupabase = { from: vi.fn() };
    (createClient as any).mockReturnValue(mockSupabase);
    (requireAuth as any).mockResolvedValue({ supabase: mockSupabase, user: mockUser });
  });

  describe('getAssets', () => {
    it('returns assets for an organization with no filters', async () => {
      const mockAssets = [
        { id: 'asset-1', manufacturer_model: 'Shure SM58', category: 'Microphone' },
        { id: 'asset-2', manufacturer_model: 'DI Box', category: 'Signal Processing' },
      ];
      const chain = makeChain({ data: mockAssets, error: null });
      mockSupabase.from.mockReturnValue(chain);

      const result = await getAssets('org-1');

      expect(result).toHaveLength(2);
      expect(mockSupabase.from).toHaveBeenCalledWith('assets');
      expect(chain.eq).toHaveBeenCalledWith('organization_id', 'org-1');
    });

    it('returns empty array when no assets exist', async () => {
      mockSupabase.from.mockReturnValue(makeChain({ data: null, error: null }));
      const result = await getAssets('org-1');
      expect(result).toEqual([]);
    });

    it('applies category filter when provided', async () => {
      const chain = makeChain({ data: [], error: null });
      mockSupabase.from.mockReturnValue(chain);

      await getAssets('org-1', { category: 'Microphone' });

      // The category is the item's (#529).
      expect(chain.eq).toHaveBeenCalledWith('item.category', 'Microphone');
      expect(chain.select).toHaveBeenCalledWith(expect.stringContaining('equipment_items!inner('));
    });

    it('shows each record with its item\'s name, sorted by it', async () => {
      const chain = makeChain({ data: [
        { id: 'b', manufacturer_model: 'old', item: { manufacturer_model: 'Zeta mic', category: 'Audio' } },
        { id: 'a', manufacturer_model: 'old', item: { manufacturer_model: 'Alpha mic', category: 'Audio' } },
      ], error: null });
      mockSupabase.from.mockReturnValue(chain);

      const result = await getAssets('org-1');

      expect(result.map((r: any) => r.manufacturer_model)).toEqual(['Alpha mic', 'Zeta mic']);
    });

    it('searches the item\'s name and notes, and the record\'s serial number', async () => {
      const items = makeChain({ data: [{ id: 'item-1' }], error: null });
      const records = makeChain({ data: [], error: null });
      mockSupabase.from.mockImplementation((t: string) => (t === 'equipment_items' ? items : records));

      await getAssets('org-1', { search: 'sm58' });

      expect(items.or).toHaveBeenCalledWith('manufacturer_model.ilike.%sm58%,description.ilike.%sm58%');
      expect(records.or).toHaveBeenCalledWith('serial_number.ilike.%sm58%,equipment_item_id.in.(item-1)');
    });

    it('applies insurance_added filter when true', async () => {
      const chain = makeChain({ data: [], error: null });
      mockSupabase.from.mockReturnValue(chain);

      await getAssets('org-1', { insurance_added: true });

      expect(chain.eq).toHaveBeenCalledWith('insurance_policy_added', true);
    });

    it('applies purchase_id filter when provided', async () => {
      const chain = makeChain({ data: [], error: null });
      mockSupabase.from.mockReturnValue(chain);

      await getAssets('org-1', { purchase_id: 'purchase-1' });

      expect(chain.eq).toHaveBeenCalledWith('purchase_id', 'purchase-1');
    });

    it('applies search filter using sanitized LIKE pattern via or()', async () => {
      const chain = makeChain({ data: [], error: null });
      mockSupabase.from.mockReturnValue(chain);

      await getAssets('org-1', { search: 'SM58' });

      expect(chain.or).toHaveBeenCalledWith(
        expect.stringContaining('SM58')
      );
    });

    it('sanitizes LIKE metacharacters in the search term', async () => {
      const chain = makeChain({ data: [], error: null });
      mockSupabase.from.mockReturnValue(chain);

      await getAssets('org-1', { search: '50%' });

      expect(chain.or).toHaveBeenCalledWith(expect.stringContaining('50\\%'));
    });

    it('propagates Supabase errors', async () => {
      const dbError = new Error('permission denied');
      mockSupabase.from.mockReturnValue(makeChain({ data: null, error: dbError }));

      await expect(getAssets('org-1')).rejects.toThrow('permission denied');
    });
  });

  describe('getDistinctAssetValues', () => {
    // #529: category and type are the item's; the vendor is the record's.
    it('reads category and type from the items, and the vendor from the records', async () => {
      const chain = makeChain({ data: [], error: null });
      mockSupabase.from.mockReturnValue(chain);
      await getDistinctAssetValues('org-1', 'category');
      expect(mockSupabase.from).toHaveBeenLastCalledWith('equipment_items');
      await getDistinctAssetValues('org-1', 'type', 'Audio');
      expect(mockSupabase.from).toHaveBeenLastCalledWith('equipment_items');
      expect(chain.eq).toHaveBeenCalledWith('category', 'Audio');
      await getDistinctAssetValues('org-1', 'vendor');
      expect(mockSupabase.from).toHaveBeenLastCalledWith('assets');
    });

    it('returns sorted unique category values', async () => {
      const rawData = [
        { category: 'Microphone' },
        { category: 'Amplifier' },
        { category: 'Microphone' },
        { category: '' },
      ];
      const chain = makeChain({ data: rawData, error: null });
      mockSupabase.from.mockReturnValue(chain);

      const result = await getDistinctAssetValues('org-1', 'category');

      expect(result).toEqual(['Amplifier', 'Microphone']);
    });

    it('suggests only the types used in the chosen category', async () => {
      const chain = makeChain({ data: [], error: null });
      mockSupabase.from.mockReturnValue(chain);

      await getDistinctAssetValues('org-1', 'type', 'Microphone');

      expect(chain.eq).toHaveBeenCalledWith('category', 'Microphone');
    });

    it('does not apply the category filter to other fields', async () => {
      const chain = makeChain({ data: [], error: null });
      mockSupabase.from.mockReturnValue(chain);

      await getDistinctAssetValues('org-1', 'vendor', 'Microphone');

      const eqCalls = chain.eq.mock.calls;
      const categoryFilterApplied = eqCalls.some(
        (call: any[]) => call[0] === 'category' && call[1] === 'Microphone'
      );
      expect(categoryFilterApplied).toBe(false);
    });

    it('returns empty array when no data', async () => {
      mockSupabase.from.mockReturnValue(makeChain({ data: null, error: null }));
      const result = await getDistinctAssetValues('org-1', 'category');
      expect(result).toEqual([]);
    });

    it('propagates Supabase errors', async () => {
      const dbError = new Error('column does not exist');
      mockSupabase.from.mockReturnValue(makeChain({ data: null, error: dbError }));

      await expect(getDistinctAssetValues('org-1', 'category')).rejects.toThrow(
        'column does not exist'
      );
    });
  });

  describe('getAsset', () => {
    it('returns a single asset by id', async () => {
      const mockAsset = { id: 'asset-1', manufacturer_model: 'Shure SM58' };
      const chain = makeChain({ data: mockAsset, error: null });
      mockSupabase.from.mockReturnValue(chain);

      const result = await getAsset('asset-1');

      expect(result).toEqual(mockAsset);
      expect(chain.eq).toHaveBeenCalledWith('id', 'asset-1');
      expect(chain.single).toHaveBeenCalled();
    });

    // #529: a record's category, name, type and insurance class are its item's; its notes stay its own, the item's beside them.
    it('reads the item with the record, and shows the item\'s fields', async () => {
      const row = {
        id: 'asset-1', manufacturer_model: 'Old name', category: 'Old', type: 'Old type', insurance_class: null, description: 'Old note', quantity: 2,
        item: { category: 'Audio', manufacturer_model: 'Shure SM58', type: 'Microphone', insurance_class: 'Class A', description: 'Item notes' },
      };
      const chain = makeChain({ data: row, error: null });
      mockSupabase.from.mockReturnValue(chain);

      const result = await getAsset('asset-1');

      expect(chain.select).toHaveBeenCalledWith(expect.stringContaining('item:equipment_items('));
      expect(result).toEqual(expect.objectContaining({
        id: 'asset-1', quantity: 2, category: 'Audio', manufacturer_model: 'Shure SM58', type: 'Microphone',
        insurance_class: 'Class A', description: 'Old note', item_notes: 'Item notes',
      }));
    });

    // Per-lot notes: the record's own description stays its own, the item's notes come beside it.
    it('keeps the record\'s own notes as its description and puts the item\'s notes beside them', async () => {
      const row = {
        id: 'asset-1', description: 'Left spool, 50 ft',
        item: { category: 'Cable', manufacturer_model: 'XLR cable', type: null, insurance_class: null, description: 'Item notes' },
      };
      mockSupabase.from.mockReturnValue(makeChain({ data: row, error: null }));

      const result = await getAsset('asset-1');

      expect(result.description).toBe('Left spool, 50 ft');
      expect(result.item_notes).toBe('Item notes');
      expect(result).not.toHaveProperty('item');
    });

    it('propagates errors when the asset is not found', async () => {
      const dbError = { code: 'PGRST116', message: 'Row not found' };
      mockSupabase.from.mockReturnValue(makeChain({ data: null, error: dbError }));

      await expect(getAsset('missing-id')).rejects.toMatchObject({ message: 'Row not found' });
    });
  });

  describe('createAsset', () => {
    it('should insert a new asset and log activity', async () => {
      const assetData = { manufacturer_model: 'Model A', organization_id: 'org-1' };
      const mockResult = { id: 'a1', ...assetData };
      const chain = makeChain({ data: mockResult, error: null });
      mockSupabase.from.mockImplementation((table: string) => {
        if (table === 'organizations') return makeChain({ data: { name: 'Acme' }, error: null });
        return chain;
      });
      (requireAuth as any).mockResolvedValue({ supabase: mockSupabase, user: { id: 'user-1', user_metadata: { first_name: 'Jane', last_name: 'Doe' } } });

      const result = await createAsset(assetData);

      expect(chain.insert).toHaveBeenCalledWith(expect.objectContaining(assetData));
      expect(result).toEqual(mockResult);
      expect(logActivity).toHaveBeenCalledWith(expect.objectContaining({
        event_type: 'asset.created',
        entity_id: 'a1',
        context: expect.objectContaining({
          asset_model: 'Model A'
        })
      }));
    });
  });

  describe('updateAsset', () => {
    it('should update an existing asset and log field changes', async () => {
      const updates = { description: 'Left spool' };
      const preAsset = { id: 'a1', description: 'Right spool', organization_id: 'org-1', organization: { name: 'Acme' } };
      const mockResult = { id: 'a1', ...updates };
      
      mockSupabase.from.mockImplementation((table: string) => {
        if (table === 'assets') {
          const chain = makeChain({ data: preAsset, error: null });
          chain.select.mockReturnValue(chain);
          // For the actual update call
          chain.update = vi.fn().mockReturnValue(makeChain({ data: mockResult, error: null }));
          return chain;
        }
        return makeChain({ data: {}, error: null });
      });
      (requireAuth as any).mockResolvedValue({ supabase: mockSupabase, user: { id: 'user-1' } });

      const result = await updateAsset('a1', updates);

      expect(result).toEqual(mockResult);
      expect(logActivity).toHaveBeenCalledWith(expect.objectContaining({
        event_type: 'asset.updated',
        context: expect.objectContaining({
          field_changes: [
            { field: 'description', from: 'Right spool', to: 'Left spool' }
          ]
        })
      }));
    });

    // #185 PR 2: equipment status changes take Staff or above. Saving other fields with the
    // status unchanged mustn't ask for one, or a member who may edit the rest is refused.
    it('changes status only when it changed', async () => {
      const preAsset = { id: 'a1', manufacturer_model: 'Model A', status: 'Active', organization_id: 'org-1' };
      mockSupabase.rpc = vi.fn().mockResolvedValue({ data: null, error: null });
      mockSupabase.from.mockImplementation((table: string) => {
        if (table === 'assets') {
          const chain = makeChain({ data: preAsset, error: null });
          chain.update = vi.fn().mockReturnValue(makeChain({ data: preAsset, error: null }));
          return chain;
        }
        return makeChain({ data: {}, error: null });
      });
      (requireAuth as any).mockResolvedValue({ supabase: mockSupabase, user: { id: 'user-1' } });

      await updateAsset('a1', { manufacturer_model: 'Model B', status: 'Active' });
      expect(mockSupabase.rpc).not.toHaveBeenCalled();

      await updateAsset('a1', { status: 'Maintenance' });
      expect(mockSupabase.rpc).toHaveBeenCalledWith('update_asset_status', { p_asset_id: 'a1', p_status: 'Maintenance' });
    });

    it('does NOT log asset.updated when tracked fields are unchanged', async () => {
      const updates = { manufacturer_model: 'Model A' };
      const preAsset = { id: 'a1', manufacturer_model: 'Model A', organization_id: 'org-1' };
      
      mockSupabase.from.mockImplementation((table: string) => {
        if (table === 'assets') return makeChain({ data: preAsset, error: null });
        return makeChain({ data: {}, error: null });
      });
      (requireAuth as any).mockResolvedValue({ supabase: mockSupabase, user: { id: 'user-1' } });

      await updateAsset('a1', updates);

      expect(logActivity).not.toHaveBeenCalledWith(expect.objectContaining({
        event_type: 'asset.updated'
      }));
    });
  });

  describe('duplicateAsset', () => {
    // #529: the copy is another unit of the same item; the item's text is not copied onto it.
    it('the copy is on the same item, carries none of the item\'s text and keeps the record\'s own notes', async () => {
      const original = {
        id: 'a1', organization_id: 'org-1', equipment_item_id: 'item-1', manufacturer_model: 'SM58', category: 'Audio',
        type: 'Microphone', description: 'Notes', insurance_class: 'Class A', quantity: 1,
      };
      let inserted: any;
      mockSupabase.from.mockImplementation((table: string) => {
        if (table === 'assets') {
          const chain = makeChain({ data: original, error: null });
          chain.insert = vi.fn((row: any) => { inserted = row; return makeChain({ data: { ...row, id: 'a2' }, error: null }); });
          return chain;
        }
        return makeChain({ data: { name: 'Acme' }, error: null });
      });
      await duplicateAsset('a1');
      expect(inserted.equipment_item_id).toBe('item-1');
      for (const key of ['manufacturer_model', 'category', 'type', 'insurance_class']) {
        expect(inserted).not.toHaveProperty(key);
      }
      expect(inserted.description).toBe('Notes');
    });

    it('the copy has no purchase link (it was not on that invoice; #131)', async () => {
      const original = { id: 'a1', manufacturer_model: 'SM58', organization_id: 'org-1', purchase_id: 'p1', purchase_line_id: 'line-1' };
      let inserted: any;
      mockSupabase.from.mockImplementation((table: string) => {
        if (table === 'assets') {
          const chain = makeChain({ data: original, error: null });
          chain.insert = vi.fn((row: any) => { inserted = row; return makeChain({ data: { ...row, id: 'a2' }, error: null }); });
          return chain;
        }
        return makeChain({ data: { name: 'Acme' }, error: null });
      });
      await duplicateAsset('a1');
      expect(inserted).toBeDefined();
      expect(inserted.purchase_id ?? null).toBeNull();
      // Nor on its purchase line (#180's assets.purchase_line_id)
      expect(inserted.purchase_line_id ?? null).toBeNull();
    });

    it('the copy carries the record\'s own notes, not the item\'s', async () => {
      const original = {
        id: 'a1', organization_id: 'org-1', manufacturer_model: 'SM58', description: 'Left spool, 50 ft',
        item: { category: 'Audio', manufacturer_model: 'SM58', type: null, insurance_class: null, description: 'Item notes' },
      };
      let inserted: any;
      mockSupabase.from.mockImplementation((table: string) => {
        if (table === 'assets') {
          const chain = makeChain({ data: original, error: null });
          chain.insert = vi.fn((row: any) => { inserted = row; return makeChain({ data: { ...row, id: 'a2' }, error: null }); });
          return chain;
        }
        return makeChain({ data: { name: 'Acme' }, error: null });
      });
      await duplicateAsset('a1');
      expect(inserted.description).toBe('Left spool, 50 ft');
      expect(inserted).not.toHaveProperty('item_notes');
      expect(inserted).not.toHaveProperty('item');
    });

    it('the copy carries none of the original\'s maintenance (#186)', async () => {
      const original = {
        id: 'a1', manufacturer_model: 'K12', organization_id: 'org-1', status: 'Active',
        maintenance_notes: 'rattles', maintenance_location: 'Bench', maintenance_expected_back: '2026-11-03',
        maintenance_since: '2026-10-22T00:00:00Z', maintenance_by: 'u1', maintenance_from: 'lot-1',
        status_before_maintenance: 'Active', maintenance_pending: true, maintenance_pending_gig_id: 'g1',
        maintenance_pending_quantity: 1,
      };
      let inserted: any;
      mockSupabase.from.mockImplementation((table: string) => {
        if (table === 'assets') {
          const chain = makeChain({ data: original, error: null });
          chain.insert = vi.fn((row: any) => { inserted = row; return makeChain({ data: { ...row, id: 'a2' }, error: null }); });
          return chain;
        }
        return makeChain({ data: { name: 'Acme' }, error: null });
      });
      await duplicateAsset('a1');
      for (const key of ['maintenance_notes', 'maintenance_location', 'maintenance_expected_back', 'maintenance_since',
        'maintenance_by', 'maintenance_from', 'status_before_maintenance', 'maintenance_pending',
        'maintenance_pending_gig_id', 'maintenance_pending_quantity']) {
        expect(inserted).not.toHaveProperty(key);
      }
    });

    it('the copy has no recovery period (only depreciated equipment has one; #125)', async () => {
      const original = { id: 'a1', manufacturer_model: 'X32', organization_id: 'org-1', purchase_id: 'p1', recovery_period: 7 };
      let inserted: any;
      mockSupabase.from.mockImplementation((table: string) => {
        if (table === 'assets') {
          const chain = makeChain({ data: original, error: null });
          chain.insert = vi.fn((row: any) => { inserted = row; return makeChain({ data: { ...row, id: 'a2' }, error: null }); });
          return chain;
        }
        return makeChain({ data: { name: 'Acme' }, error: null });
      });
      await duplicateAsset('a1');
      expect(inserted.recovery_period ?? null).toBeNull();
    });

    it('logs asset.created for duplicated asset', async () => {
      const assetId = 'a1';
      const originalAsset = { id: 'a1', manufacturer_model: 'Original', organization_id: 'org-1' };
      const mockResult = { id: 'a2', manufacturer_model: 'Original', organization_id: 'org-1' };

      mockSupabase.from.mockImplementation((table: string) => {
        if (table === 'assets') {
          const chain = makeChain({ data: originalAsset, error: null });
          chain.insert = vi.fn().mockReturnValue(makeChain({ data: mockResult, error: null }));
          return chain;
        }
        if (table === 'organizations') return makeChain({ data: { name: 'Acme' }, error: null });
        return makeChain({ data: {}, error: null });
      });
      (requireAuth as any).mockResolvedValue({ supabase: mockSupabase, user: { id: 'user-1' } });

      await duplicateAsset(assetId);

      expect(logActivity).toHaveBeenCalledWith(expect.objectContaining({
        event_type: 'asset.created',
        entity_id: 'a2',
        context: expect.objectContaining({
          asset_model: 'Original'
        })
      }));
    });
  });

  describe('getAssetDepreciatedDate (#183)', () => {
    it('finds a second unit’s depreciated line through its purchase_line_id, not the line’s asset_id', async () => {
      const assetChain = makeChain({ data: { purchase_line_id: 'line-1' }, error: null });
      const lineChain = makeChain({ data: [{ purchase_date: '2026-06-01', parent: null }], error: null });
      mockSupabase.from.mockImplementation((t: string) => (t === 'assets' ? assetChain : lineChain));

      expect(await getAssetDepreciatedDate('unit-2')).toBe('2026-06-01');
      expect(lineChain.or).toHaveBeenCalledWith('id.eq.line-1,asset_id.eq.unit-2');
      expect(lineChain.eq).toHaveBeenCalledWith('tax_treatment', 'depreciate');
    });

    it('uses the invoice’s date when the line has none, and null when nothing is depreciated', async () => {
      const assetChain = makeChain({ data: { purchase_line_id: null }, error: null });
      const lineChain = makeChain({ data: [{ purchase_date: null, parent: { purchase_date: '2026-05-30' } }], error: null });
      mockSupabase.from.mockImplementation((t: string) => (t === 'assets' ? assetChain : lineChain));
      expect(await getAssetDepreciatedDate('a1')).toBe('2026-05-30');
      expect(lineChain.or).toHaveBeenCalledWith('asset_id.eq.a1');

      mockSupabase.from.mockImplementation((t: string) => (t === 'assets' ? assetChain : makeChain({ data: [], error: null })));
      expect(await getAssetDepreciatedDate('a1')).toBeNull();
    });
  });

  describe('createAssets (#183)', () => {
    it('saves several units in one insert, with who made them, and logs each', async () => {
      const rows = [{ id: 'u1', organization_id: 'org-1', manufacturer_model: 'Shure ULXD2', category: 'Audio' },
                    { id: 'u2', organization_id: 'org-1', manufacturer_model: 'Shure ULXD2', category: 'Audio' }];
      const assetChain = makeChain({ data: rows, error: null });
      mockSupabase.from.mockImplementation((t: string) => (t === 'assets' ? assetChain : makeChain({ data: { name: 'Org' }, error: null })));

      const out = await createAssets([
        { organization_id: 'org-1', manufacturer_model: 'Shure ULXD2', category: 'Audio', serial_number: 'SN1', quantity: 1 },
        { organization_id: 'org-1', manufacturer_model: 'Shure ULXD2', category: 'Audio', tag_number: 'T2', quantity: 1 },
      ]);

      expect(out).toEqual(rows);
      expect(assetChain.insert).toHaveBeenCalledTimes(1);
      const inserted = assetChain.insert.mock.calls[0][0];
      expect(inserted).toHaveLength(2);
      expect(inserted.every((r: any) => r.created_by === 'user-1' && r.updated_by === 'user-1')).toBe(true);
      expect(logActivity).toHaveBeenCalledTimes(2);
    });

    it('saves nothing for no units', async () => {
      expect(await createAssets([])).toEqual([]);
      expect(mockSupabase.from).not.toHaveBeenCalled();
    });
  });

  // #529 (stage C1): a unit or lot has no name or category of its own, so the activity log takes them from its item.
  describe('activity log names the item (#529)', () => {
    const items = [
      { id: 'item-1', manufacturer_model: 'QSC K12.2', category: 'Audio' },
      { id: 'item-2', manufacturer_model: 'Speaker Stand', category: 'Staging' },
    ];
    const withItems = (assets: (table: string) => any) => {
      mockSupabase.from.mockImplementation((table: string) => {
        if (table === 'organizations') return makeChain({ data: { name: 'Acme' }, error: null });
        if (table === 'equipment_items') return makeChain({ data: items, error: null });
        return assets(table);
      });
      (requireAuth as any).mockResolvedValue({ supabase: mockSupabase, user: { id: 'user-1' } });
    };

    it('createAsset logs the item\'s name and category', async () => {
      const row = { id: 'a1', organization_id: 'org-1', equipment_item_id: 'item-1', quantity: 1 };
      withItems(() => makeChain({ data: row, error: null }));
      await createAsset({ organization_id: 'org-1', equipment_item_id: 'item-1' } as any);
      expect(logActivity).toHaveBeenCalledWith(expect.objectContaining({
        event_type: 'asset.created', entity_id: 'a1',
        context: expect.objectContaining({ asset_model: 'QSC K12.2', category: 'Audio' }),
      }));
    });

    it('createAssets logs each record with its own item\'s name and category', async () => {
      const rows = [
        { id: 'a1', organization_id: 'org-1', equipment_item_id: 'item-1' },
        { id: 'a2', organization_id: 'org-1', equipment_item_id: 'item-2' },
      ];
      withItems(() => makeChain({ data: rows, error: null }));
      await createAssets([{ organization_id: 'org-1', equipment_item_id: 'item-1' }, { organization_id: 'org-1', equipment_item_id: 'item-2' }] as any);
      expect(logActivity).toHaveBeenCalledWith(expect.objectContaining({ entity_id: 'a1', context: expect.objectContaining({ asset_model: 'QSC K12.2', category: 'Audio' }) }));
      expect(logActivity).toHaveBeenCalledWith(expect.objectContaining({ entity_id: 'a2', context: expect.objectContaining({ asset_model: 'Speaker Stand', category: 'Staging' }) }));
    });

    it('updateAsset logs the item\'s name and category with the changed notes', async () => {
      const pre = { id: 'a1', organization_id: 'org-1', equipment_item_id: 'item-1', description: 'old', organization: { name: 'Acme' },
        item: { manufacturer_model: 'QSC K12.2', category: 'Audio', type: null, description: null, insurance_class: null } };
      withItems((table) => {
        const chain = makeChain({ data: pre, error: null });
        chain.update = vi.fn().mockReturnValue(makeChain({ data: { id: 'a1', description: 'new' }, error: null }));
        return table === 'assets' ? chain : makeChain({ data: {}, error: null });
      });
      await updateAsset('a1', { description: 'new' });
      expect(logActivity).toHaveBeenCalledWith(expect.objectContaining({
        event_type: 'asset.updated',
        context: expect.objectContaining({ asset_model: 'QSC K12.2', category: 'Audio', field_changes: [{ field: 'description', from: 'old', to: 'new' }] }),
      }));
    });

    it('logAssetSaved (a purchase save) logs the item\'s name and category', async () => {
      withItems(() => makeChain({ data: {}, error: null }));
      await logAssetSaved(
        { id: 'a1', organization_id: 'org-1', equipment_item_id: 'item-1', description: 'a' },
        { id: 'a1', organization_id: 'org-1', equipment_item_id: 'item-1', description: 'b' },
      );
      expect(logActivity).toHaveBeenCalledWith(expect.objectContaining({
        event_type: 'asset.updated',
        context: expect.objectContaining({ asset_model: 'QSC K12.2', category: 'Audio' }),
      }));
    });

    it('a record with no item still logs, with blanks', async () => {
      withItems(() => makeChain({ data: { id: 'a3', organization_id: 'org-1', equipment_item_id: null }, error: null }));
      await createAsset({ organization_id: 'org-1' } as any);
      expect(logActivity).toHaveBeenCalledWith(expect.objectContaining({ entity_id: 'a3', context: expect.objectContaining({ asset_model: '', category: '' }) }));
    });
  });
});
