import { beforeEach, describe, expect, it, vi } from 'vitest';

// Stage 3 part 3a: a gig's plan (kits, loose items) goes through the outbox. Each change is safe to send twice, and an
// earlier change that fails holds back the later ones for the same gig only.
const mockFrom = vi.hoisted(() => vi.fn());
const mockRpc = vi.hoisted(() => vi.fn());
vi.mock('../../utils/supabase/client', () => ({
  createClient: vi.fn(() => ({
    from: mockFrom, rpc: mockRpc,
    auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: 'user-1' } } } }) },
  })),
}));
vi.mock('../../utils/idb/store', () => ({
  idbStore: {
    getOutbox: vi.fn().mockResolvedValue([]),
    addToOutbox: vi.fn().mockResolvedValue(1),
    removeFromOutbox: vi.fn().mockResolvedValue(undefined),
    updateOutboxItem: vi.fn().mockResolvedValue(undefined),
  },
}));
vi.mock('./receiptOutbox.service', () => ({ sendQueuedReceipt: vi.fn() }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { offlineSyncService } from './offlineSync.service';
import { idbStore, type OutboxItem } from '../../utils/idb/store';
import { toast } from 'sonner';

type Op = [string, ...unknown[]];
interface Call { table: string; verb: string; payload?: any; ops: Op[] }
type Answer = (c: Call) => { data: any; error: any };

function recording(answer: Answer) {
  const calls: Call[] = [];
  mockFrom.mockImplementation((table: string) => {
    const call: Call = { table, verb: 'select', ops: [] };
    calls.push(call);
    const c: any = {};
    for (const m of ['select', 'eq', 'is', 'neq', 'in', 'order', 'limit']) c[m] = (...a: unknown[]) => { call.ops.push([m, ...a]); return c; };
    c.insert = (p: any) => { call.verb = 'insert'; call.payload = p; return c; };
    c.update = (p: any) => { call.verb = 'update'; call.payload = p; return c; };
    c.delete = () => { call.verb = 'delete'; return c; };
    c.maybeSingle = () => Promise.resolve(answer(call));
    c.single = () => Promise.resolve(answer(call));
    c.then = (res: any, rej: any) => Promise.resolve(answer(call)).then(res, rej);
    return c;
  });
  return calls;
}
const ok = { data: null, error: null };
const err = (code: string, message = 'refused') => ({ data: null, error: { code, message } });
const used = (c: Call, m: string, col: string, v?: unknown) => c.ops.some(([op, a, b]) => op === m && a === col && (v === undefined || b === v));
const writes = (calls: Call[]) => calls.filter((c) => c.verb !== 'select');
const item = (type: OutboxItem['type'], payload: any, extra: Partial<OutboxItem> = {}): OutboxItem =>
  ({ id: 1, type, payload, timestamp: Date.now(), attempts: 0, actor_id: 'user-1', ...extra });

beforeEach(() => {
  vi.clearAllMocks();
  mockRpc.mockResolvedValue({ data: 'hidden-kit', error: null });
});

describe('GIG_KIT_PLAN_ADD', () => {
  const payload = { organization_id: 'org-1', gig_id: 'gig-1', kit_id: 'kit-1', assigned_by: 'user-1' };
  it('plans the kit for the gig (not as added at pack-out)', async () => {
    const calls = recording(() => ok);
    await offlineSyncService.syncItem(item('GIG_KIT_PLAN_ADD', payload));
    expect(calls[0].table).toBe('gig_kit_assignments');
    expect(calls[0].payload).toEqual({ ...payload, added_at_pack_out: false });
  });
  it('already planned (a retry) counts as done', async () => {
    recording(() => err('23505'));
    await expect(offlineSyncService.syncItem(item('GIG_KIT_PLAN_ADD', payload))).resolves.toBeUndefined();
  });
  it('a refusal is told and dropped, not retried', async () => {
    recording(() => err('42501', 'Inactive'));
    await expect(offlineSyncService.syncItem(item('GIG_KIT_PLAN_ADD', payload))).resolves.toBeUndefined();
    expect(toast.error).toHaveBeenCalledWith('Kit not added to the gig: Inactive');
  });
  it('a kit that is gone is told and dropped', async () => {
    recording(() => err('23503'));
    await expect(offlineSyncService.syncItem(item('GIG_KIT_PLAN_ADD', payload))).resolves.toBeUndefined();
    expect(toast.error).toHaveBeenCalledWith('That kit is no longer available');
  });
  it('anything else is thrown, to be retried', async () => {
    recording(() => err('08006', 'network'));
    await expect(offlineSyncService.syncItem(item('GIG_KIT_PLAN_ADD', payload))).rejects.toMatchObject({ code: '08006' });
  });
});

describe('GIG_KIT_PLAN_REMOVE', () => {
  const payload = { organization_id: 'org-1', gig_id: 'gig-1', kit_id: 'kit-1' };
  it('removes only the planned assignment of that kit on that gig, in that organization', async () => {
    const calls = recording((c) => (c.verb === 'delete' && c.table === 'gig_kit_assignments' ? { data: [{ id: 'a1' }], error: null } : ok));
    await offlineSyncService.syncItem(item('GIG_KIT_PLAN_REMOVE', payload));
    const del = calls.find((c) => c.table === 'gig_kit_assignments')!;
    expect(del.verb).toBe('delete');
    for (const [col, v] of [['organization_id', 'org-1'], ['gig_id', 'gig-1'], ['kit_id', 'kit-1'], ['added_at_pack_out', false]] as const) expect(used(del, 'eq', col, v)).toBe(true);
    expect(calls.some((c) => c.table === 'inventory_tracking')).toBe(false);
  });
  it('clears the kit\'s check-off rows for the gig when asked', async () => {
    const calls = recording((c) => (c.table === 'gig_kit_assignments' ? { data: [{ id: 'a1' }], error: null } : ok));
    await offlineSyncService.syncItem(item('GIG_KIT_PLAN_REMOVE', { ...payload, clear_tracking: true }));
    const rows = calls.find((c) => c.table === 'inventory_tracking')!;
    expect(rows.verb).toBe('delete');
    for (const [col, v] of [['organization_id', 'org-1'], ['gig_id', 'gig-1'], ['kit_id', 'kit-1']] as const) expect(used(rows, 'eq', col, v)).toBe(true);
  });
  it('already removed counts as done, and the rows still go', async () => {
    const calls = recording(() => ({ data: [], error: null }));
    await expect(offlineSyncService.syncItem(item('GIG_KIT_PLAN_REMOVE', { ...payload, clear_tracking: true }))).resolves.toBeUndefined();
    expect(calls.some((c) => c.table === 'inventory_tracking' && c.verb === 'delete')).toBe(true);
  });
  it('names no kit: nothing happens', async () => {
    const calls = recording(() => ok);
    await offlineSyncService.syncItem(item('GIG_KIT_PLAN_REMOVE', { ...payload, kit_id: null }));
    expect(calls).toHaveLength(0);
  });
  it('a refusal is told and dropped', async () => {
    recording(() => err('42501', 'not allowed'));
    await expect(offlineSyncService.syncItem(item('GIG_KIT_PLAN_REMOVE', payload))).resolves.toBeUndefined();
    expect(toast.error).toHaveBeenCalledWith('Kit not removed from the gig: not allowed');
  });
});

describe('GIG_LOOSE_LINE_SET', () => {
  const base = { organization_id: 'org-1', gig_id: 'gig-1', line_id: 'line-1', quantity: 3 };
  it('makes sure the gig\'s hidden kit exists, then adds the line with its own id', async () => {
    const calls = recording(() => ok);
    await offlineSyncService.syncItem(item('GIG_LOOSE_LINE_SET', { ...base, asset_id: 'lot-1' }));
    expect(mockRpc).toHaveBeenCalledWith('ensure_gig_loose_kit', { p_gig: 'gig-1', p_org: 'org-1' });
    const look = calls[0];
    expect(look.table).toBe('kit_components');
    expect(used(look, 'eq', 'kit_id', 'hidden-kit')).toBe(true);
    expect(used(look, 'eq', 'asset_id', 'lot-1')).toBe(true);
    const insert = calls.find((c) => c.verb === 'insert')!;
    expect(insert.payload).toEqual({ id: 'line-1', kit_id: 'hidden-kit', asset_id: 'lot-1', equipment_item_id: null, quantity: 3 });
  });
  it('an "any" line is looked up and written by its item', async () => {
    const calls = recording(() => ok);
    await offlineSyncService.syncItem(item('GIG_LOOSE_LINE_SET', { ...base, equipment_item_id: 'item-1' }));
    expect(used(calls[0], 'eq', 'equipment_item_id', 'item-1')).toBe(true);
    expect(calls.find((c) => c.verb === 'insert')!.payload).toMatchObject({ asset_id: null, equipment_item_id: 'item-1' });
  });
  it('a line already there is set to the quantity, not added to (so a retry cannot double it)', async () => {
    const calls = recording((c) => (c.verb === 'select' ? { data: { id: 'line-9', quantity: 3 }, error: null } : ok));
    await offlineSyncService.syncItem(item('GIG_LOOSE_LINE_SET', { ...base, quantity: 5, asset_id: 'lot-1' }));
    expect(calls.some((c) => c.verb === 'insert')).toBe(false);
    const upd = calls.find((c) => c.verb === 'update')!;
    expect(upd.payload).toEqual({ quantity: 5 });
    expect(used(upd, 'eq', 'id', 'line-9')).toBe(true);
  });
  it('sending the same change twice leaves one line', async () => {
    let stored: any = null;
    recording((c) => {
      if (c.verb === 'select') return { data: stored, error: null };
      if (c.verb === 'insert') { stored = { id: c.payload.id, quantity: c.payload.quantity }; return ok; }
      if (c.verb === 'update') { stored.quantity = c.payload.quantity; return ok; }
      return ok;
    });
    const change = item('GIG_LOOSE_LINE_SET', { ...base, asset_id: 'lot-1' });
    await offlineSyncService.syncItem(change);
    await offlineSyncService.syncItem(change);
    expect(stored).toEqual({ id: 'line-1', quantity: 3 });
  });
  it('a quantity that is not a whole number of at least 1 is made one', async () => {
    const calls = recording(() => ok);
    await offlineSyncService.syncItem(item('GIG_LOOSE_LINE_SET', { ...base, quantity: 0, asset_id: 'lot-1' }));
    expect(calls.find((c) => c.verb === 'insert')!.payload.quantity).toBe(1);
  });
  it('names neither a unit or lot nor an item: nothing happens', async () => {
    const calls = recording(() => ok);
    await offlineSyncService.syncItem(item('GIG_LOOSE_LINE_SET', { ...base }));
    expect(calls).toHaveLength(0);
    expect(mockRpc).not.toHaveBeenCalled();
  });
  it('an Inactive organization (the database refuses) is told and dropped', async () => {
    const calls = recording(() => ok);
    mockRpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'An Inactive organization can\'t add equipment to the gig.' } });
    await expect(offlineSyncService.syncItem(item('GIG_LOOSE_LINE_SET', { ...base, asset_id: 'lot-1' }))).resolves.toBeUndefined();
    expect(toast.error).toHaveBeenCalledWith('Loose items weren\'t updated: An Inactive organization can\'t add equipment to the gig.');
    expect(calls).toHaveLength(0);
  });
  it('a gig, item or lot that is gone (foreign key) is told and dropped', async () => {
    recording((c) => (c.verb === 'insert' ? err('23503') : ok));
    await expect(offlineSyncService.syncItem(item('GIG_LOOSE_LINE_SET', { ...base, asset_id: 'lot-1' }))).resolves.toBeUndefined();
    expect(toast.error).toHaveBeenCalledWith('Loose items weren\'t updated: that equipment is no longer available');
  });
  it('a network or server error is thrown, to be retried', async () => {
    recording((c) => (c.verb === 'insert' ? err('08006', 'down') : ok));
    await expect(offlineSyncService.syncItem(item('GIG_LOOSE_LINE_SET', { ...base, asset_id: 'lot-1' }))).rejects.toMatchObject({ code: '08006' });
  });
  it('an error from the hidden-kit call that is not a refusal is thrown, to be retried', async () => {
    recording(() => ok);
    mockRpc.mockResolvedValue({ data: null, error: { code: '08006', message: 'down' } });
    await expect(offlineSyncService.syncItem(item('GIG_LOOSE_LINE_SET', { ...base, asset_id: 'lot-1' }))).rejects.toMatchObject({ code: '08006' });
  });
});

