import { describe, expect, it } from 'vitest'
import { heldKey } from './heldKey'

const row = (scanned_at: string, over: Record<string, unknown> = {}) => ({ gig_id: 'g1', kit_id: 'k1', asset_id: 'a1', status: 'Checked Out', scanned_at, ...over })

describe('heldKey: one key per scan', () => {
  it('reads the time as an instant: Z, +00:00 and milliseconds are the same scan', () => {
    expect(heldKey(row('2026-12-02T10:00:00Z'))).toBe(heldKey(row('2026-12-02T10:00:00+00:00')))
    expect(heldKey(row('2026-12-02T10:00:00Z'))).toBe(heldKey(row('2026-12-02T10:00:00.000+00:00')))
    expect(heldKey(row('2026-12-02T10:00:00Z'))).toBe(heldKey(row('2026-12-02T03:00:00-07:00')))
  })
  it('tells scans that differ by an instant, record or status apart', () => {
    expect(heldKey(row('2026-12-02T10:00:00Z'))).not.toBe(heldKey(row('2026-12-02T10:00:01Z')))
    expect(heldKey(row('2026-12-02T10:00:00Z'))).not.toBe(heldKey(row('2026-12-02T10:00:00Z', { asset_id: 'a2' })))
  })
  it('is the client id when there is one', () => {
    expect(heldKey(row('2026-12-02T10:00:00Z', { client_id: 'c1' }))).toBe('g1|c1')
  })
})
