import { describe, expect, it } from 'vitest'
import { buildDiagnostic } from './outboxDiagnostic'
import type { ChangeView } from './offlineSync.service'

const NOW = Date.parse('2026-12-31T12:00:00Z')
const change = (o: Record<string, unknown>, state: ChangeView['state'] = 'waiting'): ChangeView => ({
  state,
  item: {
    id: 1, type: 'INVENTORY_SCAN', timestamp: NOW - 3 * 3600_000, attempts: 0, actor_id: '11111111-aaaa-bbbb-cccc-222222222222',
    payload: {
      organization_id: '33333333-aaaa-bbbb-cccc-444444444444', gig_id: '55555555-aaaa-bbbb-cccc-666666666666', kit_id: '77777777-aaaa-bbbb-cccc-888888888888',
      asset_id: '99999999-aaaa-bbbb-cccc-000000000000', status: 'Checked Out', scanned_at: 'x', quantity: 3, notes: 'Amp for the Spring Gala', gig_title: 'Spring Gala',
    },
    ...o,
  } as any,
})

describe('buildDiagnostic: text to copy, with no names', () => {
  const text = buildDiagnostic([
    change({ id: 1 }),
    change({ id: 2, attempts: 5, failed: true, last_error: '23514: check violation for Amp Model A' }, 'failed'),
    change({ id: 3, actor_id: '99999999-0000-0000-0000-000000000001' }, 'other-account'),
    change({ id: 4, type: 'MAINTENANCE_SEND', payload: { asset_id: 'a1' } }),
  ], { now: NOW, online: true, signedIn: true })

  it('counts changes by state and by kind', () => {
    expect(text).toContain('waiting: 2')
    expect(text).toContain('failed: 1')
    expect(text).toContain('other account: 1')
    expect(text).toContain('INVENTORY_SCAN: 3')
    expect(text).toContain('MAINTENANCE_SEND: 1')
  })

  it('says how old the oldest is, the attempts and the error codes, and the connection and sign-in state', () => {
    expect(text).toMatch(/oldest: 3 h/)
    expect(text).toContain('attempts 5')
    expect(text).toContain('23514')
    expect(text).toContain('online: yes')
    expect(text).toContain('signed in: yes')
  })

  it('has no names, notes, error text beyond the code, or full ids', () => {
    for (const secret of ['Spring Gala', 'Amp for', 'Amp Model A', 'check violation', '11111111-aaaa-bbbb-cccc-222222222222', '55555555-aaaa-bbbb-cccc-666666666666', '99999999-aaaa']) {
      expect(text).not.toContain(secret)
    }
    // A gig is told apart by the first characters of its id.
    expect(text).toContain('55555555')
  })
})
