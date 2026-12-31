import { beforeEach, describe, expect, it, vi } from 'vitest'

const idb = vi.hoisted(() => ({
  getPackingList: vi.fn(),
  putPackingList: vi.fn(),
  removeFromOutbox: vi.fn(),
  updateOutboxItem: vi.fn(),
  removeHeldScans: vi.fn(),
}))
vi.mock('../../utils/idb/store', () => ({ idbStore: idb }))
const sync = vi.hoisted(() => ({ processOutbox: vi.fn(), queueTrackingUpdate: vi.fn() }))
vi.mock('./offlineSync.service', () => ({ offlineSyncService: sync }))

import { canAct, discardChange, discardUnsent, retryChange, retryUnsent } from './pendingActions.service'

const row = (over: Record<string, unknown> = {}) => ({
  organization_id: 'org-1', gig_id: 'g1', kit_id: 'k1', asset_id: 'a1', status: 'Checked Out', scanned_at: '2026-12-02T10:00:00Z',
  scanned_by: 'u1', quantity: 2, notes: null, location: 'Stage', client_id: 'c1', ...over,
})
const item = (over: Record<string, unknown> = {}) => ({
  id: 7, type: 'INVENTORY_SCAN', timestamp: 1, attempts: 5, failed: true, last_error: '23514: x', transport_failures: 3, next_attempt_at: 99, actor_id: 'u1',
  payload: row(), ...over,
}) as any

beforeEach(() => { vi.clearAllMocks() })

describe('canAct: who may retry or discard a stuck scan', () => {
  const ctx = (role: any, me = 'u1', inactive = false) => ({ role, me, inactive })
  it('an Admin may discard any change, and retry their own', () => {
    expect(canAct({ actor_id: 'u1' }, ctx('Admin'))).toEqual({ retry: true, discard: true })
    expect(canAct({ actor_id: 'u2' }, ctx('Admin'))).toEqual({ retry: false, discard: true })
  })
  it('the person who scanned may retry or discard their own, not anyone else\'s', () => {
    for (const role of ['Staff', 'Manager']) {
      expect(canAct({ actor_id: 'u1' }, ctx(role))).toEqual({ retry: true, discard: true })
      expect(canAct({ actor_id: 'u2' }, ctx(role))).toEqual({ retry: false, discard: false })
    }
  })
  it('a Viewer, nobody signed in, or an Inactive organization gets nothing', () => {
    expect(canAct({ actor_id: 'u1' }, ctx('Viewer'))).toEqual({ retry: false, discard: false })
    expect(canAct({ actor_id: 'u1' }, { role: 'Admin', me: null, inactive: false })).toEqual({ retry: false, discard: false })
    expect(canAct({ actor_id: 'u1' }, ctx('Admin', 'u1', true))).toEqual({ retry: false, discard: false })
    expect(canAct({ actor_id: 'u1' }, ctx(undefined))).toEqual({ retry: false, discard: false })
  })
})

describe('retryChange', () => {
  it('gives a failed change its tries back and sends it now', async () => {
    await retryChange(item())
    expect(idb.updateOutboxItem).toHaveBeenCalledWith(expect.objectContaining({ id: 7, attempts: 0, failed: false, transport_failures: 0, next_attempt_at: undefined }))
    expect(sync.processOutbox).toHaveBeenCalledWith({ force: true })
    expect(idb.removeFromOutbox).not.toHaveBeenCalled()
  })
})

describe('discardChange', () => {
  it('removes the change and its scan from the phone\'s copy of the gig, and nothing else', async () => {
    idb.getPackingList.mockResolvedValue({ gig_id: 'g1', tracking: [{ id: 's1', client_id: 'x' }, row()], unsent: [] })
    await discardChange(item())
    expect(idb.removeFromOutbox).toHaveBeenCalledWith(7)
    const saved = idb.putPackingList.mock.calls[0][1]
    expect(saved.tracking.map((t: any) => t.id ?? t.client_id)).toEqual(['s1'])
    expect(sync.processOutbox).not.toHaveBeenCalled()
  })

  it('a change that is not a scan is just removed', async () => {
    await discardChange(item({ type: 'MAINTENANCE_SEND', payload: { asset_id: 'a1' } }))
    expect(idb.removeFromOutbox).toHaveBeenCalledWith(7)
    expect(idb.putPackingList).not.toHaveBeenCalled()
  })
})

