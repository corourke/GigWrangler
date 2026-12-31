import { beforeEach, describe, expect, it, vi } from 'vitest'

const idb = vi.hoisted(() => ({ getPackingList: vi.fn(), getOutbox: vi.fn(), getHeldScans: vi.fn() }))
vi.mock('../../utils/idb/store', () => ({ idbStore: idb }))
const me = vi.hoisted(() => ({ currentUserId: vi.fn() }))
vi.mock('./offlineSync.service', () => ({ currentUserId: me.currentUserId }))
vi.mock('./packingList.service', () => ({ packingListService: { fetchGigPackingList: vi.fn() } }))
vi.mock('./orgIndex.service', () => ({ orgIndexService: {} }))
vi.mock('../organization.service', () => ({ getOrganizationMembers: vi.fn() }))

import { loadGigPackingList, readPackingListOnDevice } from './inventoryData.service'

const scan = (client_id: string, over: Record<string, unknown> = {}) => ({
  gig_id: 'g1', kit_id: 'k1', asset_id: null, status: 'Checked Out', scanned_at: '2026-12-02T10:00:00Z', scanned_by: 'u1', client_id, ...over,
})
const entry = (id: number, client_id: string, over: Record<string, unknown> = {}) => ({
  id, type: 'INVENTORY_SCAN', payload: { gig_id: 'g1', kit_id: 'k1', client_id }, timestamp: 1, attempts: 0, actor_id: 'u1', ...over,
})

beforeEach(() => {
  vi.clearAllMocks()
  me.currentUserId.mockResolvedValue('u1')
  idb.getOutbox.mockResolvedValue([])
  idb.getHeldScans.mockResolvedValue([])
})

// The waiting mark comes from the outbox on every read of the device copy, not only after a server fetch: offline, and right
// after a scan, the screen reads the device copy (#623).
describe('the device copy shows what is waiting to send', () => {
  it('right after a scan, a row whose change is waiting is marked pending', async () => {
    idb.getPackingList.mockResolvedValue({ gig_id: 'g1', tracking: [scan('c1'), { ...scan('s1', { kit_id: 'k2' }), id: 'srv' }] })
    idb.getOutbox.mockResolvedValue([entry(1, 'c1')])
    const list = await readPackingListOnDevice('g1')
    expect(list.tracking.find((t: any) => t.client_id === 'c1')).toEqual(expect.objectContaining({ pending: true }))
    expect(list.tracking.find((t: any) => t.id === 'srv').pending).toBeUndefined()
    expect(list.unsent).toEqual([])
  })

  it('offline, both the device copy shown first and the list returned carry the mark', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    idb.getPackingList.mockResolvedValue({ gig_id: 'g1', tracking: [scan('c1')] })
    idb.getOutbox.mockResolvedValue([entry(1, 'c1')])
    const onCached = vi.fn()
    const returned = await loadGigPackingList('g1', onCached)
    expect(onCached.mock.calls[0][0].tracking[0].pending).toBe(true)
    expect(returned.tracking[0].pending).toBe(true)
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
  })

  it('a row whose change gave up is not pending: it is held as not synced', async () => {
    idb.getPackingList.mockResolvedValue({ gig_id: 'g1', tracking: [scan('c1')] })
    idb.getOutbox.mockResolvedValue([entry(1, 'c1', { failed: true, attempts: 5 })])
    const list = await readPackingListOnDevice('g1')
    expect(list.tracking).toEqual([])
    expect(list.unsent).toEqual([expect.objectContaining({ reason: 'failed', outbox_id: 1 })])
  })

  it('another account\'s waiting scan is not this person\'s status', async () => {
    me.currentUserId.mockResolvedValue('u2')
    idb.getPackingList.mockResolvedValue({ gig_id: 'g1', tracking: [scan('c1')] })
    idb.getOutbox.mockResolvedValue([entry(1, 'c1')])
    const list = await readPackingListOnDevice('g1')
    expect(list.unsent).toEqual([expect.objectContaining({ reason: 'other-account' })])
  })

  it('right after an online scan was sent (no change waiting, row marked sent) the line shows as done and nothing is held', async () => {
    idb.getPackingList.mockResolvedValue({ gig_id: 'g1', tracking: [{ ...scan('c1'), synced: true }, { ...scan('c2', { asset_id: 'a2' }), synced: true }] })
    idb.getOutbox.mockResolvedValue([])
    const list = await readPackingListOnDevice('g1')
    expect(list.tracking).toHaveLength(2)
    expect(list.tracking.some((t: any) => t.pending)).toBe(false)
    expect(list.unsent).toEqual([])
  })

  it('nothing on the device gives nothing back', async () => {
    idb.getPackingList.mockResolvedValue(undefined)
    expect(await readPackingListOnDevice('g1')).toBeUndefined()
  })
})
