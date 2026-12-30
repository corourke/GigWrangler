import { renderWithQuery as render } from '../test/renderWithQuery'
import { describe, it, expect, vi } from 'vitest'
import {screen, fireEvent, within } from '@testing-library/react'
import AssetDetailScreen from './AssetDetailScreen'
import { getAsset } from '../services/asset.service'
import { undoWriteOff } from '../services/writeOff.service'
import { getLockedTaxYears } from '../services/taxYear.service'
import { waitFor } from '@testing-library/react'
import { WRITE_OFF_LOCKED_MESSAGE, DISPOSAL_LOCKED_MESSAGE } from '../utils/writeOffMessages'
import { toast } from 'sonner'
import { makeUser, makeOrganization } from '../test/factories'
import { getBackInHeaderSlot } from '../test/pageFrame'



vi.mock('../services/asset.service', () => ({
  getAsset: vi.fn(),
  deleteAsset: vi.fn(),
  duplicateAsset: vi.fn(),
  getAssetHistory: vi.fn().mockResolvedValue([]),
  getAssetInventoryTracking: vi.fn().mockResolvedValue([]),
}))
vi.mock('./AttachmentManager', () => ({ default: () => null }))
vi.mock('../services/writeOff.service', () => ({
  undoWriteOff: vi.fn().mockResolvedValue('asset-1'),
  disposePieces: vi.fn(),
  writeOffPieces: vi.fn(),
  previewDisposeKitChanges: vi.fn().mockResolvedValue([]),
}))
vi.mock('../services/taxYear.service', () => ({ getLockedTaxYears: vi.fn().mockResolvedValue(new Set()) }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const props = {
  organization: makeOrganization({ name: 'Test Org' }),
  user: makeUser(),
  userRole: 'Admin' as const,
  assetId: 'asset-1',
  onBack: vi.fn(),
  onEdit: vi.fn(),
  onSwitchOrganization: vi.fn(),
  onLogout: vi.fn(),
}

describe('AssetDetailScreen page header (#39, #182)', () => {
  it('goes Back to its item, named, from the header slot', async () => {
    vi.mocked(getAsset).mockResolvedValue({ id: 'asset-1', equipment_item_id: 'item-1', manufacturer_model: 'Shure SM58', category: 'Audio', status: 'Active' } as any)
    const onBackToItem = vi.fn()
    render(<AssetDetailScreen {...props} onBackToItem={onBackToItem} />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Shure SM58' })).toBeInTheDocument()
    fireEvent.click(getBackInHeaderSlot('Back to Shure SM58'))
    expect(onBackToItem).toHaveBeenCalledWith('item-1')
  })

  it('says whether it is a unit or a lot', async () => {
    vi.mocked(getAsset).mockResolvedValue({ id: 'asset-1', equipment_item_id: 'item-1', manufacturer_model: 'XLR Cable, 25 ft', category: 'Audio', status: 'Active', quantity: 20 } as any)
    render(<AssetDetailScreen {...props} />)
    expect(await screen.findByText('Lot of 20')).toBeInTheDocument()
  })

  // The record's own notes only: the item's notes stay on the item page.
  it('shows the record\'s own notes, not the item\'s', async () => {
    vi.mocked(getAsset).mockResolvedValue({
      id: 'asset-1', equipment_item_id: 'item-1', manufacturer_model: 'XLR Cable', category: 'Audio', status: 'Active', quantity: 20,
      description: 'Left spool, 50 ft', item_notes: 'Balanced, 3-pin',
    } as any)
    render(<AssetDetailScreen {...props} />)
    expect(await screen.findByText('Left spool, 50 ft')).toBeInTheDocument()
    expect(screen.queryByText('Balanced, 3-pin')).not.toBeInTheDocument()
    expect(screen.queryByText('Item notes')).not.toBeInTheDocument()
    expect(screen.getAllByText('Notes')).toHaveLength(1)
  })

  it('keeps Back in the same place when the asset fails to load', async () => {
    vi.mocked(getAsset).mockRejectedValue(new Error('Asset not found.'))
    render(<AssetDetailScreen {...props} />)
    expect(await screen.findByText('Asset not found.')).toBeInTheDocument()
    expect(getBackInHeaderSlot('Back to Items')).toBeInTheDocument()
  })
})

// #242 item 5: a Missing record can be brought back from its own page, as from the gig's list.
describe('AssetDetailScreen: Undo write-off (#242)', () => {
  const missing = { id: 'asset-1', equipment_item_id: 'item-1', manufacturer_model: 'Shure SM58', category: 'Audio', status: 'Missing', retired_on: '2026-10-09' }

  it('Admins and Managers can undo it here; the page reloads', async () => {
    vi.mocked(getAsset).mockResolvedValue(missing as any)
    render(<AssetDetailScreen {...props} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Undo write-off' }))
    await waitFor(() => expect(undoWriteOff).toHaveBeenCalledWith('asset-1'))
    await waitFor(() => expect(vi.mocked(getAsset).mock.calls.length).toBeGreaterThan(1))
  })

  it('pieces that merge back into their lot go to the item', async () => {
    vi.mocked(getAsset).mockResolvedValue(missing as any)
    vi.mocked(undoWriteOff).mockResolvedValueOnce('lot-1')
    const onBackToItem = vi.fn()
    render(<AssetDetailScreen {...props} onBackToItem={onBackToItem} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Undo write-off' }))
    await waitFor(() => expect(onBackToItem).toHaveBeenCalledWith('item-1'))
  })

  it('in a filed tax year it can\'t be undone, and says why', async () => {
    vi.mocked(getAsset).mockResolvedValue(missing as any)
    vi.mocked(getLockedTaxYears).mockResolvedValueOnce(new Set([2026]))
    render(<AssetDetailScreen {...props} />)
    expect(await screen.findByText(WRITE_OFF_LOCKED_MESSAGE)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Undo write-off' })).toBeDisabled()
  })

  it('Staff, and records that aren\'t Missing, have no Undo', async () => {
    vi.mocked(getAsset).mockResolvedValue(missing as any)
    const { unmount } = render(<AssetDetailScreen {...props} userRole="Staff" />)
    await screen.findByText('Shure SM58', { selector: 'h1' }).catch(() => screen.findAllByText('Shure SM58'))
    expect(screen.queryByRole('button', { name: 'Undo write-off' })).not.toBeInTheDocument()
    unmount()
    vi.mocked(getAsset).mockResolvedValue({ ...missing, status: 'Active', retired_on: null } as any)
    render(<AssetDetailScreen {...props} />)
    await screen.findAllByText('Shure SM58')
    expect(screen.queryByRole('button', { name: 'Undo write-off' })).not.toBeInTheDocument()
  })
})

// The button to dispose of pieces is on the edit screen now; Undo for a disposal stays on the record's page.
describe('AssetDetailScreen: dispose of or write off pieces', () => {
  const lot = { id: 'asset-1', equipment_item_id: 'item-1', manufacturer_model: 'XLR Cable, 25 ft', category: 'Audio', status: 'Active', quantity: 10, retired_on: null }

  it('the page header no longer carries the button; it is on the edit screen', async () => {
    vi.mocked(getAsset).mockResolvedValue(lot as any)
    render(<AssetDetailScreen {...props} />)
    await screen.findAllByText('XLR Cable, 25 ft')
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Dispose or write off' })).not.toBeInTheDocument()
  })

  it('a disposal made from here can be undone, with the disposal worded as one', async () => {
    vi.mocked(getAsset).mockResolvedValue({ ...lot, status: 'Disposed', retired_on: '2026-10-09', status_before_write_off: 'Active', quantity: 4 } as any)
    render(<AssetDetailScreen {...props} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Undo disposal' }))
    await waitFor(() => expect(undoWriteOff).toHaveBeenCalledWith('asset-1'))
    await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith('Disposal undone'))
  })

  it('a record disposed of some other way has no Undo here', async () => {
    vi.mocked(getAsset).mockResolvedValue({ ...lot, status: 'Disposed', retired_on: '2026-10-09', status_before_write_off: null } as any)
    render(<AssetDetailScreen {...props} />)
    await screen.findAllByText('XLR Cable, 25 ft')
    expect(screen.queryByRole('button', { name: 'Undo disposal' })).not.toBeInTheDocument()
  })

  it('a disposal in a filed tax year can\'t be undone, and says why', async () => {
    vi.mocked(getAsset).mockResolvedValue({ ...lot, status: 'Disposed', retired_on: '2026-10-09', status_before_write_off: 'Active' } as any)
    vi.mocked(getLockedTaxYears).mockResolvedValueOnce(new Set([2026]))
    render(<AssetDetailScreen {...props} />)
    expect(await screen.findByText(DISPOSAL_LOCKED_MESSAGE)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Undo disposal' })).toBeDisabled()
  })
})

// The equipment record page layout (#615): a Details card of every field, a Financial card of fixed rows; each fact once.
describe('AssetDetailScreen: the equipment record page layout (#615)', () => {
  const unit = {
    id: 'asset-1', equipment_item_id: 'item-1', manufacturer_model: 'Amp Model A', category: 'Audio', status: 'Active',
    tag_number: 'A-1', serial_number: 'SN-100', description: 'Rack mounted', quantity: 1,
    acquisition_date: '2026-03-05', vendor: 'Example Supply', item_price: 120, item_cost: 100, replacement_value: 150,
  }
  const card = (title: string) => screen.getByRole('heading', { name: title }).closest('[data-slot="card"]') as HTMLElement

  it('has a Details card and a Financial card', async () => {
    vi.mocked(getAsset).mockResolvedValue(unit as any)
    render(<AssetDetailScreen {...props} />)
    await screen.findByRole('heading', { name: 'Details' })
    const details = card('Details')
    for (const label of ['Manufacturer & model', 'Serial number', 'Inventory tag ID', 'Retired on', 'Notes']) expect(details).toHaveTextContent(label)
    expect(details).toHaveTextContent('SN-100')
    expect(details).toHaveTextContent('A-1')
    const financial = card('Financial')
    for (const label of ['Acquisition date', 'Vendor', 'Quantity', 'Item price', 'Item cost', 'Replacement value', 'Recovery period']) expect(financial).toHaveTextContent(label)
    expect(financial).toHaveTextContent('Example Supply')
    expect(financial).toHaveTextContent('$150.00')
    expect(screen.queryByRole('heading', { name: 'Asset Information' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Financial Information' })).not.toBeInTheDocument()
  })

  it('shows every Details field, an empty one as a dash, and the Financial rows as dashes too', async () => {
    vi.mocked(getAsset).mockResolvedValue({ id: 'asset-1', equipment_item_id: 'item-1', manufacturer_model: 'Amp Model A', category: 'Audio', status: 'Active' } as any)
    render(<AssetDetailScreen {...props} />)
    await screen.findByRole('heading', { name: 'Details' })
    const details = card('Details')
    for (const label of ['Serial number', 'Inventory tag ID', 'Retired on', 'Notes']) expect(details).toHaveTextContent(label)
    expect(within(details).getAllByText('—').length).toBeGreaterThanOrEqual(4)
    expect(within(card('Financial')).getAllByText('—').length).toBeGreaterThanOrEqual(5)
    expect(screen.queryByText('No notes.')).not.toBeInTheDocument()
  })

  it('says the tag ID and the status once each; the status is in the header', async () => {
    vi.mocked(getAsset).mockResolvedValue(unit as any)
    render(<AssetDetailScreen {...props} />)
    await screen.findByRole('heading', { name: 'Details' })
    expect(screen.getAllByText('A-1')).toHaveLength(1)
    expect(within(card('Details')).queryByText('Status')).not.toBeInTheDocument()
    expect(screen.getAllByText('Active')).toHaveLength(1)
  })

  it('puts the Details card on the wide left and Financial on the right, as the item page does', async () => {
    vi.mocked(getAsset).mockResolvedValue(unit as any)
    render(<AssetDetailScreen {...props} />)
    await screen.findByRole('heading', { name: 'Details' })
    expect(card('Details').closest('.lg\\:col-span-2')).not.toBeNull()
    expect(card('Financial').closest('.lg\\:col-span-2')).toBeNull()
  })
})
