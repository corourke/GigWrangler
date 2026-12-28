import { beforeEach, describe, expect, it, vi } from 'vitest';

// Stage 3 part 3a: changing a gig's plan from the phone. Each change is on the device's copy of the packing list at once and
// queued for the server under the gig's group, so it is sent in order and safely twice.
const store = vi.hoisted(() => ({ list: null as any }));
vi.mock('../../utils/idb/store', () => ({
  idbStore: {
    getPackingList: vi.fn(async () => store.list),
    putPackingList: vi.fn(async (_id: string, v: any) => { store.list = v; }),
  },
}));
const queue = vi.hoisted(() => ({ queueTrackingUpdate: vi.fn().mockResolvedValue(1), processOutbox: vi.fn().mockResolvedValue(undefined), listChanges: vi.fn() }));
vi.mock('./offlineSync.service', () => ({ offlineSyncService: queue }));

import { gigPlanService } from './gigPlan.service';

const kitAssignment = (id: string, extra: any = {}) => ({ kit_id: id, notes: null, added_at_pack_out: false, kit: { id, name: id, assets: [], direct_assets: [], any_lines: [], ...extra } });
const looseKit = (lines: { direct?: any[]; any?: any[] } = {}) => kitAssignment('hidden', { name: 'Loose Items', loose_for_gig_id: 'gig-1', direct_assets: lines.direct ?? [], assets: lines.direct ?? [], any_lines: lines.any ?? [] });

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  store.list = { gig_id: 'gig-1', kits: [kitAssignment('rack')], top_level_kit_ids: ['rack'], tracking: [] };
});

describe('gigPlanService.addPlannedKit', () => {
  const params = { gigId: 'gig-1', organizationId: 'org-1', userId: 'user-1', kit: { id: 'kit-2', name: 'FOH', tag_number: null, is_container: false } };
  it('queues the plan under the gig\'s group and shows the kit at once, contents to come', async () => {
    await expect(gigPlanService.addPlannedKit(params)).resolves.toBe(true);
    expect(queue.queueTrackingUpdate).toHaveBeenCalledWith(
      { organization_id: 'org-1', gig_id: 'gig-1', kit_id: 'kit-2', assigned_by: 'user-1' }, 'GIG_KIT_PLAN_ADD', { group: 'gig:gig-1' });
    expect(store.list.top_level_kit_ids).toEqual(['rack', 'kit-2']);
    expect(store.list.kits.at(-1)).toMatchObject({ kit_id: 'kit-2', added_at_pack_out: false, contents_pending: true });
    expect(queue.processOutbox).toHaveBeenCalled();
  });
  it('a kit already on the gig is left alone, and nothing is queued', async () => {
    await expect(gigPlanService.addPlannedKit({ ...params, kit: { ...params.kit, id: 'rack' } })).resolves.toBe(false);
    expect(queue.queueTrackingUpdate).not.toHaveBeenCalled();
  });
  it('offline it is only queued', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    await gigPlanService.addPlannedKit(params);
    expect(queue.queueTrackingUpdate).toHaveBeenCalled();
    expect(queue.processOutbox).not.toHaveBeenCalled();
  });
});

describe('gigPlanService.removePlannedKit', () => {
  const params = { gigId: 'gig-1', organizationId: 'org-1', kitId: 'rack' };
  beforeEach(() => {
    store.list = { ...store.list, tracking: [{ gig_id: 'gig-1', kit_id: 'rack', asset_id: 'a', status: 'Checked Out' }, { gig_id: 'gig-1', kit_id: 'other', asset_id: 'b' }] };
  });
  it('queues the removal and takes the kit off the list; its check-off rows stay unless asked to go', async () => {
    await gigPlanService.removePlannedKit({ ...params, clearTracking: false });
    expect(queue.queueTrackingUpdate).toHaveBeenCalledWith(
      { organization_id: 'org-1', gig_id: 'gig-1', kit_id: 'rack', clear_tracking: false }, 'GIG_KIT_PLAN_REMOVE', { group: 'gig:gig-1' });
    expect(store.list.kits.map((a: any) => a.kit_id)).toEqual([]);
    expect(store.list.top_level_kit_ids).toEqual([]);
    expect(store.list.tracking).toHaveLength(2);
  });
  it('clearing takes that kit\'s check-off rows for the gig too', async () => {
    await gigPlanService.removePlannedKit({ ...params, clearTracking: true });
    expect(queue.queueTrackingUpdate.mock.calls[0][0]).toMatchObject({ clear_tracking: true });
    expect(store.list.tracking.map((r: any) => r.kit_id)).toEqual(['other']);
  });
  it('the gig\'s own loose-items kit is never removed this way', async () => {
    store.list = { ...store.list, kits: [looseKit()], top_level_kit_ids: ['hidden'] };
    await expect(gigPlanService.removePlannedKit({ ...params, kitId: 'hidden', clearTracking: false })).resolves.toBe(false);
    expect(queue.queueTrackingUpdate).not.toHaveBeenCalled();
  });
});

