import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithQuery as render } from '../../test/renderWithQuery'
import { PackingList } from './InventoryReports'
import type { PackingListRow } from '../../services/inventoryManagement.service'

vi.mock('../../services/inventoryManagement.service', () => ({
  getGigsForReportPicker: vi.fn().mockResolvedValue([]),
  getInventoryConflictFlags: vi.fn().mockResolvedValue(new Set()),
  getManifestReport: vi.fn().mockResolvedValue([]),
  getPackingListReport: vi.fn(),
  setEquipmentLines: vi.fn().mockResolvedValue(2),
}))
vi.mock('./LocationCombobox', () => ({ LocationCombobox: () => <input aria-label="Location" /> }))
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))

import { getPackingListReport } from '../../services/inventoryManagement.service'

const GIG = { id: 'gig-1', title: 'Spring Gala', start: '2026-07-12T19:00:00Z', timezone: 'America/Los_Angeles' }
const blank = { status: null, location: null, scanned_at: null, scanned_by_name: null, notes: null, has_conflict: false }
const rack = { group_kit_id: 'kit-rack', group_kit_name: 'FOH Rack', group_is_container: false, group_tag_number: null }
const ROWS: PackingListRow[] = [
  { kit_id: 'kit-rack', kit_name: 'FOH Rack', is_container: false, kind: 'unit', asset_id: 'u1', asset_name: 'Amp', tag_number: 'A-1', quantity: 1, ...rack, ...blank, status: 'On Site', location: 'Stage' },
  { kit_id: 'kit-rack', kit_name: 'FOH Rack', is_container: false, kind: 'any', asset_id: null, asset_name: "20' XLR", item_id: 'item-xlr', tag_number: null, quantity: 4, packed: 0, packed_units: [], ...rack, ...blank },
  { kit_id: 'kit-rack', kit_name: 'FOH Rack', is_container: false, kind: 'any', asset_id: null, asset_name: 'Gaff Tape', item_id: 'item-tape', tag_number: null, quantity: 2, packed: 2,
    packed_units: [{ asset_id: 'tape', tag_number: null, serial_number: null, quantity: 2, status: 'In Transit', location: null }], ...rack, ...blank },
  { kit_id: 'kit-case', kit_name: 'Road Case', is_container: true, kind: 'container', asset_id: null, asset_name: null, tag_number: 'RC-1', quantity: 1,
    group_kit_id: 'kit-case', group_kit_name: 'Road Case', group_is_container: true, group_tag_number: 'RC-1', ...blank },
]

const show = async (setLocation?: { userId: string }) => {
  render(<PackingList organizationId="org-1" organizationName="Test Org" gig={GIG as any} setLocation={setLocation} />)
  await screen.findByText('Amp')
}

describe('Set location on the packing list', () => {
  beforeEach(() => { vi.clearAllMocks(); (getPackingListReport as any).mockResolvedValue(ROWS) })

  it('has a button on each line, on each kit, and one for all', async () => {
    await show({ userId: 'user-1' })
    expect(screen.getByRole('button', { name: 'Set location: Amp' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Set location: Road Case' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Set location: FOH Rack' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Set location for all' })).toBeEnabled()
  })

  it('the button is in a narrow last column that does not print', async () => {
    await show({ userId: 'user-1' })
    const cell = screen.getByRole('button', { name: 'Set location: Amp' }).closest('td') as HTMLElement
    expect(cell.className).toContain('no-print')
    expect(cell.parentElement!.lastElementChild).toBe(cell)
  })

  it('an "Any" line with nothing packed is disabled', async () => {
    await show({ userId: 'user-1' })
    expect(screen.getByRole('button', { name: "Set location: 20' XLR" })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Set location: Gaff Tape' })).toBeEnabled()
  })

  // A disabled button gets no pointer events, so the hint sits on a wrapper that does.
  it('says to scan or count it on the phone when the disabled pin is hovered', async () => {
    const user = userEvent.setup()
    await show({ userId: 'user-1' })
    const trigger = screen.getByRole('button', { name: "Set location: 20' XLR" }).closest('[data-slot="tooltip-trigger"]') as HTMLElement
    expect(trigger).not.toBeNull()
    await user.hover(trigger)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Scan or count these on the phone first')
  })

  it('says it on keyboard focus too, and an enabled pin has no hint', async () => {
    await show({ userId: 'user-1' })
    const trigger = screen.getByRole('button', { name: "Set location: 20' XLR" }).closest('[data-slot="tooltip-trigger"]') as HTMLElement
    expect(trigger).toHaveAttribute('tabindex', '0')
    trigger.focus()
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Scan or count these on the phone first')
    expect(screen.getByRole('button', { name: 'Set location: Amp' }).closest('[data-slot="tooltip-trigger"]')).toBeNull()
  })

  it('the hint on a line that was packed and returned says so', async () => {
    const user = userEvent.setup()
    ;(getPackingListReport as any).mockResolvedValue([
      ...ROWS,
      { kit_id: 'kit-rack', kit_name: 'FOH Rack', is_container: false, kind: 'any', asset_id: null, asset_name: 'Spare Tape', item_id: 'item-spare', tag_number: null, quantity: 1, packed: 0, returned: 1, packed_units: [], ...rack, ...blank },
    ])
    await show({ userId: 'user-1' })
    const trigger = (await screen.findByRole('button', { name: 'Set location: Spare Tape' })).closest('[data-slot="tooltip-trigger"]') as HTMLElement
    await user.hover(trigger)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Already returned; nothing is packed to set a location on')
  })

  it('a line opens the dialog "Set location: <line>" with just that line', async () => {
    const user = userEvent.setup()
    await show({ userId: 'user-1' })
    await user.click(screen.getByRole('button', { name: 'Set location: Amp' }))
    const dialog = await screen.findByRole('dialog', { name: 'Set location: Amp' })
    expect(dialog).toHaveTextContent('Amp')
    expect(dialog).not.toHaveTextContent('Road Case')
  })

  it('a kit opens "Set location: <kit>" with its lines, and "for all" the whole gig', async () => {
    const user = userEvent.setup()
    await show({ userId: 'user-1' })
    await user.click(screen.getByRole('button', { name: 'Set location: FOH Rack' }))
    let dialog = await screen.findByRole('dialog', { name: 'Set location: FOH Rack' })
    expect(within(dialog).getByText(/Amp/)).toBeInTheDocument()
    expect(within(dialog).queryByText(/Road Case/)).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await user.click(screen.getByRole('button', { name: 'Set location for all' }))
    dialog = await screen.findByRole('dialog', { name: 'Set location for all equipment at Spring Gala' })
    expect(dialog).toHaveTextContent('Road Case')
  })

  it('shows nothing to set for anyone else, or when not offered', async () => {
    await show()
    expect(screen.queryByRole('button', { name: /^Set location/ })).not.toBeInTheDocument()
  })
})