describe('GIG_LOOSE_LINE_REMOVE', () => {
  const payload = { organization_id: 'org-1', gig_id: 'gig-1', line_id: 'line-1' };
  it('finds the gig\'s hidden kit for the organization and deletes that line from it', async () => {
    const calls = recording((c) => (c.table === 'kits' ? { data: { id: 'hidden-kit' }, error: null } : ok));
    await offlineSyncService.syncItem(item('GIG_LOOSE_LINE_REMOVE', payload));
    const find = calls.find((c) => c.table === 'kits')!;
    expect(used(find, 'eq', 'organization_id', 'org-1')).toBe(true);
    expect(used(find, 'eq', 'loose_for_gig_id', 'gig-1')).toBe(true);
    const del = calls.find((c) => c.table === 'kit_components')!;
    expect(del.verb).toBe('delete');
    expect(used(del, 'eq', 'id', 'line-1')).toBe(true);
    expect(used(del, 'eq', 'kit_id', 'hidden-kit')).toBe(true);
  });
  it('no hidden kit (nothing was ever added): done, nothing deleted', async () => {
    const calls = recording(() => ok);
    await expect(offlineSyncService.syncItem(item('GIG_LOOSE_LINE_REMOVE', payload))).resolves.toBeUndefined();
    expect(writes(calls)).toHaveLength(0);
  });
  it('names no line: nothing happens', async () => {
    const calls = recording(() => ok);
    await offlineSyncService.syncItem(item('GIG_LOOSE_LINE_REMOVE', { ...payload, line_id: null }));
    expect(calls).toHaveLength(0);
  });
  it('a refusal is told and dropped', async () => {
    recording((c) => (c.table === 'kits' ? { data: { id: 'hidden-kit' }, error: null } : err('42501', 'not allowed')));
    await expect(offlineSyncService.syncItem(item('GIG_LOOSE_LINE_REMOVE', payload))).resolves.toBeUndefined();
    expect(toast.error).toHaveBeenCalledWith('Loose items weren\'t updated: not allowed');
  });
});