describe('retryUnsent: a held scan with no change waiting', () => {
  it('queues it again under the same client id and puts it back as waiting, so the server can drop a duplicate', async () => {
    idb.getPackingList.mockResolvedValue({ gig_id: 'g1', tracking: [], unsent: [{ reason: 'orphan', row: row() }, { reason: 'orphan', row: row({ client_id: 'c2' }) }] })
    await retryUnsent('g1', { reason: 'orphan', row: row() })
    expect(sync.queueTrackingUpdate).toHaveBeenCalledWith(expect.objectContaining({ client_id: 'c1', gig_id: 'g1', kit_id: 'k1', asset_id: 'a1', status: 'Checked Out', scanned_at: '2026-12-02T10:00:00Z', quantity: 2 }), 'INVENTORY_SCAN')
    const saved = idb.putPackingList.mock.calls[0][1]
    expect(saved.unsent.map((u: any) => u.row.client_id)).toEqual(['c2'])
    expect(saved.tracking).toEqual([expect.objectContaining({ client_id: 'c1', pending: true })])
    expect(sync.processOutbox).toHaveBeenCalledWith({ force: true })
  })

  it('a scan whose change gave up is retried through that change, not queued twice', async () => {
    idb.getPackingList.mockResolvedValue({ gig_id: 'g1', tracking: [], unsent: [{ reason: 'failed', row: row(), outbox_id: 7 }] })
    await retryUnsent('g1', { reason: 'failed', row: row(), outbox_id: 7 }, item())
    expect(sync.queueTrackingUpdate).not.toHaveBeenCalled()
    expect(idb.updateOutboxItem).toHaveBeenCalledWith(expect.objectContaining({ id: 7, failed: false, attempts: 0 }))
  })

  it('leaves the held scan where it is if it cannot be queued', async () => {
    idb.getPackingList.mockResolvedValue({ gig_id: 'g1', tracking: [], unsent: [{ reason: 'orphan', row: row() }] })
    sync.queueTrackingUpdate.mockRejectedValueOnce(new Error('Sign in again to save this change'))
    await expect(retryUnsent('g1', { reason: 'orphan', row: row() })).rejects.toThrow('Sign in again')
    expect(idb.putPackingList).not.toHaveBeenCalled()
  })
})

describe('discardUnsent', () => {
  it('removes a held scan, and its change if it has one', async () => {
    idb.getPackingList.mockResolvedValue({ gig_id: 'g1', tracking: [], unsent: [{ reason: 'failed', row: row(), outbox_id: 7 }, { reason: 'orphan', row: row({ client_id: 'c2' }) }] })
    await discardUnsent('g1', { reason: 'failed', row: row(), outbox_id: 7 })
    expect(idb.removeFromOutbox).toHaveBeenCalledWith(7)
    expect(idb.putPackingList.mock.calls[0][1].unsent.map((u: any) => u.row.client_id)).toEqual(['c2'])
  })
})

describe('scans parked at sign-out are dealt with like any held scan (#623)', () => {
  it('Discard lets a parked scan go, even when its gig has no saved list', async () => {
    idb.getPackingList.mockResolvedValue(undefined)
    await discardUnsent('g1', { reason: 'orphan', row: row() } as any)
    expect(idb.removeHeldScans).toHaveBeenCalledWith([expect.objectContaining({ client_id: 'c1' })])
  })
  it('Retry queues a parked scan again and unparks it, even when its gig has no saved list', async () => {
    idb.getPackingList.mockResolvedValue(undefined)
    sync.queueTrackingUpdate.mockResolvedValue(undefined)
    await retryUnsent('g1', { reason: 'orphan', row: row() } as any)
    expect(sync.queueTrackingUpdate).toHaveBeenCalledWith(expect.objectContaining({ client_id: 'c1' }), 'INVENTORY_SCAN')
    expect(idb.removeHeldScans).toHaveBeenCalledWith([expect.objectContaining({ client_id: 'c1' })])
  })
  it('a Retry that cannot queue leaves the parked scan where it is', async () => {
    idb.getPackingList.mockResolvedValue(undefined)
    sync.queueTrackingUpdate.mockRejectedValue(new Error('storage full'))
    await expect(retryUnsent('g1', { reason: 'orphan', row: row() } as any)).rejects.toThrow()
    expect(idb.removeHeldScans).not.toHaveBeenCalled()
  })
})

