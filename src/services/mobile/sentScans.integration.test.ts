import { beforeEach, describe, expect, it, vi } from 'vitest'

// The real scan, send and read code end to end, with only the phone's storage (in memory) and the server's insert faked: every
// path that writes tracking rows and then reads the phone's copy must show them as done and hold nothing (#623).
const store = vi.hoisted(() => {
  const state = { list: null as any, outbox: [] as any[], nextId: 1 }
  return {
    state,
    idb: {
      getPackingList: vi.fn(async () => state.list),
      putPackingList: vi.fn(async (_id: string, data: any) => { state.list = { ...data }; }),
      getOutbox: vi.fn(async () => state.outbox.map((i) => ({ ...i }))),
      addToOutbox: vi.fn(async (item: any) => { const id = state.nextId++; state.outbox.push({ ...item, id }); return id; }),
      removeFromOutbox: vi.fn(async (id: number) => { state.outbox = state.outbox.filter((i) => i.id !== id); }),
      updateOutboxItem: vi.fn(async (item: any) => { state.outbox = state.outbox.map((i) => (i.id === item.id ? item : i)); }),
      getHeldScans: vi.fn(async () => []),
    },
  }
})
vi.mock('../../utils/idb/store', () => ({ idbStore: store.idb, heldKey: (r: any) => `${r.gig_id}|${r.client_id}` }))

const server = vi.hoisted(() => ({ inserted: [] as any[] }))
vi.mock('../../utils/supabase/client', () => ({
  createClient: () => ({
    auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: 'user-1' } } } }) },
    from: () => ({ insert: (row: any) => { server.inserted.push(row); return Promise.resolve({ error: null }) } }),
  }),
}))

import { inventoryTrackingService } from './inventoryTracking.service'
import { readPackingListOnDevice } from './inventoryData.service'

const LINES = [['xlr20', 11, 2], ['xlr10', 4, 1], ['snake', 14, 2]] as const
const records: Record<string, any[]> = {}
let n = 0
for (const [item, qty, lots] of LINES) records[`item-${item}`] = Array.from({ length: lots }, (_, i) => ({ id: `lot-${++n}`, quantity: Math.ceil(qty / lots), at_home: Math.ceil(qty / lots), at_gig: 0, created_at: `2026-01-0${i + 1}T00:00:00Z` }))
const freshList = () => ({
  gig_id: 'gig-1', top_level_kit_ids: ['box'], hierarchy_edges: [],
  kits: [{ kit_id: 'box', kit: { id: 'box', name: 'Cable Box', is_container: true, assets: [], any_lines: LINES.map(([item, quantity]) => ({ item_id: `item-${item}`, item_name: item, quantity })) } }],
  item_records: records, tracking: [],
})
const scan = (over: Record<string, unknown>) => inventoryTrackingService.submitScan({
  gigId: 'gig-1', status: 'Checked Out', organizationId: 'org-1', scannedBy: 'user-1', ...over,
} as any)

beforeEach(() => {
  vi.clearAllMocks()
  store.state.list = freshList(); store.state.outbox = []; store.state.nextId = 1; server.inserted.length = 0
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
})

describe('online: after the send succeeds the screen shows the rows as done and holds nothing', () => {
  it('a whole-box check (the box row and a row per lot)', async () => {
    await scan({ kitId: 'box', cascade: true })
    expect(server.inserted.length).toBeGreaterThan(1)
    expect(store.state.outbox).toHaveLength(0)
    const list = await readPackingListOnDevice('gig-1')
    expect(list.unsent).toEqual([])
    expect(list.tracking).toHaveLength(server.inserted.length)
    expect(list.tracking.every((r: any) => !r.pending)).toBe(true)
  })

  it('a line (an "any" line filled from two lots)', async () => {
    await scan({ kitId: 'box', assetId: 'lot-1', quantity: 6 })
    await scan({ kitId: 'box', assetId: 'lot-2', quantity: 5 })
    const list = await readPackingListOnDevice('gig-1')
    expect(list.unsent).toEqual([])
    expect(list.tracking).toHaveLength(2)
  })

  it('Unload: the return rows of a whole box that was checked out, and a partial return of a lot', async () => {
    await scan({ kitId: 'box', cascade: true })
    await scan({ kitId: 'box', cascade: true, status: 'In Warehouse' })
    await scan({ kitId: 'box', assetId: 'lot-1', quantity: 2, status: 'Not Returned' })
    const list = await readPackingListOnDevice('gig-1')
    expect(list.unsent).toEqual([])
    expect(list.tracking.every((r: any) => !r.pending)).toBe(true)
  })

  it('offline, the same rows are waiting (cloud), not held, and when sent they are done', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    await scan({ kitId: 'box', cascade: true })
    let list = await readPackingListOnDevice('gig-1')
    expect(list.unsent).toEqual([])
    expect(list.tracking.every((r: any) => r.pending)).toBe(true)
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    const { offlineSyncService } = await import('./offlineSync.service')
    await offlineSyncService.processOutbox()
    list = await readPackingListOnDevice('gig-1')
    expect(list.unsent).toEqual([])
    expect(list.tracking.every((r: any) => !r.pending)).toBe(true)
  })
})
