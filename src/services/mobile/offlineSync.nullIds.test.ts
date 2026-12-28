import { beforeEach, describe, expect, it, vi } from 'vitest';

// The sweep: a nullable id in an outbox change must never reach the database as `.eq(column, null)` (refused as "not a
// uuid", so the change never synced: the kit-less rows, #564). Every registered handler is run once per payload field,
// with that field null, and the queries it makes are read.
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
    getOutbox: vi.fn().mockResolvedValue([]), addToOutbox: vi.fn(), removeFromOutbox: vi.fn(), updateOutboxItem: vi.fn(),
    getDayOfShow: vi.fn().mockResolvedValue(undefined), putDayOfShow: vi.fn(),
  },
}));
vi.mock('./receiptOutbox.service', () => ({ sendQueuedReceipt: vi.fn() }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { getSyncHandlers } from './offlineSync.service';

/** Every field any handler reads, as a real change would carry it. */
const FULL_PAYLOAD: Record<string, unknown> = {
  organization_id: 'org-1', gig_id: 'gig-1', gigId: 'gig-1', kit_id: 'kit-1', asset_id: 'asset-1', equipment_item_id: 'item-1',
  record_id: 'rec-1', line_id: 'line-1', client_id: 'client-1', assignmentId: 'assign-1', assigned_by: 'user-1', scanned_by: 'user-1',
  user_id: 'user-1', userId: 'user-1', status: 'Checked Out', scanned_at: '2026-10-09T10:00:00Z', quantity: 2, notes: 'n', location: 'l',
  arrived_at: '2026-10-09T10:00:00Z', arrivedAt: '2026-10-09T10:00:00Z', expected_back: null, clear_tracking: true, id: 'id-1',
};

const badEq: string[] = [];
function recordingClient(label: string) {
  mockFrom.mockImplementation(() => {
    const c: any = {};
    for (const m of ['select', 'is', 'in', 'order', 'limit', 'neq', 'gte', 'insert', 'update', 'delete', 'upsert']) c[m] = () => c;
    c.eq = (col: string, v: unknown) => { if (v === null || v === undefined) badEq.push(`${label}: .eq('${col}', ${v})`); return c; };
    const result = { data: [{ id: 'x', quantity: 1 }], error: null };
    c.maybeSingle = () => Promise.resolve({ data: null, error: null });
    c.single = () => Promise.resolve(result);
    c.then = (res: any, rej: any) => Promise.resolve(result).then(res, rej);
    return c;
  });
  mockRpc.mockResolvedValue({ data: 'hidden-kit', error: null });
}

describe('every outbox handler, with each payload field null in turn', () => {
  beforeEach(() => { badEq.length = 0; vi.clearAllMocks(); });

  it('knows its handlers (the sweep is not empty)', () => {
    const types = Object.keys(getSyncHandlers());
    expect(types).toEqual(expect.arrayContaining(['INVENTORY_SCAN', 'INVENTORY_CLEAR', 'KIT_ASSIGNMENT_ADD', 'KIT_ASSIGNMENT_REMOVE', 'GIG_KIT_PLAN_ADD', 'GIG_KIT_PLAN_REMOVE', 'GIG_LOOSE_LINE_SET', 'GIG_LOOSE_LINE_REMOVE']));
  });

  it('never asks the database for `column = null`', async () => {
    for (const [type, handler] of Object.entries(getSyncHandlers())) {
      for (const field of Object.keys(FULL_PAYLOAD)) {
        recordingClient(`${type} with ${field} null`);
        try { await handler({ ...FULL_PAYLOAD, [field]: null }); } catch { /* a refusal or a missing piece is fine here */ }
      }
    }
    expect(badEq).toEqual([]);
  });
});