describe('gigPlanService.setLooseLine', () => {
  const lot = { id: 'lot-1', manufacturer_model: 'XLR Cable', tag_number: null, quantity: 10 };
  it('queues the line with its own id, and returns the id', async () => {
    const id = await gigPlanService.setLooseLine({ gigId: 'gig-1', organizationId: 'org-1', record: lot, quantity: 4 });
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(queue.queueTrackingUpdate).toHaveBeenCalledWith(
      { organization_id: 'org-1', gig_id: 'gig-1', line_id: id, asset_id: 'lot-1', quantity: 4 }, 'GIG_LOOSE_LINE_SET', { group: 'gig:gig-1' });
  });
  it('changing a line keeps its id', async () => {
    const id = await gigPlanService.setLooseLine({ gigId: 'gig-1', organizationId: 'org-1', record: lot, quantity: 2, lineId: 'line-7' });
    expect(id).toBe('line-7');
    expect(queue.queueTrackingUpdate.mock.calls[0][0]).toMatchObject({ line_id: 'line-7', quantity: 2 });
  });
  it('an "any" line is queued by its item', async () => {
    await gigPlanService.setLooseLine({ gigId: 'gig-1', organizationId: 'org-1', item: { id: 'item-1', manufacturer_model: 'DI Box' }, quantity: 3 });
    expect(queue.queueTrackingUpdate.mock.calls[0][0]).toMatchObject({ equipment_item_id: 'item-1', quantity: 3 });
    expect(queue.queueTrackingUpdate.mock.calls[0][0]).not.toHaveProperty('asset_id');
  });
  it('with the hidden kit on the device\'s list, the line is on it at once (added, then changed)', async () => {
    store.list = { ...store.list, kits: [kitAssignment('rack'), looseKit()] };
    const id = await gigPlanService.setLooseLine({ gigId: 'gig-1', organizationId: 'org-1', record: lot, quantity: 4 });
    const hidden = () => store.list.kits.find((a: any) => a.kit.loose_for_gig_id).kit;
    expect(hidden().direct_assets).toEqual([{ asset_id: 'lot-1', quantity: 4, line_id: id, asset: expect.objectContaining({ id: 'lot-1', manufacturer_model: 'XLR Cable' }) }]);
    expect(hidden().assets).toHaveLength(1);
    await gigPlanService.setLooseLine({ gigId: 'gig-1', organizationId: 'org-1', record: lot, quantity: 6, lineId: id });
    expect(hidden().direct_assets).toHaveLength(1);
    expect(hidden().direct_assets[0].quantity).toBe(6);
  });
  it('an "any" line goes on the hidden kit\'s any lines', async () => {
    store.list = { ...store.list, kits: [looseKit()] };
    const id = await gigPlanService.setLooseLine({ gigId: 'gig-1', organizationId: 'org-1', item: { id: 'item-1', manufacturer_model: 'DI Box' }, quantity: 2 });
    expect(store.list.kits[0].kit.any_lines).toEqual([{ item_id: 'item-1', item_name: 'DI Box', quantity: 2, line_id: id }]);
  });
  it('without the hidden kit on the list yet, the list is left alone (nothing to check off until it exists)', async () => {
    const before = JSON.stringify(store.list);
    await gigPlanService.setLooseLine({ gigId: 'gig-1', organizationId: 'org-1', record: lot, quantity: 4 });
    expect(JSON.stringify(store.list)).toBe(before);
    expect(queue.queueTrackingUpdate).toHaveBeenCalled();
  });
  it('needs a unit or lot, or an item, and a whole quantity of at least 1', async () => {
    await expect(gigPlanService.setLooseLine({ gigId: 'g', organizationId: 'o', quantity: 1 } as any)).rejects.toThrow(/unit|lot|item/i);
    await expect(gigPlanService.setLooseLine({ gigId: 'g', organizationId: 'o', record: lot, quantity: 0 })).rejects.toThrow(/quantity/i);
    expect(queue.queueTrackingUpdate).not.toHaveBeenCalled();
  });
});

describe('gigPlanService.removeLooseLine', () => {
  it('queues the removal and takes the line off the hidden kit on the list', async () => {
    store.list = { ...store.list, kits: [looseKit({ direct: [{ asset_id: 'lot-1', quantity: 4, line_id: 'line-1', asset: {} }, { asset_id: 'lot-2', quantity: 1, line_id: 'line-2', asset: {} }], any: [{ item_id: 'i', item_name: 'x', quantity: 1, line_id: 'line-3' }] })] };
    await gigPlanService.removeLooseLine({ gigId: 'gig-1', organizationId: 'org-1', lineId: 'line-1' });
    await gigPlanService.removeLooseLine({ gigId: 'gig-1', organizationId: 'org-1', lineId: 'line-3' });
    expect(queue.queueTrackingUpdate).toHaveBeenCalledWith(
      { organization_id: 'org-1', gig_id: 'gig-1', line_id: 'line-1' }, 'GIG_LOOSE_LINE_REMOVE', { group: 'gig:gig-1' });
    const hidden = store.list.kits[0].kit;
    expect(hidden.direct_assets.map((l: any) => l.line_id)).toEqual(['line-2']);
    expect(hidden.assets.map((l: any) => l.asset_id)).toEqual(['lot-2']);
    expect(hidden.any_lines).toEqual([]);
  });
  it('needs a line', async () => {
    await expect(gigPlanService.removeLooseLine({ gigId: 'g', organizationId: 'o', lineId: '' })).rejects.toThrow();
    expect(queue.queueTrackingUpdate).not.toHaveBeenCalled();
  });
});

describe('gigPlanService.pendingChanges', () => {
  it('lists the gig\'s queued changes (for the Edit List to show as waiting or failed)', async () => {
    queue.listChanges.mockResolvedValue([{ id: 1, type: 'GIG_KIT_PLAN_ADD', failed: false }]);
    await expect(gigPlanService.pendingChanges('gig-1')).resolves.toEqual([{ id: 1, type: 'GIG_KIT_PLAN_ADD', failed: false }]);
    expect(queue.listChanges).toHaveBeenCalledWith('gig:gig-1');
  });
});
