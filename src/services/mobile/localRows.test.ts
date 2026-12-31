import { describe, expect, it } from 'vitest'
import { reconcileLocalRows } from './localRows'

const server = (id: string, over: Record<string, unknown> = {}) => ({ id, gig_id: 'g1', kit_id: 'k1', asset_id: null, status: 'Checked Out', scanned_at: '2026-12-01T10:00:00Z', scanned_by: 'u1', ...over })
const local = (client_id: string, over: Record<string, unknown> = {}) => ({ gig_id: 'g1', kit_id: 'k1', asset_id: 'a1', status: 'Checked Out', scanned_at: '2026-12-02T10:00:00Z', scanned_by: 'u1', client_id, ...over })
const entry = (id: number, client_id: string | undefined, over: Record<string, unknown> = {}) => ({
  id, type: 'INVENTORY_SCAN', timestamp: 1, attempts: 0, actor_id: 'u1',
  payload: { gig_id: 'g1', kit_id: 'k1', asset_id: 'a1', status: 'Checked Out', scanned_at: '2026-12-02T10:00:00Z', client_id }, ...over,
}) as any

describe('reconcileLocalRows: which rows without a server id are real, waiting scans', () => {
  it('keeps server rows as they are', () => {
    const rows = [server('s1')]
    expect(reconcileLocalRows(rows as any, [])).toEqual({ tracking: rows, unsent: [] })
  })

  it('a local row whose change is waiting stays, marked pending', () => {
    const r = reconcileLocalRows([local('c1'), server('s1')] as any, [entry(1, 'c1')])
    expect(r.tracking.map((t: any) => [t.id ?? 'local', !!t.pending])).toEqual([['local', true], ['s1', false]])
    expect(r.unsent).toEqual([])
  })

  it('a local row whose change failed leaves the status and is held as not synced', () => {
    const r = reconcileLocalRows([local('c1')] as any, [entry(1, 'c1', { failed: true, attempts: 5, last_error: '23514: x' })])
    expect(r.tracking).toEqual([])
    expect(r.unsent).toEqual([expect.objectContaining({ reason: 'failed', outbox_id: 1, row: expect.objectContaining({ client_id: 'c1' }) })])
  })

  it('a local row with no change at all (an orphan) is held, never deleted, and never the status', () => {
    const r = reconcileLocalRows([local('c9'), server('s1')] as any, [entry(2, 'other')])
    expect(r.tracking.map((t: any) => t.id)).toEqual(['s1'])
    expect(r.unsent).toEqual([expect.objectContaining({ reason: 'orphan', row: expect.objectContaining({ client_id: 'c9' }) })])
    expect(r.unsent[0].outbox_id).toBeUndefined()
  })

  it('a row whose change belongs to another account is held, not the status', () => {
    const r = reconcileLocalRows([local('c1')] as any, [entry(1, 'c1', { actor_id: 'u2' })], 'u1')
    expect(r.tracking).toEqual([])
    expect(r.unsent[0]).toMatchObject({ reason: 'other-account', outbox_id: 1 })
  })

  it('a row cached before scans carried an id is matched to its change by gig, kit, record, time and status', () => {
    const old = { gig_id: 'g1', kit_id: 'k1', asset_id: 'a1', status: 'Checked Out', scanned_at: '2026-12-02T10:00:00Z', scanned_by: 'u1' }
    const r = reconcileLocalRows([old] as any, [entry(1, undefined)])
    expect(r.tracking).toHaveLength(1)
    expect((r.tracking[0] as any).pending).toBe(true)
    expect(reconcileLocalRows([old] as any, []).unsent).toHaveLength(1)
  })

  it('a local row already on the server (same client id) is dropped as a duplicate', () => {
    const r = reconcileLocalRows([local('c1'), server('s2', { client_id: 'c1', asset_id: 'a1' })] as any, [])
    expect(r.tracking.map((t: any) => t.id)).toEqual(['s2'])
    expect(r.unsent).toEqual([])
  })

  it('a change for another gig does not claim the row', () => {
    const r = reconcileLocalRows([local('c1')] as any, [entry(1, 'c1', { payload: { gig_id: 'g2', client_id: 'c1' } })])
    expect(r.unsent).toHaveLength(1)
  })
})

describe('held rows without a client id are told apart by what they are (one scan each)', () => {
  const mk = (over: Record<string, unknown>) => ({ gig_id: 'g1', kit_id: 'k1', asset_id: null, status: 'Checked Out', scanned_at: '2026-12-02T10:00:00Z', ...over }) as any
  it('keeps each, and does not list the same one twice', () => {
    const a = mk({}), b = mk({ kit_id: 'k2' })
    const { unsent } = reconcileLocalRows([], [], 'u1', [{ reason: 'orphan', row: a }, { reason: 'orphan', row: b }, { reason: 'orphan', row: { ...a } }])
    expect(unsent).toHaveLength(2)
  })
})

describe('the same instant written two ways is the same scan', () => {
  const idless = { gig_id: 'g1', kit_id: 'k1', asset_id: 'a1', status: 'Checked Out', scanned_at: '2026-12-02T10:00:00Z' } as any
  it('an id-less local row is the server row when the server writes the time as +00:00', () => {
    const serverRow = { ...idless, id: 's1', scanned_at: '2026-12-02T10:00:00+00:00' }
    const { tracking, unsent } = reconcileLocalRows([serverRow, idless], [], 'u1')
    expect(tracking.map((t: any) => t.id)).toEqual(['s1'])
    expect(unsent).toEqual([])
  })

  it('a retried scan (now with its id) is matched to the server row by id and is not listed again', () => {
    const retried = { ...idless, client_id: 'new-id' }
    const serverRow = { ...idless, id: 's1', scanned_at: '2026-12-02T10:00:00+00:00', client_id: 'new-id' }
    const { unsent } = reconcileLocalRows([serverRow, retried], [], 'u1', [{ reason: 'orphan', row: idless }])
    expect(unsent).toEqual([])
  })

  it('a held id-less row is dropped once the server has it, whichever way the time is written', () => {
    const serverRow = { ...idless, id: 's1', scanned_at: '2026-12-02T10:00:00.000+00:00' }
    const { unsent } = reconcileLocalRows([serverRow], [], 'u1', [{ reason: 'orphan', row: idless }])
    expect(unsent).toEqual([])
  })
})


describe('a row whose scan was sent is the status, shown as done, until the server row replaces it', () => {
  it('keeps a synced row with no change waiting: not pending, not held', () => {
    const row = { gig_id: 'g1', kit_id: 'k1', asset_id: 'a1', status: 'Checked Out', scanned_at: '2026-12-02T10:00:00Z', client_id: 'c1', synced: true } as any
    const { tracking, unsent } = reconcileLocalRows([row], [], 'u1')
    expect(unsent).toEqual([])
    expect(tracking).toEqual([expect.objectContaining({ client_id: 'c1' })])
    expect(tracking[0].pending).toBeUndefined()
  })

  it('still holds a row that never went (no change, not synced)', () => {
    const row = { gig_id: 'g1', kit_id: 'k1', asset_id: 'a1', status: 'Checked Out', scanned_at: '2026-12-02T10:00:00Z', client_id: 'c1' } as any
    expect(reconcileLocalRows([row], [], 'u1').unsent).toEqual([expect.objectContaining({ reason: 'orphan' })])
  })
})
