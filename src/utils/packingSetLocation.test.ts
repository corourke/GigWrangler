import { describe, expect, it } from 'vitest'
import type { PackingListRow } from '../services/inventoryManagement.service'
import { allLines, groupLines, rowLines, rowBlockedReason } from './packingSetLocation'

const gig = { id: 'gig-1', title: 'Spring Gala' }
const base = { status: null, location: null, scanned_at: null, scanned_by_name: null, notes: null, has_conflict: false }
const rack = { group_kit_id: 'kit-rack', group_kit_name: 'FOH Rack', group_is_container: false, group_tag_number: null }
const row = (over: Partial<PackingListRow>): PackingListRow => ({
  kit_id: 'kit-rack', kit_name: 'FOH Rack', is_container: false, kind: 'unit', asset_id: 'u1', asset_name: 'Amp', tag_number: 'A-1', quantity: 1, ...rack, ...base, ...over,
})

describe('a packing row as lines to set', () => {
  it('a unit is one line at its kit, with what it says now', () => {
    expect(rowLines(row({ status: 'On Site', location: 'Stage' }), gig)).toEqual([
      expect.objectContaining({ gig_id: 'gig-1', gig_title: 'Spring Gala', kit_id: 'kit-rack', kit_name: 'FOH Rack', asset_id: 'u1', name: 'Amp', tag_number: 'A-1', quantity: 1, lot_of: null, status: 'On Site', location: 'Stage', is_container: false }),
    ])
  })

  it('a lot is set at the pieces the kit holds, and says how big the lot is', () => {
    const lines = rowLines(row({ kind: 'lot', asset_id: 'lot', asset_name: 'XLR Cable', tag_number: null, quantity: 4, lot_of: 10 }), gig)
    expect(lines).toEqual([expect.objectContaining({ asset_id: 'lot', quantity: 4, lot_of: 10, status: null })])
  })

  it('a case is one line for the case itself', () => {
    const lines = rowLines(row({ kind: 'container', is_container: true, kit_id: 'case', kit_name: 'Road Case', asset_id: null, asset_name: null, group_kit_id: 'case', group_kit_name: 'Road Case', group_is_container: true }), gig)
    expect(lines).toEqual([expect.objectContaining({ kit_id: 'case', asset_id: null, is_container: true, name: 'Road Case', quantity: 1 })])
  })

  it('an "Any" line is the units and lots packed for it, each at its own pieces, status and place', () => {
    const any = row({ kind: 'any', asset_id: null, asset_name: "20' XLR", item_id: 'item-xlr', quantity: 5, packed: 3, packed_units: [
      { asset_id: 'lot-a', tag_number: null, serial_number: null, quantity: 2, status: 'On Site', location: 'Stage' },
      { asset_id: 'lot-b', tag_number: null, serial_number: null, quantity: 1, status: 'In Transit', location: null },
    ] })
    expect(rowLines(any, gig)).toEqual([
      expect.objectContaining({ kit_id: 'kit-rack', asset_id: 'lot-a', quantity: 2, status: 'On Site', location: 'Stage' }),
      expect.objectContaining({ kit_id: 'kit-rack', asset_id: 'lot-b', quantity: 1, status: 'In Transit' }),
    ])
  })

  it('an "Any" line with nothing packed has no lines, and says why', () => {
    const any = row({ kind: 'any', asset_id: null, asset_name: "20' XLR", quantity: 5, packed: 0, packed_units: [] })
    expect(rowLines(any, gig)).toEqual([])
    expect(rowBlockedReason(any)).toBe('Scan or count these on the phone first')
    expect(rowBlockedReason(row({}))).toBeNull()
  })

  it('an "Any" line whose pieces were packed and then returned says so, not "scan or count"', () => {
    const back = row({ kind: 'any', asset_id: null, quantity: 1, packed: 0, packed_units: [], returned: 1 })
    expect(rowLines(back, gig)).toEqual([])
    expect(rowBlockedReason(back)).toBe('Already returned; nothing is packed to set a location on')
    // Part returned, part never packed: still nothing to set, and the line is still short, so the older hint holds.
    expect(rowBlockedReason(row({ kind: 'any', asset_id: null, quantity: 4, packed: 0, packed_units: [], returned: 1 })))
      .toBe('Already returned; nothing is packed to set a location on')
    expect(rowBlockedReason(row({ kind: 'any', asset_id: null, quantity: 4, packed: 0, packed_units: [], returned: 0 })))
      .toBe('Scan or count these on the phone first')
  })

  it('a kit’s lines are its rows’ lines; a line packed under two kits is not set twice', () => {
    const rows = [row({}), row({ asset_id: 'u2', asset_name: 'Mixer', tag_number: 'M-1' }), row({ kind: 'any', asset_id: null, quantity: 2, packed_units: [] }),
      row({ kit_id: 'other', group_kit_id: 'other', group_kit_name: 'Other', asset_id: 'u9', asset_name: 'Sub' })]
    expect(groupLines(rows, 'kit-rack', gig).map((l) => l.asset_id)).toEqual(['u1', 'u2'])
    expect(allLines(rows, gig).map((l) => l.asset_id)).toEqual(['u1', 'u2', 'u9'])
    expect(allLines([...rows, rows[0]], gig).map((l) => l.asset_id)).toEqual(['u1', 'u2', 'u9'])
  })
})
