import { beforeEach, describe, expect, it, vi } from 'vitest';

// A stand-in for idb's openDB: which stores each transaction clears, and what is put where.
const cleared: string[][] = [];
const puts: { store: string; value: any }[] = [];
const lists: any[] = [];
const held = new Map<string, any>();

vi.mock('idb', () => ({
  openDB: vi.fn(async (_n: string, _v: number, opts: any) => {
    opts.upgrade({ createObjectStore: () => ({ createIndex: vi.fn() }) }, 6, 7, { objectStoreNames: [] });
    return {
      getAll: vi.fn(async (store: string) => (store === 'packing_lists' ? lists : store === 'held_scans' ? [...held.values()] : [])),
      put: vi.fn(async (store: string, value: any) => { puts.push({ store, value }); if (store === 'held_scans') held.set(value.key, value); }),
      delete: vi.fn(async (store: string, key: string) => { if (store === 'held_scans') held.delete(key); }),
      transaction: (stores: string[]) => {
        cleared.push([...stores]);
        return {
          objectStore: (s: string) => ({
            clear: vi.fn(async () => {}),
            put: vi.fn(async (value: any) => { puts.push({ store: s, value }); if (s === 'held_scans') held.set(value.key, value); }),
          }),
          done: Promise.resolve(),
        };
      },
    };
  }),
}));

import { idbStore, heldKey } from './store';

const row = (client_id: string | null) => ({ gig_id: 'g1', kit_id: 'k1', asset_id: null, status: 'Checked Out', scanned_at: '2026-12-02T10:00:00Z', client_id });

// A scan the phone made that never reached the outbox (an orphan) is real data. Clearing the cached data (sign-out, another
// account signing in) must not lose it (#623).
describe('scans held as not synced survive clearing the cached data', () => {
  beforeEach(() => { cleared.length = 0; puts.length = 0; lists.length = 0; held.clear(); });

  it('parks orphan rows before the cached packing lists are cleared, and never clears the park', async () => {
    lists.push({ gig_id: 'g1', unsent: [{ reason: 'orphan', row: row('c1') }, { reason: 'failed', row: row('c2'), outbox_id: 4 }] });
    await idbStore.clearCaches();
    expect([...held.values()].map((h) => h.row.client_id)).toEqual(['c1']);
    expect(cleared.at(-1)).toContain('packing_lists');
    expect(cleared.at(-1)).not.toContain('held_scans');
    expect(cleared.at(-1)).not.toContain('outbox');
  });

  it('keeps a row with no client id too, once', async () => {
    lists.push({ gig_id: 'g1', unsent: [{ reason: 'orphan', row: row(null) }] });
    await idbStore.clearCaches();
    await idbStore.clearCaches();
    expect(held.size).toBe(1);
    expect(heldKey(row(null))).toContain('g1');
  });

  it('gives the parked rows back for a gig, and lets them go', async () => {
    lists.push({ gig_id: 'g1', unsent: [{ reason: 'orphan', row: row('c1') }] });
    await idbStore.clearCaches();
    expect((await idbStore.getHeldScans('g1')).map((u: any) => u.row.client_id)).toEqual(['c1']);
    expect(await idbStore.getHeldScans('other-gig')).toEqual([]);
    await idbStore.removeHeldScans([row('c1')]);
    expect(await idbStore.getHeldScans('g1')).toEqual([]);
  });

  it('Discard and Retry also let go of a scan parked before keys read the time as an instant', async () => {
    const r = row(null)
    const legacyKey = `${r.gig_id}|${r.kit_id}|${r.asset_id ?? ''}|${r.status}|${r.scanned_at}`
    held.set(legacyKey, { key: legacyKey, gig_id: 'g1', reason: 'orphan', row: r })
    await idbStore.removeHeldScans([r])
    expect(held.size).toBe(0)
  })
});
