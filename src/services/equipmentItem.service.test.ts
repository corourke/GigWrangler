import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getItems, getItem, updateItem, getContainerPieces, getItemKitLines, moveEquipmentToItem, deleteEquipmentItem, findOrCreateEquipmentItem } from './equipmentItem.service';
import { createClient } from '../utils/supabase/client';
import { requireAuth } from '../utils/supabase/auth-utils';

vi.mock('../utils/supabase/client', () => ({ createClient: vi.fn() }));
vi.mock('../utils/supabase/auth-utils', () => ({ requireAuth: vi.fn() }));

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

describe('equipmentItem.service', () => {
  let supabase: any;
  beforeEach(() => {
    vi.clearAllMocks();
    supabase = { from: vi.fn() };
    (createClient as any).mockReturnValue(supabase);
    (requireAuth as any).mockResolvedValue({ supabase, user: { id: 'user-1' } });
  });

  describe('getItems', () => {
    it('loads the organization’s items with their units and lots', async () => {
      const rows = [{ id: 'k12', manufacturer_model: 'QSC K12.2', records: [{ id: 'a1' }] }];
      const chain = makeChain({ data: rows, error: null });
      supabase.from.mockReturnValue(chain);

      await expect(getItems('org-1')).resolves.toMatchObject(rows);
      expect(supabase.from).toHaveBeenCalledWith('equipment_items');
      expect(chain.select).toHaveBeenCalledWith('*, records:assets(*)');
      expect(chain.eq).toHaveBeenCalledWith('organization_id', 'org-1');
    });

    it('gives each unit and lot its item’s category, name, type, insurance class and notes (a record has none of its own)', async () => {
      const rows = [{
        id: 'k12', manufacturer_model: 'QSC K12.2', category: 'Audio', type: 'Speaker', insurance_class: 'Class A', description: 'Item notes',
        records: [{ id: 'a1', tag_number: 'T-1', description: 'Lot notes' }, { id: 'a2', tag_number: 'T-2' }],
      }];
      supabase.from.mockReturnValue(makeChain({ data: rows, error: null }));

      const [item] = await getItems('org-1');
      expect(item.records[0]).toMatchObject({
        id: 'a1', tag_number: 'T-1', category: 'Audio', manufacturer_model: 'QSC K12.2', type: 'Speaker',
        insurance_class: 'Class A', item_notes: 'Item notes', description: 'Lot notes',
      });
      expect(item.records[1]).toMatchObject({ id: 'a2', category: 'Audio', manufacturer_model: 'QSC K12.2', type: 'Speaker', insurance_class: 'Class A' });
    });

    it('gives an item with no records an empty list', async () => {
      supabase.from.mockReturnValue(makeChain({ data: [{ id: 'x', records: null }], error: null }));
      expect((await getItems('org-1'))[0].records).toEqual([]);
    });
  });

  describe('getItem', () => {
    it('gives each of its records the item’s fields too', async () => {
      supabase.from.mockReturnValue(makeChain({
        data: { id: 'k12', manufacturer_model: 'QSC K12.2', category: 'Audio', type: null, insurance_class: null, description: null, records: [{ id: 'a1' }] },
        error: null,
      }));
      const item = await getItem('k12');
      expect(item.records[0]).toMatchObject({ id: 'a1', category: 'Audio', manufacturer_model: 'QSC K12.2', type: null, insurance_class: null, item_notes: null });
    });

    it('loads one item with its records', async () => {
      const chain = makeChain({ data: { id: 'k12', records: [] }, error: null });
      supabase.from.mockReturnValue(chain);
      await expect(getItem('k12')).resolves.toEqual({ id: 'k12', records: [] });
      expect(chain.eq).toHaveBeenCalledWith('id', 'k12');
    });
  });

  describe('updateItem', () => {
    // #529: the item is the one place these fields live; the database keeps the records' old copies in step.
    it('updates only the item, and copies nothing onto its units and lots', async () => {
      const itemChain = makeChain({ data: { id: 'k12', manufacturer_model: 'QSC K12.2' }, error: null });
      supabase.from.mockReturnValue(itemChain);

      await updateItem('k12', { manufacturer_model: 'QSC K12.2', insurance_class: 'Class B', description: 'Notes' });

      expect(itemChain.update).toHaveBeenCalledWith(expect.objectContaining({
        manufacturer_model: 'QSC K12.2', insurance_class: 'Class B', description: 'Notes', updated_by: 'user-1',
      }));
      expect(supabase.from).not.toHaveBeenCalledWith('assets');
    });

    it('saves a cleared optional field as empty (null), not as a blank string', async () => {
      const itemChain = makeChain({ data: { id: 'k12' }, error: null });
      supabase.from.mockReturnValue(itemChain);
      await updateItem('k12', { insurance_class: '  ', description: '', manufacturer_model: ' QSC K12.2 ' });
      expect(itemChain.update).toHaveBeenCalledWith(expect.objectContaining({ insurance_class: null, description: null, manufacturer_model: 'QSC K12.2' }));
    });

    it('doesn’t touch the records for fields that only the item has', async () => {
      const itemChain = makeChain({ data: { id: 'k12' }, error: null });
      supabase.from.mockReturnValue(itemChain);
      await updateItem('k12', {} as any);
      expect(supabase.from).not.toHaveBeenCalledWith('assets');
    });

    it('explains a clash with another item of the same model and category', async () => {
      supabase.from.mockReturnValue(makeChain({ data: null, error: { code: '23505', message: 'duplicate key' } }));
      await expect(updateItem('k12', { manufacturer_model: 'Shure SM58' }))
        .rejects.toThrow('Another item already has this manufacturer & model and category');
    });
  });

  describe('getContainerPieces', () => {
    it('counts pieces inside top-level container kits, per item', async () => {
      const kits = makeChain({ data: [{ id: 'box' }, { id: 'inner' }], error: null });
      const comps = makeChain({ data: [{ kit_id: 'box', child_kit_id: 'inner' }], error: null });
      const unitCache = makeChain({ data: [{ kit_id: 'box', asset_id: 'trunk', total_quantity: 1 }], error: null });
      const itemCache = makeChain({ data: [
        { kit_id: 'box', equipment_item_id: 'xlr25', total_quantity: 10 },
        { kit_id: 'inner', equipment_item_id: 'xlr25', total_quantity: 10 },
      ], error: null });
      supabase.from.mockImplementation((t: string) => ({
        kits, kit_components: comps, kit_flattened_cache: unitCache, kit_flattened_item_cache: itemCache,
      } as any)[t]);

      const counts = await getContainerPieces('org-1', [{ id: 'trunk-item', records: [{ id: 'trunk', status: 'Active' }] }]);
      expect(Object.fromEntries(counts.all)).toEqual({ 'trunk-item': 1, xlr25: 10 });
      expect(kits.eq).toHaveBeenCalledWith('is_container', true);
    });

    it('leaves out the kit being edited, so its own lines aren\'t counted against it (#184)', async () => {
      const kits = makeChain({ data: [{ id: 'box' }, { id: 'case' }], error: null });
      const comps = makeChain({ data: [], error: null });
      const unitCache = makeChain({ data: [], error: null });
      const itemCache = makeChain({ data: [
        { kit_id: 'box', equipment_item_id: 'sm58', total_quantity: 2 },
        { kit_id: 'case', equipment_item_id: 'sm58', total_quantity: 4 },
      ], error: null });
      supabase.from.mockImplementation((t: string) => ({
        kits, kit_components: comps, kit_flattened_cache: unitCache, kit_flattened_item_cache: itemCache,
      } as any)[t]);

      const counts = await getContainerPieces('org-1', [], 'case');
      expect(Object.fromEntries(counts.all)).toEqual({ sm58: 2 });
      expect(itemCache.in).toHaveBeenCalledWith('kit_id', ['box']);
    });

    it('counts every piece in containers, and separately the available ones (#230 follow-up)', async () => {
      const kits = makeChain({ data: [{ id: 'case' }], error: null });
      const comps = makeChain({ data: [], error: null });
      const unitCache = makeChain({ data: [
        { kit_id: 'case', asset_id: 'k1', total_quantity: 1 },
        { kit_id: 'case', asset_id: 'k-maint', total_quantity: 1 },
      ], error: null });
      const itemCache = makeChain({ data: [{ kit_id: 'case', equipment_item_id: 'k12', total_quantity: 1 }], error: null });
      supabase.from.mockImplementation((t: string) => ({
        kits, kit_components: comps, kit_flattened_cache: unitCache, kit_flattened_item_cache: itemCache,
      } as any)[t]);

      const items = [{ id: 'k12', records: [{ id: 'k1', status: 'Active' }, { id: 'k-maint', status: 'Maintenance' }, { id: 'k2', status: 'Active' }] }];
      const pieces = await getContainerPieces('org-1', items);
      expect(Object.fromEntries(pieces.all)).toEqual({ k12: 3 });
      expect(Object.fromEntries(pieces.active)).toEqual({ k12: 2 });
    });

    it('asks for nothing more when there are no container kits', async () => {
      supabase.from.mockReturnValue(makeChain({ data: [], error: null }));
      expect((await getContainerPieces('org-1', [])).all.size).toBe(0);
      expect(supabase.from).toHaveBeenCalledTimes(1);
    });
  });

  describe('getItemKitLines', () => {
    it('finds kit lines that ask for the item ("N × any") or for one of its records', async () => {
      const lines = [
        { id: 'l1', quantity: 2, asset_id: null, equipment_item_id: 'k12', kit: { id: 'pa', name: 'Main PA' } },
        { id: 'l2', quantity: 1, asset_id: 'k12-5', equipment_item_id: null, kit: { id: 'side', name: 'Side Fill' } },
      ];
      const chain = makeChain({ data: lines, error: null });
      supabase.from.mockReturnValue(chain);

      await expect(getItemKitLines('k12', ['k12-5', 'k12-6'])).resolves.toEqual(lines.map((l) => ({ ...l, kit: { ...l.kit, loose: false } })));
      expect(supabase.from).toHaveBeenCalledWith('kit_components');
      expect(chain.or).toHaveBeenCalledWith('equipment_item_id.eq.k12,asset_id.in.(k12-5,k12-6)');
      // kit_components' FK to its kit kept its old name (kit_assets_kit_id_fkey); two FKs point at kits.
      expect(chain.select.mock.calls[0][0]).toContain('kits!kit_assets_kit_id_fkey');
    });

    it('asks only for "any" lines when the item has no records', async () => {
      const chain = makeChain({ data: [], error: null });
      supabase.from.mockReturnValue(chain);
      await getItemKitLines('k12', []);
      expect(chain.or).toHaveBeenCalledWith('equipment_item_id.eq.k12');
    });
  });

  describe('moveEquipmentToItem and deleteEquipmentItem (#516)', () => {
    beforeEach(() => { supabase.rpc = vi.fn(); });

    it('moves a lot or unit with the database function', async () => {
      supabase.rpc.mockResolvedValue({ data: null, error: null });
      await expect(moveEquipmentToItem('asset-1', 'item-2')).resolves.toBeUndefined();
      expect(supabase.rpc).toHaveBeenCalledWith('move_equipment_to_item', { p_asset_id: 'asset-1', p_item_id: 'item-2' });
    });

    it('passes on why a move was refused', async () => {
      supabase.rpc.mockResolvedValue({ data: null, error: { message: 'Equipment can only move to an item of its own organization' } });
      await expect(moveEquipmentToItem('asset-1', 'item-2')).rejects.toMatchObject({ message: expect.stringContaining('own organization') });
    });

    it('finds or makes an item by its name and category with the database function (#529)', async () => {
      supabase.rpc.mockResolvedValue({ data: 'item-7', error: null });
      await expect(findOrCreateEquipmentItem('org-1', {
        manufacturer_model: ' XLR cable ', category: 'Cables', type: 'Cable', description: 'Black', insurance_class: '',
      })).resolves.toBe('item-7');
      expect(supabase.rpc).toHaveBeenCalledWith('find_or_create_equipment_item', {
        p_org: 'org-1', p_category: 'Cables', p_model: 'XLR cable', p_type: 'Cable', p_notes: 'Black', p_insurance_class: null,
      });
    });

    it('deletes an empty item with the database function', async () => {
      supabase.rpc.mockResolvedValue({ data: null, error: null });
      await expect(deleteEquipmentItem('item-1')).resolves.toBeUndefined();
      expect(supabase.rpc).toHaveBeenCalledWith('delete_equipment_item', { p_item_id: 'item-1' });
    });

    it('passes on why a delete was refused', async () => {
      supabase.rpc.mockResolvedValue({ data: null, error: { message: 'This item still has 2 record(s), retired ones included.' } });
      await expect(deleteEquipmentItem('item-1')).rejects.toMatchObject({ message: expect.stringContaining('still has 2 record') });
    });
  });

  describe('getItem: an item that is gone (#523)', () => {
    it('says the item was not found, not a database error', async () => {
      supabase.from.mockReturnValue(makeChain({ data: null, error: null }));
      await expect(getItem('gone')).rejects.toThrow('This item wasn’t found. It may have been deleted.');
    });
  });
});