describe('the outbox keeps a gig\'s changes in order, and no one else\'s', () => {
  const sets = (id: number, gig: string, extra: Partial<OutboxItem> = {}) =>
    item('GIG_LOOSE_LINE_SET', { organization_id: 'org-1', gig_id: gig, line_id: `l${id}`, asset_id: 'lot-1', quantity: id }, { id, group: `gig:${gig}`, ...extra });
  const send = async (items: OutboxItem[]) => {
    (idbStore.getOutbox as any).mockResolvedValue(items);
    await offlineSyncService.sendOutbox();
  };
  const attempted = () => (idbStore.removeFromOutbox as any).mock.calls.map((c: any[]) => c[0]);

  it('a failed change holds back the later ones of its gig for that pass, and they wait', async () => {
    recording((c) => (c.verb === 'insert' && c.payload.id === 'l1' ? err('08006', 'down') : ok));
    const items = [sets(1, 'gig-A'), sets(2, 'gig-A')];
    await send(items);
    expect(attempted()).toEqual([]);
    expect(items[0].attempts).toBe(1);
    expect(items[1].attempts).toBe(0);
    expect(items[1].failed).toBeUndefined();
  });
  it('another gig\'s changes still go', async () => {
    recording((c) => (c.verb === 'insert' && c.payload.id === 'l1' ? err('08006', 'down') : ok));
    await send([sets(1, 'gig-A'), sets(2, 'gig-A'), sets(3, 'gig-B')]);
    expect(attempted()).toEqual([3]);
  });
  it('a change with no group never holds anything back, and is never held back (as before)', async () => {
    recording((c) => (c.verb === 'insert' && c.payload.id === 'l1' ? err('08006', 'down') : ok));
    const loose = (id: number) => ({ ...sets(id, 'gig-A'), group: undefined });
    await send([loose(1), loose(2), sets(3, 'gig-A')]);
    expect(attempted()).toEqual([2, 3]);
  });
  it('a change that gave up for good does not hold back the later ones', async () => {
    recording(() => ok);
    await send([sets(1, 'gig-A', { failed: true, attempts: 5 }), sets(2, 'gig-A')]);
    expect(attempted()).toEqual([2]);
  });
  it('when the first one goes through, the second goes too, in order', async () => {
    const calls = recording(() => ok);
    await send([sets(1, 'gig-A'), sets(2, 'gig-A')]);
    expect(attempted()).toEqual([1, 2]);
    expect(calls.filter((c) => c.verb === 'insert').map((c) => c.payload.id)).toEqual(['l1', 'l2']);
  });
});

