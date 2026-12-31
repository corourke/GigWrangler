import { renderWithQuery as render } from '../test/renderWithQuery'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import {screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ItemDetailScreen from './ItemDetailScreen'
import { makeUser, makeOrganization } from '../test/factories'
import { updateItem, getContainerPieces, getItem, getItemKitLines, deleteEquipmentItem } from '../services/equipmentItem.service'
import { toast } from 'sonner'



const unit = (n: number, over: Record<string, unknown> = {}) => ({
  id: `k12-${n}`,
  organization_id: 'org-1',
  equipment_item_id: 'item-k12',
  manufacturer_model: 'QSC K12.2',
  category: 'Audio',
  quantity: 1,
  serial_number: `GAA21340${n}`,
  tag_number: `DSL-010${n}`,
  status: 'Active',
  replacement_value: 999,
  item_cost: 899,
  vendor: 'Sweetwater',
  acquisition_date: '2024-03-12',
  recovery_period: '5-year',
  ...over,
})

const item = {
  id: 'item-k12',
  organization_id: 'org-1',
  manufacturer_model: 'QSC K12.2',
  category: 'Audio',
  type: 'Speaker, Powered, Full-Range',
  description: '12″ two-way powered loudspeaker.',
  insurance_class: 'Class B',
  records: [unit(1), unit(2), unit(3), unit(4, { status: 'Maintenance' }), unit(5, { replacement_value: 1049 }), unit(6, { replacement_value: 1049 })],
}

vi.mock('../services/equipmentItem.service', () => ({
  getItem: vi.fn(() => Promise.resolve(item)),
  getContainerPieces: vi.fn(() => Promise.resolve({ all: new Map(), active: new Map() })),
  getItemKitLines: vi.fn(() => Promise.resolve([
    { id: 'l1', quantity: 2, asset_id: null, equipment_item_id: 'item-k12', kit: { id: 'pa', name: 'Main PA: K12.2 Pair', tag_number: 'KIT-005', is_container: false } },
    { id: 'l2', quantity: 1, asset_id: 'k12-5', equipment_item_id: null, kit: { id: 'side', name: 'Monitor Pair, Side Fill', tag_number: 'KIT-007', is_container: false } },
  ])),
  updateItem: vi.fn(() => Promise.resolve({})),
  deleteEquipmentItem: vi.fn(() => Promise.resolve()),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }))

vi.mock('../services/inventoryManagement.service', () => ({
  getAssetTrackingSummary: vi.fn().mockResolvedValue(new Map([['k12-4', { status: 'In Warehouse', location: 'Repair Bench' }]])),
  getItemWhereabouts: vi.fn().mockResolvedValue([]),
}))

const props = {
  organization: makeOrganization({ id: 'org-1' }),
  user: makeUser(),
  userRole: 'Admin' as const,
  itemId: 'item-k12',
  onBack: vi.fn(),
  onViewAsset: vi.fn(),
  onAddRecord: vi.fn(),
  onViewKit: vi.fn(),
  onSwitchOrganization: vi.fn(),
  onLogout: vi.fn(),
}

describe('ItemDetailScreen (#182)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows the item, with Back to Items', async () => {
    render(<ItemDetailScreen {...props} />)
    expect(await screen.findByRole('heading', { level: 1, name: 'QSC K12.2' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Back to Items' })).toBeInTheDocument()
    expect(screen.getByText('Class B')).toBeInTheDocument()
  })

  it('counts what is owned and available from the units', async () => {
    render(<ItemDetailScreen {...props} />)
    const inventory = (await screen.findByRole('heading', { name: 'Inventory' })).closest('[data-slot="card"]') as HTMLElement
    expect(within(inventory).getByTestId('owned')).toHaveTextContent('6')
    expect(within(inventory).getByTestId('available')).toHaveTextContent('5')
    expect(within(inventory).getByTestId('in-maintenance')).toHaveTextContent('1')
    expect(within(inventory).getByText('$6,094.00')).toBeInTheDocument()
  })

  it('shows every piece in container kits, but takes only the Active ones out of available (#230 follow-up)', async () => {
    vi.mocked(getContainerPieces).mockResolvedValueOnce({ all: new Map([['item-k12', 2]]), active: new Map([['item-k12', 1]]) })
    render(<ItemDetailScreen {...props} />)
    const inventory = (await screen.findByRole('heading', { name: 'Inventory' })).closest('[data-slot="card"]') as HTMLElement
    await waitFor(() => expect(within(inventory).getByTestId('available')).toHaveTextContent('4'))
    expect(within(inventory).getByText('In container kits').nextSibling).toHaveTextContent('2')
  })

  it('shows missing pieces: a Missing badge, their own lot row, and "N missing" by the counts (#185)', async () => {
    vi.mocked(getItem).mockResolvedValueOnce({
      ...item,
      records: [...item.records,
        { ...item.records[0], id: 'split', tag_number: null, serial_number: null, quantity: 2, status: 'Missing', retired_on: '2026-10-09' }],
    } as any)
    render(<ItemDetailScreen {...props} />)
    const inventory = (await screen.findByRole('heading', { name: 'Inventory' })).closest('[data-slot="card"]') as HTMLElement
    expect(within(inventory).getByTestId('owned')).toHaveTextContent('6')
    expect(within(inventory).getByText('2 missing')).toBeInTheDocument()
    expect(screen.getByText('Lot of 2 · Missing')).toBeInTheDocument()
    expect(screen.getAllByText('Missing').length).toBeGreaterThan(0)
  })

  // #186 (Cameron, 10-11): each place's pieces, a lot split across places included; home pieces
  // are "Not checked out" unless they all came back on a return scan.
  it('says where the pieces are, place by place', async () => {
    const { getItemWhereabouts } = await import('../services/inventoryManagement.service')
    vi.mocked(getItemWhereabouts).mockResolvedValueOnce([
      { gig_id: 'g1', gig_title: 'Harvest Gala', location: 'Stage', quantity: 3 },
      { gig_id: null, gig_title: null, location: 'Bay 2', quantity: 2 },
      { gig_id: null, gig_title: null, location: null, quantity: 1 },
    ])
    render(<ItemDetailScreen {...props} />)
    const where = (await screen.findByText('Where they are')).parentElement!
    expect(within(where).getByText('3 · Harvest Gala (Stage)')).toBeInTheDocument()
    expect(within(where).getByText('2 · Bay 2')).toBeInTheDocument()
    expect(within(where).getByText('1 · Not checked out')).toBeInTheDocument()
    expect(getItemWhereabouts).toHaveBeenCalledWith('org-1', expect.arrayContaining([expect.objectContaining({ id: 'k12-1' })]))
  })

  it('lists the units with tag, serial, status and replacement value, and opens one', async () => {
    const ue = userEvent.setup()
    render(<ItemDetailScreen {...props} />)
    const units = (await screen.findByRole('heading', { name: /^Units and lots/ })).closest('[data-slot="card"]') as HTMLElement
    const row = (await within(units).findByText('DSL-0104')).closest('tr')!
    expect(within(row).getByText('GAA213404')).toBeInTheDocument()
    expect(within(row).getByText('Maintenance')).toBeInTheDocument()
    expect(within(row).getByText('Repair Bench')).toBeInTheDocument()
    expect(within(within(units).getByText('DSL-0105').closest('tr')!).getByText('$1,049')).toBeInTheDocument()
    await ue.click(within(units).getByText('DSL-0101'))
    expect(props.onViewAsset).toHaveBeenCalledWith('k12-1')
  })

  // #616: the kits are a column of the units and lots table, not a card of their own.
  it('shows the kits in a Used in kits column of the units and lots, not in a card of their own', async () => {
    render(<ItemDetailScreen {...props} />)
    const units = (await screen.findByRole('heading', { name: /^Units and lots/ })).closest('[data-slot="card"]') as HTMLElement
    expect(within(units).getByRole('columnheader', { name: 'Used in kits' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /^Used in kits/ })).not.toBeInTheDocument()
    // The named unit: its kit is a link.
    const named = (await within(units).findByText('DSL-0105')).closest('tr') as HTMLElement
    expect(within(named).getByRole('button', { name: 'Monitor Pair, Side Fill' })).toBeInTheDocument()
    // "2 × any" reaches the two oldest units, marked (any) with its note.
    const first = within(units).getByText('DSL-0101').closest('tr') as HTMLElement
    expect(within(first).getByRole('button', { name: 'Main PA: K12.2 Pair' })).toBeInTheDocument()
    const note = within(first).getByText('(any)')
    expect(note).toHaveAttribute('title', 'Counted by item, not tied to this unit or lot')
    // A unit in no kit has a dash.
    const none = within(units).getByText('DSL-0103').closest('tr') as HTMLElement
    expect(within(none).queryByRole('button', { name: /Main PA|Monitor/ })).not.toBeInTheDocument()
  })

  it('a kit link opens the kit and does not open the unit', async () => {
    const ue = userEvent.setup()
    vi.clearAllMocks()
    render(<ItemDetailScreen {...props} />)
    const units = (await screen.findByRole('heading', { name: /^Units and lots/ })).closest('[data-slot="card"]') as HTMLElement
    const named = (await within(units).findByText('DSL-0105')).closest('tr') as HTMLElement
    await ue.click(within(named).getByRole('button', { name: 'Monitor Pair, Side Fill' }))
    expect(props.onViewKit).toHaveBeenCalledWith('side')
    expect(props.onViewAsset).not.toHaveBeenCalled()
  })

  it('the kit links are cell-sized text, so a row with several kits stays compact', async () => {
    vi.mocked(getItemKitLines).mockResolvedValueOnce([1, 2, 3].map((n) => (
      { id: `m${n}`, quantity: 1, asset_id: 'k12-1', equipment_item_id: null, kit: { id: `kit-${n}`, name: `Kit ${n}`, tag_number: null, is_container: false, loose: false } })) as never)
    render(<ItemDetailScreen {...props} />)
    const units = (await screen.findByRole('heading', { name: /^Units and lots/ })).closest('[data-slot="card"]') as HTMLElement
    const row = (await within(units).findByText('DSL-0101')).closest('tr') as HTMLElement
    for (const link of within(row).getAllByRole('button', { name: /^Kit \d$/ })) {
      expect(link.className).toContain('text-xs')
      expect(link.className).toContain('p-0')
      expect(link.className).not.toMatch(/\b(px|py)-[1-9]/)
    }
    // The cell is one wrapping line of names, not a column.
    expect(within(row).getByRole('button', { name: 'Kit 1' }).closest('td')?.className).toContain('text-xs')
  })

  // #619 notes: the summary follows the same rule as the cell, and a long kit name is cut with its name in the title.
  it('a kit that only names a retired record is not in the summary, as the cell shows a dash', async () => {
    vi.mocked(getItem).mockResolvedValueOnce({ ...item, records: [{ ...item.records[0], status: 'Missing', retired_on: '2026-10-09' }] } as never)
    vi.mocked(getItemKitLines).mockResolvedValueOnce([
      { id: 'r1', quantity: 1, asset_id: item.records[0].id, equipment_item_id: null, kit: { id: 'kit-r', name: 'Old Kit', tag_number: null, is_container: false, loose: false } },
    ] as never)
    render(<ItemDetailScreen {...props} />)
    const units = (await screen.findByRole('heading', { name: /^Units and lots/ })).closest('[data-slot="card"]') as HTMLElement
    await within(units).findByText('DSL-0101')
    expect(within(units).queryByText(/in 1 kit/)).not.toBeInTheDocument()
    expect(within(units).queryByRole('button', { name: 'Old Kit' })).not.toBeInTheDocument()
  })

  it('a long kit name is cut to one line and named in its title', async () => {
    const long = 'Front of House Monitor Wedge And Side Fill Complete Touring Package'
    vi.mocked(getItemKitLines).mockResolvedValueOnce([
      { id: 'm1', quantity: 1, asset_id: 'k12-1', equipment_item_id: null, kit: { id: 'kit-long', name: long, tag_number: null, is_container: false, loose: false } },
    ] as never)
    render(<ItemDetailScreen {...props} />)
    const units = (await screen.findByRole('heading', { name: /^Units and lots/ })).closest('[data-slot="card"]') as HTMLElement
    const link = await within(units).findByRole('button', { name: long })
    expect(link).toHaveAttribute('title', long)
    expect(link.className).toContain('truncate')
    expect(link.className).toMatch(/max-w-/)
  })

  // #637 note: at 1440px the units table ran past its card. The Purchase and Location cells wrap, capped, with the full text in a title.
  it('the Purchase and Location cells wrap instead of forcing the table wide, and carry their full text in a title', async () => {
    render(<ItemDetailScreen {...props} />)
    const units = (await screen.findByRole('heading', { name: /^Units and lots/ })).closest('[data-slot="card"]') as HTMLElement
    const row = (await within(units).findByText('DSL-0104')).closest('tr') as HTMLElement
    const purchase = within(row).getByText(/Sweetwater/)
    expect(purchase.className).not.toContain('whitespace-nowrap')
    expect(purchase.className).toMatch(/max-w-/)
    expect(purchase).toHaveAttribute('title', expect.stringContaining('Sweetwater'))
    const place = within(row).getByText('Repair Bench')
    expect(place.closest('span.inline-flex')?.className ?? '').not.toContain('whitespace-nowrap')
    expect(place.className).toMatch(/max-w-/)
    expect(place).toHaveAttribute('title', 'Repair Bench')
  })

  it('names the number of kits in the table summary', async () => {
    render(<ItemDetailScreen {...props} />)
    const units = (await screen.findByRole('heading', { name: /^Units and lots/ })).closest('[data-slot="card"]') as HTMLElement
    expect(await within(units).findByText(/in 2 kits/)).toBeInTheDocument()
  })

  it('more than three kits show three and "+N more", all named in its title', async () => {
    vi.mocked(getItemKitLines).mockResolvedValueOnce([1, 2, 3, 4, 5].map((n) => (
      { id: `m${n}`, quantity: 1, asset_id: 'k12-1', equipment_item_id: null, kit: { id: `kit-${n}`, name: `Kit ${n}`, tag_number: null, is_container: false, loose: false } })) as never)
    render(<ItemDetailScreen {...props} />)
    const units = (await screen.findByRole('heading', { name: /^Units and lots/ })).closest('[data-slot="card"]') as HTMLElement
    const row = (await within(units).findByText('DSL-0101')).closest('tr') as HTMLElement
    expect(within(row).getAllByRole('button', { name: /^Kit \d$/ })).toHaveLength(3)
    expect(within(row).getByText('+2 more')).toHaveAttribute('title', 'Kit 4, Kit 5')
  })

  describe('the Columns picker on the units and lots table', () => {
    const units = async () => (await screen.findByRole('heading', { name: /^Units and lots/ })).closest('[data-slot="card"]') as HTMLElement
    beforeEach(() => { localStorage.clear() })

    it('shows every column by default, including Used in kits', async () => {
      render(<ItemDetailScreen {...props} />)
      const card = await units()
      for (const name of ['Tag #', 'Serial #', 'Qty', 'Status', 'Location', 'Used in kits', 'Purchase', 'Cost', 'Replacement', 'Recovery']) {
        expect(within(card).getByRole('columnheader', { name })).toBeInTheDocument()
      }
    })

    it('offers the optional columns, not Tag # or Qty, and hides one when unticked', async () => {
      const ue = userEvent.setup()
      render(<ItemDetailScreen {...props} />)
      const card = await units()
      await ue.click(within(card).getByRole('button', { name: /Columns/ }))
      expect(screen.getByRole('checkbox', { name: 'Used in kits' })).toBeChecked()
      expect(screen.queryByRole('checkbox', { name: 'Tag #' })).not.toBeInTheDocument()
      expect(screen.queryByRole('checkbox', { name: 'Qty' })).not.toBeInTheDocument()
      await ue.click(screen.getByRole('checkbox', { name: 'Used in kits' }))
      expect(within(card).queryByRole('columnheader', { name: 'Used in kits' })).not.toBeInTheDocument()
      expect(within(card).getByRole('columnheader', { name: 'Tag #' })).toBeInTheDocument()
    })

    it('remembers the choice in this browser', async () => {
      const ue = userEvent.setup()
      const { unmount } = render(<ItemDetailScreen {...props} />)
      const card = await units()
      await ue.click(within(card).getByRole('button', { name: /Columns/ }))
      await ue.click(screen.getByRole('checkbox', { name: 'Recovery' }))
      expect(localStorage.getItem('gw.columns.item-units')).toContain('recovery')
      unmount()
      render(<ItemDetailScreen {...props} />)
      const again = await units()
      expect(within(again).queryByRole('columnheader', { name: 'Recovery' })).not.toBeInTheDocument()
      expect(within(again).getByRole('columnheader', { name: 'Used in kits' })).toBeInTheDocument()
    })
  })

  it('adds a unit or lot to this item', async () => {
    const ue = userEvent.setup()
    render(<ItemDetailScreen {...props} />)
    await screen.findByText('DSL-0101')
    await ue.click(screen.getAllByRole('button', { name: /Add unit or lot/ })[0])
    expect(props.onAddRecord).toHaveBeenCalledWith('item-k12')
  })

  it('edits the shared fields in place and saves them to the item', async () => {
    const ue = userEvent.setup()
    render(<ItemDetailScreen {...props} />)
    await screen.findByText('DSL-0101')
    await ue.click(screen.getByRole('button', { name: 'Edit' }))
    const field = screen.getByLabelText('Insurance class')
    await ue.clear(field)
    await ue.type(field, 'Class A')
    await ue.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(updateItem).toHaveBeenCalledWith('item-k12', expect.objectContaining({ insurance_class: 'Class A' })))
    // Typing is debounced into one save, not one per keystroke.
    expect(updateItem).toHaveBeenCalledTimes(1)
  })

  it('stays in edit mode when the save fails, so the change isn’t read as saved', async () => {
    let failing = true
    vi.mocked(updateItem).mockImplementation(async () => {
      if (failing) throw new Error('The item was saved, but its units and lots weren’t updated (boom). Try the change again.')
      return {} as any
    })
    const ue = userEvent.setup()
    render(<ItemDetailScreen {...props} />)
    await screen.findByText('DSL-0101')
    await ue.click(screen.getByRole('button', { name: 'Edit' }))
    const field = screen.getByLabelText('Insurance class')
    await ue.clear(field)
    await ue.type(field, 'Class A')
    await ue.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(updateItem).toHaveBeenCalled())
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument()
    expect(screen.getByLabelText('Insurance class')).toHaveValue('Class A')

    // Done again tries the save again, and leaves edit mode once it works.
    failing = false
    vi.mocked(updateItem).mockClear()
    await ue.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument())
    expect(updateItem).toHaveBeenCalledTimes(1)
    expect(updateItem).toHaveBeenCalledWith('item-k12', expect.objectContaining({ insurance_class: 'Class A' }))
  })

  it('hides editing from read-only roles', async () => {
    render(<ItemDetailScreen {...props} userRole="Viewer" />)
    await screen.findByText('DSL-0101')
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add unit or lot/ })).not.toBeInTheDocument()
  })
})

