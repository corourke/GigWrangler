import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createAsset, createAssets, updateAsset, duplicateAsset } from './asset.service';
import { createClient } from '../utils/supabase/client';
import { requireAuth } from '../utils/supabase/auth-utils';

// #529 (stage C1): the assets table has no category, manufacturer_model, type or insurance_class column: they are
// the item's. A write that names one is refused by the database (PGRST204) and the save is lost, so whatever a
// caller hands the service (a form's whole state, a spread record) must never reach the table.
vi.mock('../utils/supabase/client', () => ({ createClient: vi.fn() }));
vi.mock('../utils/supabase/auth-utils', () => ({ requireAuth: vi.fn() }));
vi.mock('./activityLog.service', () => ({
  logActivity: vi.fn().mockResolvedValue({ success: true }),
  getEntityActivity: vi.fn().mockResolvedValue([]),
}));

const DROPPED = ['category', 'manufacturer_model', 'type', 'insurance_class', 'item_notes', 'item'];
const LEAK = { category: 'Audio', manufacturer_model: 'QSC K12.2', type: 'Speaker', insurance_class: 'Class B', item_notes: 'x', item: { id: 'i' } };

/** A client that records what is written to `assets`, and answers reads from `rows`. */
function recordingClient(rows: Record<string, any>) {
  const writes: { verb: string; payload: any }[] = [];
  const from = (table: string) => {
    let verb = 'select';
    const result = () => ({ data: rows[table] ?? null, error: null });
    const chain: any = {};
    for (const m of ['select', 'insert', 'update', 'delete', 'upsert']) {
      chain[m] = (payload?: any) => {
        if (m !== 'select' && table === 'assets') { verb = m; writes.push({ verb: m, payload }); }
        return chain;
      };
    }
    for (const m of ['eq', 'in', 'neq', 'order', 'limit', 'is', 'not', 'or']) chain[m] = () => chain;
    chain.single = () => Promise.resolve(result());
    chain.maybeSingle = () => Promise.resolve(result());
    chain.then = (res: any, rej: any) => Promise.resolve(result()).then(res, rej);
    void verb;
    return chain;
  };
  return { client: { from, rpc: vi.fn().mockResolvedValue({ data: null, error: null }) }, writes };
}

const namesDropped = (payload: any) => (Array.isArray(payload) ? payload : [payload]).flatMap((p) => DROPPED.filter((k) => p && k in p));

describe('writes to assets name none of the item\'s fields (#529)', () => {
  let rec: ReturnType<typeof recordingClient>;
  const use = (rows: Record<string, any>) => {
    rec = recordingClient(rows);
    (createClient as any).mockReturnValue(rec.client);
    (requireAuth as any).mockResolvedValue({ supabase: rec.client, user: { id: 'u1' } });
  };
  beforeEach(() => vi.clearAllMocks());

  it('createAssets drops them from every row', async () => {
    use({ assets: [{ id: 'a1', organization_id: 'o1', equipment_item_id: 'i1' }], organizations: { name: 'Acme' } });
    await createAssets([{ organization_id: 'o1', equipment_item_id: 'i1', ...LEAK }, { organization_id: 'o1', equipment_item_id: 'i1', ...LEAK }] as any);
    const insert = rec.writes.find((w) => w.verb === 'insert')!;
    expect(namesDropped(insert.payload)).toEqual([]);
    expect(insert.payload[0]).toMatchObject({ organization_id: 'o1', equipment_item_id: 'i1' });
  });

  it('createAsset drops them', async () => {
    use({ assets: { id: 'a1', organization_id: 'o1', equipment_item_id: 'i1' }, organizations: { name: 'Acme' } });
    await createAsset({ organization_id: 'o1', equipment_item_id: 'i1', ...LEAK } as any);
    expect(namesDropped(rec.writes.find((w) => w.verb === 'insert')!.payload)).toEqual([]);
  });

  it('updateAsset drops them, and keeps the record\'s own fields', async () => {
    use({ assets: { id: 'a1', organization_id: 'o1', equipment_item_id: 'i1', description: 'old', status: 'Active', organization: { name: 'Acme' } } });
    await updateAsset('a1', { description: 'new', vendor: 'V', ...LEAK } as any);
    const update = rec.writes.find((w) => w.verb === 'update')!;
    expect(namesDropped(update.payload)).toEqual([]);
    expect(update.payload).toMatchObject({ description: 'new', vendor: 'V' });
  });

  it('duplicateAsset writes none of them, even when the original read back with them', async () => {
    use({ assets: { id: 'a1', organization_id: 'o1', equipment_item_id: 'i1', description: 'notes', ...LEAK, item: { manufacturer_model: 'QSC K12.2', category: 'Audio' } }, organizations: { name: 'Acme' } });
    await duplicateAsset('a1');
    expect(namesDropped(rec.writes.find((w) => w.verb === 'insert')!.payload)).toEqual([]);
  });
});