describe('what the screen can show about the queue', () => {
  beforeEach(() => {
    (idbStore.getOutbox as any).mockResolvedValue([
      item('GIG_KIT_PLAN_ADD', {}, { id: 1, group: 'gig:A' }),
      item('GIG_LOOSE_LINE_SET', {}, { id: 2, group: 'gig:A', failed: true, attempts: 5 }),
      item('GIG_LOOSE_LINE_SET', {}, { id: 3, group: 'gig:B' }),
      item('INVENTORY_SCAN', {}, { id: 4 }),
      item('GIG_LOOSE_LINE_SET', {}, { id: 5, group: 'gig:A', actor_id: 'someone-else' }),
    ]);
  });
  it('counts waiting and failed changes of the signed-in person, for one group or for all', async () => {
    await expect(offlineSyncService.changeCounts('gig:A')).resolves.toEqual({ waiting: 1, failed: 1 });
    await expect(offlineSyncService.changeCounts()).resolves.toEqual({ waiting: 3, failed: 1 });
  });
  it('lists the changes of a group, failed ones marked', async () => {
    const list = await offlineSyncService.listChanges('gig:A');
    expect(list.map((c) => [c.id, c.type, !!c.failed])).toEqual([[1, 'GIG_KIT_PLAN_ADD', false], [2, 'GIG_LOOSE_LINE_SET', true]]);
  });
});