// #516: an item with nothing left in it can be deleted.
describe('ItemDetailScreen: delete an empty item (#516)', () => {
  const empty = { ...item, records: [] as unknown[] }
  const anyLine = { id: 'l1', quantity: 2, asset_id: null, equipment_item_id: 'item-k12', kit: { id: 'pa', name: 'Main PA', tag_number: null, is_container: false } }
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getItem).mockResolvedValue(empty as never)
    vi.mocked(getItemKitLines).mockResolvedValue([])
  })

  it('an item with no units or lots and no kit line is deleted after a confirm, and goes back to the list', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const ue = userEvent.setup()
    render(<ItemDetailScreen {...props} />)
    const button = await screen.findByRole('button', { name: 'Delete item' })
    expect(button).toBeEnabled()
    await ue.click(button)
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('QSC K12.2'))
    await waitFor(() => expect(deleteEquipmentItem).toHaveBeenCalledWith('item-k12'))
    await waitFor(() => expect(props.onBack).toHaveBeenCalled())
    expect(toast.success).toHaveBeenCalledWith('Item deleted')
    confirm.mockRestore()
  })

  it('cancelling the confirm deletes nothing', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const ue = userEvent.setup()
    render(<ItemDetailScreen {...props} />)
    await ue.click(await screen.findByRole('button', { name: 'Delete item' }))
    expect(deleteEquipmentItem).not.toHaveBeenCalled()
    confirm.mockRestore()
  })

  it('an item that still has units or lots can\'t be deleted, and says why', async () => {
    vi.mocked(getItem).mockResolvedValue(item as never)
    render(<ItemDetailScreen {...props} />)
    const button = await screen.findByRole('button', { name: 'Delete item' })
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('title', expect.stringMatching(/Move or delete its 6 units or lots first/))
  })

  it('an item a kit line asks for can\'t be deleted, and says why', async () => {
    vi.mocked(getItemKitLines).mockResolvedValue([anyLine] as never)
    render(<ItemDetailScreen {...props} />)
    const button = await screen.findByRole('button', { name: 'Delete item' })
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('title', expect.stringMatching(/kit/i))
  })

  // Stage 3: a gig's loose items are not a saved kit. Named by the gig, they count apart from the kits, and have no kit page.
  describe('a line in a gig\'s loose items', () => {
    const looseLine = { id: 'l9', quantity: 1, asset_id: null, equipment_item_id: 'item-k12', kit: { id: 'hidden', name: 'Loose items (Spring Gala)', tag_number: null, is_container: false, loose: true } }

    it('is left out of the column and the count of kits', async () => {
      vi.mocked(getItem).mockResolvedValue(item as never)
      vi.mocked(getItemKitLines).mockResolvedValue([
        { id: 'l1', quantity: 2, asset_id: null, equipment_item_id: 'item-k12', kit: { id: 'pa', name: 'Main PA', tag_number: null, is_container: false, loose: false } },
        looseLine,
      ] as never)
      render(<ItemDetailScreen {...props} onViewKit={vi.fn()} />)
      const units = (await screen.findByRole('heading', { name: /^Units and lots/ })).closest('[data-slot="card"]') as HTMLElement
      expect(await within(units).findAllByRole('button', { name: 'Main PA' })).not.toHaveLength(0)
      expect(within(units).queryByText('Loose items (Spring Gala)')).not.toBeInTheDocument()
      expect(within(units).getByText(/in 1 kit\b/)).toBeInTheDocument()
    })

    it('blocks deleting the item, and the Delete button says which gig', async () => {
      vi.mocked(getItem).mockResolvedValue({ ...item, records: [] } as never)
      vi.mocked(getItemKitLines).mockResolvedValue([looseLine] as never)
      render(<ItemDetailScreen {...props} />)
      const button = await screen.findByRole('button', { name: 'Delete item' })
      expect(button).toBeDisabled()
      expect(button).toHaveAttribute('title', expect.stringContaining('Loose items (Spring Gala)'))
    })
  })

  it('a kit line for one specific unit does not count (the unit is a record)', async () => {
    vi.mocked(getItemKitLines).mockResolvedValue([{ ...anyLine, equipment_item_id: null, asset_id: 'gone' }] as never)
    render(<ItemDetailScreen {...props} />)
    expect(await screen.findByRole('button', { name: 'Delete item' })).toBeEnabled()
  })

  it('shows the database\'s reason when the delete is refused', async () => {
    vi.mocked(deleteEquipmentItem).mockRejectedValueOnce(new Error('A kit uses this item (1 kit line(s) ask for any of it). Remove those lines first.'))
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const ue = userEvent.setup()
    render(<ItemDetailScreen {...props} />)
    await ue.click(await screen.findByRole('button', { name: 'Delete item' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/A kit uses this item/)))
    expect(props.onBack).not.toHaveBeenCalled()
    confirm.mockRestore()
  })

  it.each(['Staff', 'Viewer'] as const)('%s has no Delete item button', async (role) => {
    render(<ItemDetailScreen {...props} userRole={role} />)
    await screen.findByRole('heading', { level: 1, name: 'QSC K12.2' })
    expect(screen.queryByRole('button', { name: 'Delete item' })).not.toBeInTheDocument()
  })
})

