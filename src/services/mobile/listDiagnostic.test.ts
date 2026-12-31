import { describe, expect, it } from 'vitest'
import { describeGigLists, addUpNote } from './listDiagnostic'
import { buildDiagnostic } from './outboxDiagnostic'

const GIG = 'aaaaaaaa-1111-4222-8333-444444444444'
const GROUP = 'bbbbbbbb-1111-4222-8333-444444444444'
const CASE = 'cccccccc-1111-4222-8333-444444444444'
const ITEMS = 'dddddddd-1111-4222-8333-444444444444'
const ASSET = 'eeeeeeee-1111-4222-8333-444444444444'

// A small stand-in for a gig: a group holding one container (2 lines + an "any" line of 3), and a plain items kit.
const list = (over: Record<string, unknown> = {}) => ({
  gig_id: GIG, gig_title: 'Secret Venue Gala', last_synced: Date.now() - 5 * 60_000,
  top_level_kit_ids: [GROUP, ITEMS],
  hierarchy_edges: [{ parent_kit_id: GROUP, child_kit_id: CASE, quantity: 1 }],
  kits: [
    { kit_id: GROUP, kit: { id: GROUP, name: 'Drum Group', is_container: false, direct_assets: [{ asset_id: ASSET, quantity: 1, unit: true }], assets: [], any_lines: [] } },
    { kit_id: CASE, kit: { id: CASE, name: 'Snare Case', is_container: true, assets: [{ asset_id: ASSET, quantity: 6 }, { asset_id: 'x2', quantity: 1 }], any_lines: [{ item_id: 'i1', item_name: 'Gaffer Tape Brand', quantity: 3 }] } },
    { kit_id: ITEMS, kit: { id: ITEMS, name: 'Cable Bin', is_container: false, direct_assets: [{ asset_id: 'x3', quantity: 4, unit: false }], assets: [], any_lines: [] } },
  ],
  item_records: { i1: [{ id: 'lot1', quantity: 9, at_home: 9 }] },
  tracking: [
    { gig_id: GIG, kit_id: CASE, asset_id: null, status: 'Checked Out', scanned_at: '2026-12-01T10:00:00Z', id: 'srv1', client_id: null },
    { gig_id: GIG, kit_id: ITEMS, asset_id: 'x3', status: 'Checked Out', scanned_at: '2026-12-01T10:01:00Z', client_id: 'c-local-1', pending: true },
    { gig_id: GIG, kit_id: ITEMS, asset_id: 'x3', status: 'Checked Out', scanned_at: '2026-12-01T10:02:00Z', client_id: 'c-local-2' },
  ],
  unsent: [{ reason: 'orphan', row: { gig_id: GIG, kit_id: ITEMS, asset_id: 'x3', status: 'Checked Out', scanned_at: '2026-12-01T09:00:00Z' } }],
  ...over,
})

describe('the list diagnostic: counts for a gig, no names', () => {
  const text = describeGigLists([list()], Date.now()).join('\n')

  it('gives the phone total on both screens and per top-level kit', () => {
    expect(text).toContain('gig aaaaaaaa')
    expect(text).toMatch(/total: pack-out \d+, unload \d+/)
    // group: 1 unit + the case (1 + 6 + 1 + 3 any) = 12; items kit: 4
    expect(text).toMatch(/kit bbbbbbbb group: lines \d+, pieces 12, any pieces 3/)
    expect(text).toMatch(/kit dddddddd items: lines 1, pieces 4, any pieces 0/)
    expect(text).toContain('total: pack-out 16')
  })

  it('says how the kits add up against the total, so a kit counted twice shows', () => {
    expect(text).toContain('kits add up to 16')
  })

  it('counts rows on the device: server, local-only, waiting and held', () => {
    expect(text).toMatch(/rows: 3 \(1 from the server, 2 local only, 1 waiting to send\), held 1/)
  })

  it('says when the device copy was last synced and how many kits are on it', () => {
    expect(text).toMatch(/synced 5 min ago/)
    expect(text).toMatch(/kits on the list 3, top level 2/)
  })

  it('contains no names, notes or full ids', () => {
    for (const secret of ['Secret Venue Gala', 'Drum Group', 'Snare Case', 'Cable Bin', 'Gaffer Tape Brand', GIG, GROUP, CASE, ITEMS, ASSET]) {
      expect(text).not.toContain(secret)
    }
  })

  it('survives a gig with nothing on it', () => {
    expect(() => describeGigLists([{ gig_id: GIG }, null as any], Date.now())).not.toThrow()
  })

  it('goes into Copy diagnostic, after the changes, with the gigs\' lists', () => {
    const out = buildDiagnostic([], { now: Date.now(), online: true, signedIn: true, lists: [list()] })
    expect(out).toContain('Pending scans')
    expect(out).toContain('gig aaaaaaaa')
    expect(out).not.toContain('Drum Group')
  })
  it('says "not in a kit count" when the kits add up to less than the total, and "counted more than once" for more', () => {
    // 12 in the group + 4 in the items kit = 16 = the total: no note.
    expect(text).not.toMatch(/counted more than once|not in a kit count/)
    // The same kit listed twice at the top level is counted twice in the kits, once in the total.
    const twice = describeGigLists([list({ top_level_kit_ids: [GROUP, GROUP, ITEMS] })], Date.now()).join('\n')
    expect(twice).toMatch(/kits add up to 28 \(12 counted more than once\)/)
    expect(twice).not.toMatch(/-\d/)
  })

  it('counts what is waiting to send from the outbox, live, not from the copy\'s marks', () => {
    const changes = [
      { state: 'waiting', item: { type: 'INVENTORY_SCAN', payload: { gig_id: GIG } } },
      { state: 'waiting', item: { type: 'INVENTORY_SCAN', payload: { gig_id: GIG } } },
      { state: 'failed', item: { type: 'INVENTORY_SCAN', payload: { gig_id: GIG } } },
      { state: 'waiting', item: { type: 'INVENTORY_SCAN', payload: { gig_id: 'ffffffff-0000-4000-8000-000000000000' } } },
    ] as any
    const live = describeGigLists([list({ tracking: [] })], Date.now(), 10, changes).join('\n')
    expect(live).toMatch(/2 waiting to send/)
  })
  it('words the gap by its sign', () => {
    expect(addUpNote(16, 16)).toBe('')
    expect(addUpNote(28, 16)).toBe(' (12 counted more than once)')
    expect(addUpNote(6, 16)).toBe(' (10 not in a kit count)')
  })

  it('"local only" leaves out rows already marked sent (the server has them)', () => {
    const l = list({ tracking: [
      { gig_id: GIG, kit_id: ITEMS, asset_id: 'x3', status: 'Checked Out', scanned_at: '2026-12-01T10:01:00Z', client_id: 'a', synced: true },
      { gig_id: GIG, kit_id: ITEMS, asset_id: 'x3', status: 'Checked Out', scanned_at: '2026-12-01T10:02:00Z', client_id: 'b', pending: true },
    ], unsent: [] })
    const out = describeGigLists([l], Date.now()).join('\n')
    expect(out).toMatch(/rows: 2 \(0 from the server, 1 local only, 1 waiting to send, 1 sent\)/)
  })
})
