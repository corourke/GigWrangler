import { describe, expect, it } from 'vitest'
import { usedInKits } from './usedInKits'

const kit = (id: string, name: string, loose = false) => ({ id, name, tag_number: null, is_container: false, loose })
const rec = (id: string, over: Record<string, unknown> = {}) => ({ id, quantity: 1, status: 'Active', retired_on: null, created_at: `2026-01-0${id.slice(-1)}T00:00:00Z`, ...over })
const line = (id: string, over: Record<string, unknown>) => ({ id, quantity: 1, asset_id: null, equipment_item_id: null, kit: kit('k', 'Kit'), ...over })

describe('usedInKits: the kits each unit or lot of an item is in', () => {
  const records = [rec('u1'), rec('u2'), rec('u3')]

  it('a line naming a unit puts that unit in the kit', () => {
    const m = usedInKits('item', records, [line('l1', { asset_id: 'u1', kit: kit('pa', 'Main PA') })])
    expect(m.get('u1')).toEqual([{ id: 'pa', name: 'Main PA', any: false }])
    expect(m.get('u2')).toBeUndefined()
  })

  it('"N × any" covers that many pieces, oldest unit first, marked any', () => {
    const m = usedInKits('item', records, [line('l1', { equipment_item_id: 'item', quantity: 2, kit: kit('mon', 'Monitors') })])
    expect(m.get('u1')).toEqual([{ id: 'mon', name: 'Monitors', any: true }])
    expect(m.get('u2')).toEqual([{ id: 'mon', name: 'Monitors', any: true }])
    expect(m.get('u3')).toBeUndefined()
  })

  it('a unit that a line already names is not also covered by an any line', () => {
    const m = usedInKits('item', records, [
      line('l1', { asset_id: 'u1', kit: kit('pa', 'Main PA') }),
      line('l2', { equipment_item_id: 'item', quantity: 1, kit: kit('mon', 'Monitors') }),
    ])
    expect(m.get('u1')).toEqual([{ id: 'pa', name: 'Main PA', any: false }])
    expect(m.get('u2')).toEqual([{ id: 'mon', name: 'Monitors', any: true }])
  })

  it('a unit in several kits lists each, the ones that name it first', () => {
    const m = usedInKits('item', [rec('u1'), rec('u2', { quantity: 10 })], [
      line('l1', { equipment_item_id: 'item', quantity: 3, kit: kit('mon', 'Monitors') }),
      line('l2', { asset_id: 'u2', quantity: 4, kit: kit('pa', 'Main PA') }),
      line('l3', { asset_id: 'u2', quantity: 2, kit: kit('side', 'Side Fill') }),
    ])
    expect(m.get('u2')?.map((k) => [k.name, k.any])).toEqual([['Main PA', false], ['Side Fill', false], ['Monitors', true]])
  })

  it('the hidden loose kits of a gig are left out, named or any', () => {
    const m = usedInKits('item', records, [
      line('l1', { asset_id: 'u1', kit: kit('hid', 'Loose items (Spring Gala)', true) }),
      line('l2', { equipment_item_id: 'item', quantity: 2, kit: kit('hid2', 'Loose items (Fall Ball)', true) }),
    ])
    expect(m.size).toBe(0)
  })

  it('a retired unit lists nothing and does not take an any line', () => {
    const m = usedInKits('item', [rec('u1', { status: 'Missing', retired_on: '2026-02-01' }), rec('u2')], [
      line('l1', { equipment_item_id: 'item', quantity: 1, kit: kit('mon', 'Monitors') }),
    ])
    expect(m.get('u1')).toBeUndefined()
    expect(m.get('u2')).toEqual([{ id: 'mon', name: 'Monitors', any: true }])
  })

  it('a retired unit that a line names directly lists no kit either', () => {
    const m = usedInKits('item', [rec('u1', { status: 'Disposed' }), rec('u2', { retired_on: '2026-02-01' }), rec('u3')], [
      line('l1', { asset_id: 'u1', kit: kit('pa', 'Main PA') }),
      line('l2', { asset_id: 'u2', kit: kit('pa', 'Main PA') }),
      line('l3', { asset_id: 'u3', kit: kit('pa', 'Main PA') }),
    ])
    expect(m.get('u1')).toBeUndefined()
    expect(m.get('u2')).toBeUndefined()
    expect(m.get('u3')).toEqual([{ id: 'pa', name: 'Main PA', any: false }])
  })

  it('a line for another item is ignored', () => {
    const m = usedInKits('item', records, [line('l1', { equipment_item_id: 'other', quantity: 3, kit: kit('x', 'Elsewhere') })])
    expect(m.size).toBe(0)
  })
})