// #529: the item's description is called Notes.
describe('ItemDetailScreen: Notes (#529)', () => {
  beforeEach(() => { vi.clearAllMocks(); vi.mocked(getItem).mockResolvedValue(item as never) })

  it('shows the item\'s notes under Notes, not Description', async () => {
    render(<ItemDetailScreen {...props} />)
    await screen.findByRole('heading', { level: 1, name: 'QSC K12.2' })
    expect(screen.getByText('Notes')).toBeInTheDocument()
    expect(screen.queryByText('Description')).not.toBeInTheDocument()
    expect(screen.getByText('12″ two-way powered loudspeaker.')).toBeInTheDocument()
  })

  it('edits it as Notes', async () => {
    const ue = userEvent.setup()
    render(<ItemDetailScreen {...props} />)
    await ue.click(await screen.findByRole('button', { name: 'Edit' }))
    expect(screen.getByLabelText('Notes')).toHaveValue('12″ two-way powered loudspeaker.')
    expect(screen.queryByLabelText('Description')).not.toBeInTheDocument()
  })
})

// #523: an item that was deleted shows a plain message, not a database error.
describe('ItemDetailScreen: an item that is gone (#523)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('says it was not found, with no Retry, and goes back to the list', async () => {
    vi.mocked(getItem).mockRejectedValue(new Error('This item wasn’t found. It may have been deleted.'))
    const ue = userEvent.setup()
    render(<ItemDetailScreen {...props} />)
    expect(await screen.findByText('This item wasn’t found. It may have been deleted.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
    await ue.click(screen.getByRole('button', { name: 'Back to Items' }))
    expect(props.onBack).toHaveBeenCalled()
  })

  it('still offers Retry for another load error', async () => {
    vi.mocked(getItem).mockRejectedValue(new Error('Network down'))
    render(<ItemDetailScreen {...props} />)
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })
})