// Retry and Discard act on ONE held scan. Scans held from an older build have no client id, so they are told apart by what they
// are (gig, kit, record, status, time), never by an undefined id that every one of them shares.
describe('Retry and Discard act on one held scan only', () => {
  const noId = (over: Record<string, unknown> = {}) => ({ ...row(over), client_id: undefined })
  const held = (r: any, extra: Record<string, unknown> = {}) => ({ reason: 'orphan', row: r, ...extra }) as any
  const others = () => [
    held(noId({ kit_id: 'k2' })),
    held(noId({ asset_id: 'a2' })),
    held(noId({ scanned_at: '2026-12-02T10:00:01Z' })),   // differs only by scanned_at
    held(row({ client_id: 'with-id' })),
  ]
  const savedUnsent = () => (idb.putPackingList.mock.calls.at(-1)![1] as any).unsent as any[]

  it('Discard of one id-less held scan leaves every other held scan, with or without an id', async () => {
    const target = held(noId())
    idb.getPackingList.mockResolvedValue({ gig_id: 'g1', tracking: [], unsent: [target, ...others()] })
    await discardUnsent('g1', target)
    expect(savedUnsent()).toHaveLength(4)
    expect(savedUnsent().map((u) => u.row.kit_id + u.row.asset_id + u.row.scanned_at + (u.row.client_id ?? '')).sort())
      .toEqual(others().map((u) => u.row.kit_id + u.row.asset_id + u.row.scanned_at + (u.row.client_id ?? '')).sort())
  })

  it('Discard of the scan that differs only by its time leaves the others', async () => {
    const target = held(noId({ scanned_at: '2026-12-02T10:00:01Z' }))
    idb.getPackingList.mockResolvedValue({ gig_id: 'g1', tracking: [], unsent: [held(noId()), target, held(noId({ kit_id: 'k2' }))] })
    await discardUnsent('g1', target)
    expect(savedUnsent()).toHaveLength(2)
    expect(savedUnsent().some((u) => u.row.scanned_at === '2026-12-02T10:00:01Z')).toBe(false)
  })

  it('Retry of one id-less held scan queues that one and leaves every other held scan', async () => {
    const target = held(noId())
    idb.getPackingList.mockResolvedValue({ gig_id: 'g1', tracking: [], unsent: [target, ...others()] })
    sync.queueTrackingUpdate.mockResolvedValue(undefined)
    await retryUnsent('g1', target)
    expect(sync.queueTrackingUpdate).toHaveBeenCalledTimes(1)
    expect(savedUnsent()).toHaveLength(4)
  })

  it('Discard of a scan with an id leaves id-less ones, and the reverse', async () => {
    const withId = held(row({ client_id: 'only' }))
    const idless = [held(noId()), held(noId({ kit_id: 'k2' }))]
    idb.getPackingList.mockResolvedValue({ gig_id: 'g1', tracking: [], unsent: [withId, ...idless] })
    await discardUnsent('g1', withId)
    expect(savedUnsent()).toHaveLength(2)
  })
})

// A retried scan with no client id gets one, and the local copy carries it, so the server's row (with that id) is matched to it.
describe('Retry gives an id-less held scan one id, on the queued change and on the local copy', () => {
  it('queues the scan with a client id and puts the same id on the waiting local row', async () => {
    const target = { reason: 'orphan', row: { ...row(), client_id: undefined } } as any
    idb.getPackingList.mockResolvedValue({ gig_id: 'g1', tracking: [], unsent: [target] })
    sync.queueTrackingUpdate.mockResolvedValue(undefined)
    await retryUnsent('g1', target)
    const queued = sync.queueTrackingUpdate.mock.calls[0][0]
    expect(queued.client_id).toEqual(expect.any(String))
    const saved = (idb.putPackingList.mock.calls.at(-1)![1] as any).tracking[0]
    expect(saved.client_id).toBe(queued.client_id)
    expect(saved.pending).toBe(true)
  })
})
