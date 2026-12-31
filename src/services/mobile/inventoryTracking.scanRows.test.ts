import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../utils/supabase/client', () => ({ createClient: () => ({ from: vi.fn() }) }))
vi.mock('../../utils/idb/store', () => ({ idbStore: { getPackingList: vi.fn(), putPackingList: vi.fn() } }))
vi.mock('./offlineSync.service', () => ({ offlineSyncService: { queueTrackingUpdate: vi.fn(), processOutbox: vi.fn() } }))

import { idbStore } from '../../utils/idb/store'
import { offlineSyncService } from './offlineSync.service'
import { inventoryTrackingService } from './inventoryTracking.service'

// What one scan writes, offline: the rows put on the phone and the changes queued to send are the same rows, entry for entry. A
// line tap writes one; a tap on a container (or a scan of its own tag) writes the container and every line in it, by design.
const list = () => ({
  gig_id: 'gig-1',
  top_level_kit_ids: ['box'],
  kits: [{
    kit_id: 'box',
    kit: {
      id: 'box', is_container: true,
      assets: [
        { asset_id: 'xlr-20', quantity: 6 },
        { asset_id: 'xlr-10', quantity: 4 },
        { asset_id: 'di', quantity: 1 },
      ],
    },
  }],
  tracking: [],
})

const scan = (over: Record<string, unknown>) => inventoryTrackingService.submitScan({
  gigId: 'gig-1', status: 'Checked Out', organizationId: 'org-1', scannedBy: 'user-1', ...over,
} as any)

const written = () => (vi.mocked(idbStore.putPackingList).mock.calls.at(-1)![1] as any).tracking as any[]
const queued = () => vi.mocked(offlineSyncService.queueTrackingUpdate).mock.calls.map((c) => c[0] as any)

beforeEach(() => {
  vi.clearAllMocks()
  Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
  vi.mocked(idbStore.getPackingList).mockResolvedValue(list() as any)
})

describe('what one scan writes (offline)', () => {
  it('a line tap writes exactly one row on the phone and queues exactly one change', async () => {
    await scan({ kitId: 'box', assetId: 'xlr-20', quantity: 6 })
    expect(written()).toHaveLength(1)
    expect(queued()).toHaveLength(1)
    expect(written()[0]).toMatchObject({ kit_id: 'box', asset_id: 'xlr-20', quantity: 6, status: 'Checked Out' })
  })

  it('a container tap writes the container and every line in it, on the phone and in the queue, entry for entry', async () => {
    await scan({ kitId: 'box', cascade: true })
    const rows = written()
    // The container's own row (no asset) and its three lines.
    expect(rows).toHaveLength(4)
    expect(rows.filter((r) => !r.asset_id)).toHaveLength(1)
    expect(rows.map((r) => r.asset_id).filter(Boolean).sort()).toEqual(['di', 'xlr-10', 'xlr-20'])
    expect(queued()).toHaveLength(4)
  })

  it('the queued changes are the rows written to the phone: same client ids, records, quantities and one time', async () => {
    await scan({ kitId: 'box', cascade: true })
    const key = (r: any) => [r.client_id, r.kit_id, r.asset_id, r.quantity, r.status, r.scanned_at].join('|')
    expect(queued().map(key).sort()).toEqual(written().map(key).sort())
    expect(new Set(written().map((r) => r.scanned_at)).size).toBe(1)
    expect(new Set(written().map((r) => r.client_id)).size).toBe(written().length)
  })

  it('a line tap and a container tap never write rows for lines the person did not touch, except by the container cascade', async () => {
    await scan({ kitId: 'box', assetId: 'di', quantity: 1 })
    expect(written().map((r) => r.asset_id)).toEqual(['di'])
    expect(queued().map((r) => r.asset_id)).toEqual(['di'])
  })

  it('a kit-level scan needs cascade: true; without it nothing is written (an undefined record id can never cascade by accident)', async () => {
    await expect(scan({ kitId: 'box' })).rejects.toThrow(/cascade/)
    expect(idbStore.putPackingList).not.toHaveBeenCalled()
    expect(queued()).toHaveLength(0)
    await expect(scan({ kitId: 'box', assetId: undefined })).rejects.toThrow(/cascade/)
  })
})