// The record-page layout (#615): the shared card and field styles, a Details card that shows every field.
describe('ItemDetailScreen: the equipment record page layout (#615)', () => {
  beforeEach(() => { vi.clearAllMocks(); vi.mocked(getItem).mockResolvedValue(item as any) })

  it('has a Details card (descriptive) and an Inventory card (quantities), as cards', async () => {
    render(<ItemDetailScreen {...props} />)
    const details = (await screen.findByRole('heading', { name: 'Details' })).closest('[data-slot="card"]') as HTMLElement
    for (const label of ['Manufacturer & model', 'Category', 'Type', 'Insurance class', 'Notes']) expect(details).toHaveTextContent(label)
    expect(screen.getByRole('heading', { name: 'Inventory' }).closest('[data-slot="card"]')).not.toBeNull()
    expect(screen.queryByRole('heading', { name: 'Item' })).not.toBeInTheDocument()
  })

  it('shows every Details field, an empty one as a dash, never "None"', async () => {
    vi.mocked(getItem).mockResolvedValueOnce({ ...item, type: null, insurance_class: null, description: null } as any)
    render(<ItemDetailScreen {...props} />)
    const details = (await screen.findByRole('heading', { name: 'Details' })).closest('[data-slot="card"]') as HTMLElement
    for (const label of ['Type', 'Insurance class', 'Notes']) expect(details).toHaveTextContent(label)
    expect(within(details).getAllByText('—')).toHaveLength(3)
    expect(screen.queryByText('None')).not.toBeInTheDocument()
  })
})
