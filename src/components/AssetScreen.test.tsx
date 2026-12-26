import type { ReactElement } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { toast } from 'sonner'
import { render as rtlRender, screen, fireEvent, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import AssetScreen from './AssetScreen'
import { makeUser, makeOrganization } from '../test/factories'
import { getBackInHeaderSlot } from '../test/pageFrame'

// AssetScreen now uses TanStack Query — renders need a QueryClientProvider.
function render(ui: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return rtlRender(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>)
}

const k12Item = {
  id: 'item-k12', organization_id: 'org-1', manufacturer_model: 'QSC K12.2', category: 'Audio',
  type: 'Speaker, Powered, Full-Range', description: null, insurance_class: 'Class B', records: [],
}
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }))
const otherItem = {
  id: 'item-sub', organization_id: 'org-1', manufacturer_model: 'QSC KS118', category: 'Audio',
  type: 'Subwoofer', description: null, insurance_class: 'Class B', records: [],
}
vi.mock('../services/equipmentItem.service', () => ({
  getItem: vi.fn(() => Promise.resolve(k12Item)),
  getItems: vi.fn(() => Promise.resolve([k12Item, otherItem])),
  moveEquipmentToItem: vi.fn().mockResolvedValue(undefined),
  findOrCreateEquipmentItem: vi.fn().mockResolvedValue('item-new'),
  deleteEquipmentItem: vi.fn().mockResolvedValue(undefined),
}))

// Mock all dependencies
vi.mock('../services/asset.service', () => ({
  getAsset: vi.fn().mockResolvedValue({}),
  createAsset: vi.fn().mockResolvedValue({ id: 'new-1', equipment_item_id: 'item-k12' }),
  createAssets: vi.fn().mockResolvedValue([{ id: 'new-1', equipment_item_id: 'item-k12' }]),
  updateAsset: vi.fn(),
  getAssetStatusHistory: vi.fn().mockResolvedValue([]),
  getAssetInventoryTracking: vi.fn().mockResolvedValue([]),
  getAssetDepreciatedDate: vi.fn().mockResolvedValue(null),
}))

vi.mock('../utils/hooks/useFormWithChanges', () => ({
  useFormWithChanges: vi.fn(() => ({
    hasChanges: false,
    changedFields: {},
    updateChangedFields: vi.fn(),
    markAsSaved: vi.fn(),
  })),
}))

vi.mock('../services/writeOff.service', () => ({
  disposePieces: vi.fn().mockResolvedValue('piece-1'),
  writeOffPieces: vi.fn().mockResolvedValue('piece-2'),
  previewDisposeKitChanges: vi.fn().mockResolvedValue([]),
}))

vi.mock('../utils/hooks/useAutocompleteSuggestions', () => ({
  useAutocompleteSuggestions: vi.fn(() => ({
    suggestions: [],
    isLoading: false,
    error: null,
  })),
}))

vi.mock('../services/purchaseCategory.service', () => ({
  getEquipmentCategories: vi.fn().mockResolvedValue(['Audio', 'Lighting']),
  getEquipmentCategoryPeriods: vi.fn().mockResolvedValue({}),
  getTypeUsage: vi.fn().mockResolvedValue([]),
}))

vi.mock('../contexts/NavigationContext', () => ({
  useNavigation: vi.fn(() => ({
    navigateToGigs: vi.fn(),
    navigateToAssets: vi.fn(),
    navigateToKits: vi.fn(),
    navigateToTeam: vi.fn(),
    navigateToDashboard: vi.fn(),
  })),
}))

const mockProps = {
  organization: makeOrganization({ name: 'Test Org' }),
  user: makeUser(),
  userRole: 'Admin' as const,
  onCancel: vi.fn(),
  onViewAsset: vi.fn(),
  onAssetCreated: vi.fn(),
  onAssetUpdated: vi.fn(),
  onSwitchOrganization: vi.fn(),
  onLogout: vi.fn(),
}

describe('AssetScreen', () => {
  beforeEach(() => vi.clearAllMocks())

  it('is Add Item when opened from Equipment, with Back to Items in the header slot (#39, #183)', () => {
    const onCancel = vi.fn()
    render(<AssetScreen {...mockProps} onCancel={onCancel} />)
    expect(screen.getByRole('heading', { level: 1, name: 'Add Item' })).toBeInTheDocument()
    fireEvent.click(getBackInHeaderSlot('Back to Items'))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('renders in edit mode without throwing errors', () => {
    expect(() => {
      render(<AssetScreen {...mockProps} assetId="test-id" />)
    }).not.toThrow()
  })

  it('editing a unit: switching it to Lot asks first, because its serial and tag go', async () => {
    const svc = await import('../services/asset.service')
    vi.mocked(svc.getAsset).mockResolvedValue({
      id: 'u1', organization_id: 'org-1', equipment_item_id: 'item-k12', manufacturer_model: 'QSC K12.2', category: 'Audio',
      serial_number: 'S1', tag_number: 'T1', quantity: 1, status: 'Active', acquisition_date: '2026-03-01',
    } as any)
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const ue = userEvent.setup()
    render(<AssetScreen {...mockProps} assetId="u1" />)
    expect(await screen.findByDisplayValue('S1')).toBeInTheDocument()
    await ue.click(screen.getByRole('radio', { name: /Lot/ }))
    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/serial number and tag/))
    expect(screen.getByRole('radio', { name: /Unit/ })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByDisplayValue('S1')).toBeInTheDocument()
    confirm.mockRestore()
    vi.mocked(svc.getAsset).mockResolvedValue({} as any)
  })

  // #516: Change item on a saved unit or lot moves it with the database function (which checks the
  // organization and a filed year), not by writing the item's fields into the record.
  it('editing a unit: Change item moves it through the move function, then saves the rest', async () => {
    const svc = await import('../services/asset.service')
    const items = await import('../services/equipmentItem.service')
    vi.mocked(svc.getAsset).mockResolvedValue({
      id: 'u1', organization_id: 'org-1', equipment_item_id: 'item-k12', manufacturer_model: 'QSC K12.2', category: 'Audio',
      serial_number: 'S1', tag_number: 'T1', quantity: 1, status: 'Active', acquisition_date: '2026-03-01',
    } as any)
    vi.mocked(svc.updateAsset).mockResolvedValue({} as any)
    const ue = userEvent.setup()
    render(<AssetScreen {...mockProps} assetId="u1" />)
    expect(await screen.findByDisplayValue('S1')).toBeInTheDocument()
    await ue.click(await screen.findByRole('button', { name: 'Change item' }))
    await ue.click(await screen.findByRole('radio', { name: /An item we already have/ }))
    await ue.selectOptions(await screen.findByLabelText('Item'), 'item-sub')
    await ue.click(screen.getByRole('button', { name: 'Update Unit' }))
    await waitFor(() => expect(items.moveEquipmentToItem).toHaveBeenCalledWith('u1', 'item-sub'))
    await waitFor(() => expect(svc.updateAsset).toHaveBeenCalled())
    const data = vi.mocked(svc.updateAsset).mock.calls.at(-1)![1] as Record<string, unknown>
    expect(data).not.toHaveProperty('equipment_item_id')
    expect(data).not.toHaveProperty('manufacturer_model')
    expect(data).not.toHaveProperty('category')
    vi.mocked(svc.getAsset).mockResolvedValue({} as any)
  })

  // #523: a record's own notes tell lots apart; a move never replaces them with the item's description.
  it('editing a lot: Change item keeps the record\'s own description', async () => {
    const svc = await import('../services/asset.service')
    const items = await import('../services/equipmentItem.service')
    vi.mocked(items.getItems).mockResolvedValue([k12Item, { ...otherItem, description: 'The item\'s own description' }] as never)
    vi.mocked(svc.getAsset).mockResolvedValue({
      id: 'u1', organization_id: 'org-1', equipment_item_id: 'item-k12', manufacturer_model: 'QSC K12.2', category: 'Audio',
      description: 'Red tape lot', serial_number: 'S1', tag_number: 'T1', quantity: 1, status: 'Active', acquisition_date: '2026-03-01',
    } as any)
    vi.mocked(svc.updateAsset).mockClear().mockResolvedValue({} as any)
    const ue = userEvent.setup()
    render(<AssetScreen {...mockProps} assetId="u1" />)
    expect(await screen.findByDisplayValue('S1')).toBeInTheDocument()
    await ue.click(await screen.findByRole('button', { name: 'Change item' }))
    await ue.click(await screen.findByRole('radio', { name: /An item we already have/ }))
    await ue.selectOptions(await screen.findByLabelText('Item'), 'item-sub')
    await ue.click(screen.getByRole('button', { name: 'Update Unit' }))
    await waitFor(() => expect(items.moveEquipmentToItem).toHaveBeenCalledWith('u1', 'item-sub'))
    await waitFor(() => expect(svc.updateAsset).toHaveBeenCalled())
    const data = vi.mocked(svc.updateAsset).mock.calls.at(-1)![1] as Record<string, unknown>
    expect(data.description ?? 'Red tape lot').toBe('Red tape lot')
    vi.mocked(items.getItems).mockResolvedValue([k12Item, otherItem] as never)
    vi.mocked(svc.getAsset).mockResolvedValue({} as any)
  })

  // Per-lot notes: the record's own notes are editable on the unit/lot form and save to the record.
  it('editing a lot: its own Notes show, can be changed, and save to the record', async () => {
    const svc = await import('../services/asset.service')
    vi.mocked(svc.getAsset).mockResolvedValue({
      id: 'l1', organization_id: 'org-1', equipment_item_id: 'item-k12', manufacturer_model: 'QSC K12.2', category: 'Audio',
      description: 'Left spool', item_notes: 'Item notes', quantity: 4, status: 'Active', acquisition_date: '2026-03-01',
    } as any)
    vi.mocked(svc.updateAsset).mockClear().mockResolvedValue({} as any)
    const ue = userEvent.setup()
    render(<AssetScreen {...mockProps} assetId="l1" />)
    const notes = await screen.findByLabelText('Notes')
    expect(notes).toHaveValue('Left spool')
    await ue.clear(notes)
    await ue.type(notes, 'Right spool')
    await ue.click(screen.getByRole('button', { name: 'Update Lot' }))
    await waitFor(() => expect(svc.updateAsset).toHaveBeenCalled())
    const data = vi.mocked(svc.updateAsset).mock.calls.at(-1)![1] as Record<string, unknown>
    expect(data.description).toBe('Right spool')
    expect(data).not.toHaveProperty('item_notes')
    vi.mocked(svc.getAsset).mockResolvedValue({} as any)
  })

  // The record has no category, name, type or insurance class of its own (#529): a save never writes them,
  // whatever the form carried (the PATCH was refused by the database: no such column).
  describe.each([
    ['a unit with no type or insurance class', { type: null, insurance_class: null }],
    ['a unit whose item has them', { type: 'Speaker, Powered, Full-Range', insurance_class: 'Class B' }],
  ])('saving %s', (_label, itemFields) => {
    const FORBIDDEN = ['category', 'manufacturer_model', 'type', 'insurance_class']
    const unit = {
      id: 'u1', organization_id: 'org-1', equipment_item_id: 'item-k12', manufacturer_model: 'QSC K12.2', category: 'Audio',
      serial_number: 'S1', tag_number: 'T1', quantity: 1, status: 'Active', acquisition_date: '2026-03-01',
      description: 'Left spool', item_notes: 'Item notes', ...itemFields,
    }
    it('sends only the record\'s own fields when its Notes change', async () => {
      const svc = await import('../services/asset.service')
      vi.mocked(svc.getAsset).mockResolvedValue(unit as any)
      vi.mocked(svc.updateAsset).mockClear().mockResolvedValue({} as any)
      const ue = userEvent.setup()
      render(<AssetScreen {...mockProps} assetId="u1" />)
      const notes = await screen.findByLabelText('Notes')
      await ue.clear(notes)
      await ue.type(notes, 'Right spool')
      await ue.click(screen.getByRole('button', { name: 'Update Unit' }))
      await waitFor(() => expect(svc.updateAsset).toHaveBeenCalled())
      const data = vi.mocked(svc.updateAsset).mock.calls.at(-1)![1] as Record<string, unknown>
      expect(data.description).toBe('Right spool')
      for (const f of [...FORBIDDEN, 'item_notes']) expect(data).not.toHaveProperty(f)
      vi.mocked(svc.getAsset).mockResolvedValue({} as any)
    })

    it('sends none of them when nothing else changed either (a save with no edits)', async () => {
      const svc = await import('../services/asset.service')
      vi.mocked(svc.getAsset).mockResolvedValue(unit as any)
      vi.mocked(svc.updateAsset).mockClear().mockResolvedValue({} as any)
      const ue = userEvent.setup()
      render(<AssetScreen {...mockProps} assetId="u1" />)
      const price = await screen.findByLabelText(/Item Price/i)
      await ue.clear(price)
      await ue.type(price, '123')
      await ue.click(screen.getByRole('button', { name: 'Update Unit' }))
      await waitFor(() => expect(svc.updateAsset).toHaveBeenCalled())
      const data = vi.mocked(svc.updateAsset).mock.calls.at(-1)![1] as Record<string, unknown>
      for (const f of [...FORBIDDEN, 'item_notes']) expect(data).not.toHaveProperty(f)
      vi.mocked(svc.getAsset).mockResolvedValue({} as any)
    })
  })

  it('editing a unit: a refused move shows why and saves nothing else', async () => {
    const svc = await import('../services/asset.service')
    const items = await import('../services/equipmentItem.service')
    vi.mocked(svc.getAsset).mockResolvedValue({
      id: 'u1', organization_id: 'org-1', equipment_item_id: 'item-k12', manufacturer_model: 'QSC K12.2', category: 'Audio',
      serial_number: 'S1', tag_number: 'T1', quantity: 1, status: 'Active', acquisition_date: '2026-03-01',
    } as any)
    vi.mocked(svc.updateAsset).mockClear()
    vi.mocked(items.moveEquipmentToItem).mockRejectedValueOnce(new Error('This equipment is depreciated in the filed 2025 tax year, so it can\'t move to an item in another category.'))
    const ue = userEvent.setup()
    render(<AssetScreen {...mockProps} assetId="u1" />)
    expect(await screen.findByDisplayValue('S1')).toBeInTheDocument()
    await ue.click(await screen.findByRole('button', { name: 'Change item' }))
    await ue.click(await screen.findByRole('radio', { name: /An item we already have/ }))
    await ue.selectOptions(await screen.findByLabelText('Item'), 'item-sub')
    await ue.click(screen.getByRole('button', { name: 'Update Unit' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/filed 2025 tax year/)))
    expect(svc.updateAsset).not.toHaveBeenCalled()
    vi.mocked(svc.getAsset).mockResolvedValue({} as any)
  })

  it('a written-off record\'s status can\'t be changed by hand: it says where to undo (#185)', async () => {
    const svc = await import('../services/asset.service')
    vi.mocked(svc.getAsset).mockResolvedValue({
      id: 'u1', organization_id: 'org-1', equipment_item_id: 'item-k12', manufacturer_model: 'QSC K12.2', category: 'Audio',
      serial_number: 'S1', tag_number: 'T1', quantity: 1, status: 'Missing', retired_on: '2026-10-09', acquisition_date: '2026-03-01',
    } as any)
    render(<AssetScreen {...mockProps} assetId="u1" />)
    expect((await screen.findAllByText(/Written off as missing/)).length).toBeGreaterThan(0)
    expect(screen.getByRole('combobox', { name: 'Status' })).toBeDisabled()
    vi.mocked(svc.getAsset).mockResolvedValue({} as any)
  })

  // #185 PR 2: equipment status changes take Staff or above.
  it('a Viewer sees the status but can\'t change it', async () => {
    const svc = await import('../services/asset.service')
    vi.mocked(svc.getAsset).mockResolvedValue({
      id: 'u1', organization_id: 'org-1', equipment_item_id: 'item-k12', manufacturer_model: 'QSC K12.2', category: 'Audio',
      serial_number: 'S1', tag_number: 'T1', quantity: 1, status: 'Active', acquisition_date: '2026-03-01',
    } as any)
    render(<AssetScreen {...mockProps} userRole="Viewer" assetId="u1" />)
    expect(await screen.findByRole('combobox', { name: 'Status' })).toBeDisabled()
    expect(screen.getByText('Equipment status changes take Staff or above.')).toBeInTheDocument()
    vi.mocked(svc.getAsset).mockResolvedValue({} as any)
  })

  it('Staff can change the status', async () => {
    const svc = await import('../services/asset.service')
    vi.mocked(svc.getAsset).mockResolvedValue({
      id: 'u1', organization_id: 'org-1', equipment_item_id: 'item-k12', manufacturer_model: 'QSC K12.2', category: 'Audio',
      serial_number: 'S1', tag_number: 'T1', quantity: 1, status: 'Active', acquisition_date: '2026-03-01',
    } as any)
    render(<AssetScreen {...mockProps} userRole="Staff" assetId="u1" />)
    expect(await screen.findByRole('combobox', { name: 'Status' })).toBeEnabled()
    vi.mocked(svc.getAsset).mockResolvedValue({} as any)
  })

  describe('a written-off (Missing) record (#242)', () => {
    const missing = {
      id: 'u1', organization_id: 'org-1', equipment_item_id: 'item-k12', manufacturer_model: 'QSC K12.2', category: 'Audio',
      serial_number: 'S1', tag_number: 'T1', quantity: 1, status: 'Missing', retired_on: '2026-10-09', acquisition_date: '2026-03-01',
      item_price: 500, item_cost: 400, replacement_value: 900, liquidation_amt: null,
    }
    const loadMissing = async () => {
      const svc = await import('../services/asset.service')
      vi.mocked(svc.getAsset).mockResolvedValue(missing as any)
      vi.mocked(svc.updateAsset).mockResolvedValue({ id: 'u1' } as any)
      render(<AssetScreen {...mockProps} assetId="u1" />)
      expect(await screen.findByDisplayValue('S1')).toBeInTheDocument()
      return svc
    }
    const restore = async () => {
      const svc = await import('../services/asset.service')
      vi.mocked(svc.getAsset).mockResolvedValue({} as any)
    }

    it('locks Retired On and the disposal amount like Status, with the note pointing to Undo', async () => {
      await loadMissing()
      expect(screen.getByRole('combobox', { name: 'Status' })).toBeDisabled()
      expect(screen.getByLabelText('Retired On')).toBeDisabled()
      expect(screen.getByLabelText(/Disposal or Salvage Amount/)).toBeDisabled()
      expect(screen.getAllByText(/Undo write-off on this equipment's page, or Undo in the gig's Not returned list/).length).toBeGreaterThanOrEqual(3)
      await restore()
    })

    it('a disposal amount does not flip a Missing record to Disposed', async () => {
      await loadMissing()
      // The field is disabled; force the change event to prove the handler is guarded too.
      fireEvent.change(screen.getByLabelText(/Disposal or Salvage Amount/), { target: { value: '50' } })
      expect(screen.queryByText(/marked as disposed/)).not.toBeInTheDocument()
      expect(screen.getByRole('combobox', { name: 'Status' })).toHaveTextContent('Missing')
      await restore()
    })

    it('the save payload never changes status, retired_on or liquidation_amt', async () => {
      const ue = userEvent.setup()
      const svc = await loadMissing()
      fireEvent.change(screen.getByLabelText(/Disposal or Salvage Amount/), { target: { value: '50' } })
      fireEvent.change(screen.getByLabelText('Retired On'), { target: { value: '2025-01-01' } })
      const price = document.getElementById('item_price') as HTMLElement
      await ue.clear(price)
      await ue.type(price, '600')
      await ue.click(screen.getByRole('button', { name: /Update Unit/ }))
      await waitFor(() => expect(svc.updateAsset).toHaveBeenCalled())
      const payload = vi.mocked(svc.updateAsset).mock.calls[0][1] as Record<string, unknown>
      expect(payload).toHaveProperty('item_price', 600)
      for (const f of ['status', 'retired_on', 'liquidation_amt']) expect(payload, f).not.toHaveProperty(f)
      await restore()
    })

    it('a record that is not Missing still flips to Disposed when a disposal amount is typed', async () => {
      const ue = userEvent.setup()
      const svc = await import('../services/asset.service')
      vi.mocked(svc.getAsset).mockResolvedValue({ ...missing, status: 'Active', retired_on: null } as any)
      render(<AssetScreen {...mockProps} assetId="u1" />)
      expect(await screen.findByDisplayValue('S1')).toBeInTheDocument()
      expect(screen.getByLabelText('Retired On')).toBeEnabled()
      await ue.type(screen.getByLabelText(/Disposal or Salvage Amount/), '50')
      expect(screen.getByRole('combobox', { name: 'Status' })).toHaveTextContent('Disposed')
      await restore()
    })
  })

  it('clearing a money field on a unit saves null, not nothing (#226)', async () => {
    const svc = await import('../services/asset.service')
    vi.mocked(svc.getAsset).mockResolvedValue({
      id: 'u1', organization_id: 'org-1', equipment_item_id: 'item-k12', manufacturer_model: 'QSC K12.2', category: 'Audio',
      serial_number: 'S1', tag_number: 'T1', quantity: 1, status: 'Disposed', acquisition_date: '2026-03-01',
      item_price: 500, item_cost: 400, replacement_value: 900, liquidation_amt: 150,
    } as any)
    vi.mocked(svc.updateAsset).mockResolvedValue({ id: 'u1' } as any)
    const ue = userEvent.setup()
    render(<AssetScreen {...mockProps} assetId="u1" />)
    expect(await screen.findByDisplayValue('S1')).toBeInTheDocument()
    for (const id of ['item_price', 'item_cost', 'liquidation_amt']) {
      await ue.clear(document.getElementById(id) as HTMLElement)
    }
    await ue.clear(screen.getByLabelText('Replacement Value'))
    await ue.click(screen.getByRole('button', { name: /Update Unit/ }))
    await waitFor(() => expect(svc.updateAsset).toHaveBeenCalled())
    const payload = vi.mocked(svc.updateAsset).mock.calls[0][1] as Record<string, unknown>
    for (const f of ['item_price', 'item_cost', 'replacement_value', 'liquidation_amt']) {
      expect(payload, f).toHaveProperty(f, null)
    }
    vi.mocked(svc.getAsset).mockResolvedValue({} as any)
  })

  describe('Add Item (#183)', () => {
    it('a new item takes its insurance class and description in What it is, and has no Lifecycle', () => {
      render(<AssetScreen {...mockProps} />)
      const whatItIs = screen.getByRole('region', { name: 'What it is' })
      expect(within(whatItIs).getByLabelText('Insurance Class')).toBeInTheDocument()
      expect(within(whatItIs).getByLabelText('Item notes')).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: 'Lifecycle' })).not.toBeInTheDocument()
      expect(screen.queryByLabelText('Status')).not.toBeInTheDocument()
    })

    it('adds a new item with 3 units in one form: one record per serial/tag row', async () => {
      const ue = userEvent.setup()
      const { createAssets } = await import('../services/asset.service')
      const onBackToItem = vi.fn()
      render(<AssetScreen {...mockProps} onBackToItem={onBackToItem} />)
      await ue.type(screen.getByLabelText(/Manufacturer and Model/), 'Shure ULXD2/SM58')
      await ue.selectOptions(screen.getByLabelText(/^Category/), 'Audio')
      await ue.type(screen.getByLabelText('Insurance Class'), 'Class B')
      const qty = screen.getByLabelText('Quantity')
      await ue.clear(qty)
      await ue.type(qty, '3')
      await ue.type(screen.getByLabelText('Serial number, unit 1'), 'SN1')
      await ue.type(screen.getByLabelText('Inventory tag, unit 2'), 'DSL-0152')
      await ue.type(screen.getByLabelText('Serial number, unit 3'), 'SN3')
      await ue.type(screen.getByLabelText('Replacement Value'), '1099')
      fireEvent.change(screen.getByLabelText(/Acquisition Date/), { target: { value: '2026-10-02' } })
      await ue.click(screen.getByRole('button', { name: 'Add Item and 3 Units' }))

      await waitFor(() => expect(createAssets).toHaveBeenCalledTimes(1))
      const records = vi.mocked(createAssets).mock.calls[0][0] as any[]
      expect(records.map((r) => [r.serial_number, r.tag_number, r.quantity])).toEqual([['SN1', null, 1], [null, 'DSL-0152', 1], ['SN3', null, 1]])
      // The new item is found or made first; the records name it by id and carry none of its fields (#529).
      const { findOrCreateEquipmentItem } = await import('../services/equipmentItem.service')
      expect(findOrCreateEquipmentItem).toHaveBeenCalledWith('org-1', expect.objectContaining({
        manufacturer_model: 'Shure ULXD2/SM58', category: 'Audio', insurance_class: 'Class B',
      }))
      expect(records.every((r) => r.equipment_item_id === 'item-new' && r.replacement_value === 1099 && r.acquisition_date === '2026-10-02')).toBe(true)
      for (const key of ['manufacturer_model', 'category', 'type', 'insurance_class']) expect(records[0]).not.toHaveProperty(key)
      expect(records[0].description).toBeNull() // the record's own Notes, empty here
      expect(onBackToItem).toHaveBeenCalledWith('item-k12')
    })

    it('won’t save a unit with neither a serial nor a tag', async () => {
      const ue = userEvent.setup()
      const { createAssets } = await import('../services/asset.service')
      render(<AssetScreen {...mockProps} itemId="item-k12" />)
      await screen.findByText('Audio · Speaker, Powered, Full-Range · Class B')
      const qty = screen.getByLabelText('Quantity')
      await ue.clear(qty)
      await ue.type(qty, '2')
      await ue.type(screen.getByLabelText('Inventory tag, unit 1'), 'DSL-0107')
      fireEvent.change(screen.getByLabelText(/Acquisition Date/), { target: { value: '2025-05-02' } })
      await ue.click(screen.getByRole('button', { name: 'Add 2 Units' }))
      expect(screen.getAllByText('Unit 2 needs a serial number or a tag (either will do).').length).toBeGreaterThan(0)
      expect(createAssets).not.toHaveBeenCalled()
    })
  })

  describe('Add unit or lot (#182, #183)', () => {
    it('adds to an item: shows what it is, and Back goes to the item', async () => {
      const onBackToItem = vi.fn()
      render(<AssetScreen {...mockProps} itemId="item-k12" onBackToItem={onBackToItem} />)
      expect(screen.getByRole('heading', { level: 1, name: 'Add unit or lot' })).toBeInTheDocument()
      expect(await screen.findByText('Audio · Speaker, Powered, Full-Range · Class B')).toBeInTheDocument()
      fireEvent.click(getBackInHeaderSlot('Back to QSC K12.2'))
      expect(onBackToItem).toHaveBeenCalledWith('item-k12')
    })

    it('adds a unit of the item, named by the item', async () => {
      const ue = userEvent.setup()
      const { createAssets } = await import('../services/asset.service')
      render(<AssetScreen {...mockProps} itemId="item-k12" />)
      await screen.findByText('Audio · Speaker, Powered, Full-Range · Class B')
      await ue.type(screen.getByLabelText('Inventory tag'), 'DSL-0107')
      fireEvent.change(screen.getByLabelText(/Acquisition Date/), { target: { value: '2025-05-02' } })
      await ue.click(screen.getByRole('button', { name: 'Add Unit' }))
      await waitFor(() => expect(createAssets).toHaveBeenCalledWith([expect.objectContaining({
        equipment_item_id: 'item-k12', tag_number: 'DSL-0107', quantity: 1,
      })]))
      // The item's fields live on the item (#529): the new unit names the item and nothing else of it.
      const sent = vi.mocked(createAssets).mock.calls.at(-1)![0][0] as Record<string, unknown>
      for (const key of ['manufacturer_model', 'category', 'type', 'insurance_class']) expect(sent).not.toHaveProperty(key)
      expect(sent.description).toBeNull() // the record's own Notes, empty here
    })

    it('a lot added with Notes saves them on the record', async () => {
      const ue = userEvent.setup()
      const { createAssets } = await import('../services/asset.service')
      vi.mocked(createAssets).mockClear()
      render(<AssetScreen {...mockProps} itemId="item-k12" />)
      await screen.findByText('Audio · Speaker, Powered, Full-Range · Class B')
      await ue.click(screen.getByRole('radio', { name: /Lot/ }))
      await ue.type(screen.getByLabelText('Notes'), 'Red tape lot')
      fireEvent.change(screen.getByLabelText(/Acquisition Date/), { target: { value: '2025-05-02' } })
      await ue.click(screen.getByRole('button', { name: 'Add Lot' }))
      await waitFor(() => expect(createAssets).toHaveBeenCalledWith([expect.objectContaining({ description: 'Red tape lot' })]))
    })

    it('a lot added with Notes saves them on the record', async () => {
      const ue = userEvent.setup()
      const { createAssets } = await import('../services/asset.service')
      vi.mocked(createAssets).mockClear()
      render(<AssetScreen {...mockProps} itemId="item-k12" />)
      await screen.findByText('Audio · Speaker, Powered, Full-Range · Class B')
      await ue.click(screen.getByRole('radio', { name: /Lot/ }))
      await ue.type(screen.getByLabelText('Notes'), 'Red tape lot')
      fireEvent.change(screen.getByLabelText(/Acquisition Date/), { target: { value: '2025-05-02' } })
      await ue.click(screen.getByRole('button', { name: 'Add Lot' }))
      await waitFor(() => expect(createAssets).toHaveBeenCalledWith([expect.objectContaining({ description: 'Red tape lot' })]))
    })

    it('a lot is one record of its quantity, with no serial or tag', async () => {
      const ue = userEvent.setup()
      const { createAssets } = await import('../services/asset.service')
      render(<AssetScreen {...mockProps} itemId="item-k12" />)
      await screen.findByText('Audio · Speaker, Powered, Full-Range · Class B')
      await ue.click(screen.getByRole('radio', { name: /Lot/ }))
      expect(screen.getByLabelText('Serial Number')).toBeDisabled()
      const qty = screen.getByLabelText('Quantity')
      await ue.clear(qty)
      await ue.type(qty, '10')
      fireEvent.change(screen.getByLabelText(/Acquisition Date/), { target: { value: '2025-05-02' } })
      await ue.click(screen.getByRole('button', { name: 'Add Lot' }))
      await waitFor(() => expect(createAssets).toHaveBeenCalledWith([expect.objectContaining({
        quantity: 10, serial_number: null, tag_number: null,
      })]))
    })

    it('picks an existing item when none is given', async () => {
      const ue = userEvent.setup()
      render(<AssetScreen {...mockProps} />)
      await ue.click(screen.getByRole('radio', { name: /An item we already have/ }))
      await ue.selectOptions(await screen.findByLabelText('Item'), 'item-k12')
      expect(screen.getByRole('button', { name: 'Add Unit' })).toBeInTheDocument()
    })
  })
})

// #549: after Change item, offer to delete the item the record left if nothing is left in it.
describe('AssetScreen: the item left empty by Change item (#549)', () => {
  const asset = {
    id: 'u1', organization_id: 'org-1', equipment_item_id: 'item-k12', manufacturer_model: 'QSC K12.2', category: 'Audio',
    serial_number: 'S1', tag_number: 'T1', quantity: 1, status: 'Active', acquisition_date: '2026-03-01',
  }
  // item-k12 is what the unit leaves; `left` is what is still in it afterwards.
  async function setup(left: unknown[] = []) {
    const svc = await import('../services/asset.service')
    const items = await import('../services/equipmentItem.service')
    vi.mocked(svc.getAsset).mockResolvedValue(asset as any)
    vi.mocked(svc.updateAsset).mockResolvedValue({} as any)
    vi.mocked(items.getItem).mockImplementation(((id: string) =>
      Promise.resolve(id === 'item-k12' ? { ...k12Item, records: left } : { ...otherItem, records: [{ id: 'u1' }] })) as never)
    vi.mocked(items.moveEquipmentToItem).mockClear()
    vi.mocked(items.deleteEquipmentItem).mockClear().mockResolvedValue(undefined)
    mockProps.onAssetUpdated.mockClear()
    return { items, svc }
  }
  async function moveTo(ue: ReturnType<typeof userEvent.setup>) {
    expect(await screen.findByDisplayValue('S1')).toBeInTheDocument()
    await ue.click(await screen.findByRole('button', { name: 'Change item' }))
    await ue.click(await screen.findByRole('radio', { name: /An item we already have/ }))
    await ue.selectOptions(await screen.findByLabelText('Item'), 'item-sub')
    await ue.click(screen.getByRole('button', { name: 'Update Unit' }))
  }
  const restore = async () => {
    const svc = await import('../services/asset.service')
    const items = await import('../services/equipmentItem.service')
    vi.mocked(svc.getAsset).mockResolvedValue({} as any)
    vi.mocked(items.getItem).mockResolvedValue(k12Item as never)
  }

  it('offers to delete the item it left when that item is now empty', async () => {
    const { items } = await setup([])
    const ue = userEvent.setup()
    render(<AssetScreen {...mockProps} assetId="u1" />)
    await moveTo(ue)
    expect(await screen.findByText('QSC K12.2 has no units or lots left. Delete this item?')).toBeInTheDocument()
    expect(items.deleteEquipmentItem).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Keep it' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete item' })).toBeInTheDocument()
    await restore()
  })

  it('Delete item deletes only that item, then carries on', async () => {
    const { items } = await setup([])
    const ue = userEvent.setup()
    render(<AssetScreen {...mockProps} assetId="u1" />)
    await moveTo(ue)
    await ue.click(await screen.findByRole('button', { name: 'Delete item' }))
    await waitFor(() => expect(items.deleteEquipmentItem).toHaveBeenCalledWith('item-k12'))
    expect(items.deleteEquipmentItem).toHaveBeenCalledTimes(1)
    expect(toast.success).toHaveBeenCalledWith('Item deleted')
    await waitFor(() => expect(mockProps.onAssetUpdated).toHaveBeenCalled())
    await restore()
  })

  it('Keep it deletes nothing and carries on', async () => {
    const { items } = await setup([])
    const ue = userEvent.setup()
    render(<AssetScreen {...mockProps} assetId="u1" />)
    await moveTo(ue)
    await ue.click(await screen.findByRole('button', { name: 'Keep it' }))
    await waitFor(() => expect(mockProps.onAssetUpdated).toHaveBeenCalled())
    expect(items.deleteEquipmentItem).not.toHaveBeenCalled()
    await restore()
  })

  it('shows why a refused delete was refused, and the move stays done', async () => {
    const { items } = await setup([])
    vi.mocked(items.deleteEquipmentItem).mockRejectedValue(new Error('A kit uses this item'))
    const ue = userEvent.setup()
    render(<AssetScreen {...mockProps} assetId="u1" />)
    await moveTo(ue)
    await ue.click(await screen.findByRole('button', { name: 'Delete item' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('A kit uses this item'))
    expect(items.moveEquipmentToItem).toHaveBeenCalledWith('u1', 'item-sub')
    await waitFor(() => expect(mockProps.onAssetUpdated).toHaveBeenCalled())
    await restore()
  })

  it('offers nothing while the item it left still has units or lots', async () => {
    const { items } = await setup([{ id: 'u2' }])
    const ue = userEvent.setup()
    render(<AssetScreen {...mockProps} assetId="u1" />)
    await moveTo(ue)
    await waitFor(() => expect(mockProps.onAssetUpdated).toHaveBeenCalled())
    expect(screen.queryByText(/has no units or lots left/)).not.toBeInTheDocument()
    expect(items.deleteEquipmentItem).not.toHaveBeenCalled()
    await restore()
  })

  it('offers nothing when the item was not changed', async () => {
    const { items } = await setup([])
    const ue = userEvent.setup()
    render(<AssetScreen {...mockProps} assetId="u1" />)
    expect(await screen.findByDisplayValue('S1')).toBeInTheDocument()
    await ue.type(screen.getByLabelText('Notes'), 'x')
    await ue.click(await screen.findByRole('button', { name: 'Update Unit' }))
    await waitFor(() => expect(mockProps.onAssetUpdated).toHaveBeenCalled())
    expect(screen.queryByText(/has no units or lots left/)).not.toBeInTheDocument()
    expect(items.moveEquipmentToItem).not.toHaveBeenCalled()
    await restore()
  })
})

// Dispose of or write off pieces lives in the edit screen's Lifecycle section (not the detail page header),
// and Cancel goes where Save goes: the item, else the record's own page.
describe('AssetScreen: Dispose or write off, and Cancel', () => {
  beforeEach(() => vi.clearAllMocks())
  const lot = {
    id: 'u1', organization_id: 'org-1', equipment_item_id: 'item-k12', manufacturer_model: 'QSC K12.2', category: 'Audio',
    serial_number: null, tag_number: null, quantity: 10, status: 'Active', retired_on: null, acquisition_date: '2026-03-01',
  }
  const lifecycle = () => document.getElementById('section-lifecycle')!.closest('section') as HTMLElement
  async function open(asset: Record<string, unknown> = lot, props: Record<string, unknown> = {}) {
    const svc = await import('../services/asset.service')
    vi.mocked(svc.getAsset).mockResolvedValue(asset as any)
    const view = render(<AssetScreen {...mockProps} assetId="u1" onBackToItem={vi.fn()} {...props} />)
    await screen.findByRole('combobox', { name: 'Status' })
    if (asset.equipment_item_id) await waitFor(() => expect(getBackInHeaderSlot('Back to QSC K12.2')).toBeInTheDocument())
    return view
  }
  const reset = async () => {
    const svc = await import('../services/asset.service')
    vi.mocked(svc.getAsset).mockResolvedValue({} as any)
  }

  it.each(['Admin', 'Manager'] as const)('a %s sees the button in the Lifecycle section', async (userRole) => {
    await open(lot, { userRole })
    expect(within(lifecycle()).getByRole('button', { name: 'Dispose or write off' })).toBeEnabled()
    await reset()
  })

  it.each(['Staff', 'Viewer'] as const)('a %s does not see it', async (userRole) => {
    await open(lot, { userRole })
    expect(screen.queryByRole('button', { name: 'Dispose or write off' })).not.toBeInTheDocument()
    await reset()
  })

  it.each(['Disposed', 'Missing', 'Returned'])('a %s record does not show it', async (status) => {
    await open({ ...lot, status, retired_on: '2026-10-09' })
    expect(screen.queryByRole('button', { name: 'Dispose or write off' })).not.toBeInTheDocument()
    await reset()
  })

  it('new equipment does not show it', () => {
    render(<AssetScreen {...mockProps} />)
    expect(screen.queryByRole('button', { name: 'Dispose or write off' })).not.toBeInTheDocument()
  })

  it('opens the same dialog, sized to the lot', async () => {
    await open()
    fireEvent.click(within(lifecycle()).getByRole('button', { name: 'Dispose or write off' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(screen.getByLabelText('How many')).toHaveAttribute('max', '10')
    await reset()
  })

  it('goes to the record\'s own page after it is done', async () => {
    await open()
    fireEvent.click(within(lifecycle()).getByRole('button', { name: 'Dispose or write off' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Dispose' }))
    await waitFor(() => expect(mockProps.onViewAsset).toHaveBeenCalledWith('u1'))
    await reset()
  })

  it('is off while the form has unsaved edits, and says why', async () => {
    await open()
    expect(within(lifecycle()).queryByText('Save or cancel your edits first')).not.toBeInTheDocument()
    fireEvent.change(screen.getAllByLabelText(/Notes/)[0], { target: { value: 'changed' } })
    await waitFor(() => expect(within(lifecycle()).getByRole('button', { name: 'Dispose or write off' })).toBeDisabled())
    expect(within(lifecycle()).getByText('Save or cancel your edits first')).toBeInTheDocument()
    await reset()
  })

  describe('Cancel', () => {
    it('on a record with an item goes to that item, where Save goes', async () => {
      const onBackToItem = vi.fn()
      await open(lot, { onBackToItem })
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(onBackToItem).toHaveBeenCalledWith('item-k12')
      expect(mockProps.onCancel).not.toHaveBeenCalled()
      await reset()
    })

    it('on a record with no item goes to its own page', async () => {
      await open({ ...lot, equipment_item_id: null })
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(mockProps.onViewAsset).toHaveBeenCalledWith('u1')
      expect(mockProps.onCancel).not.toHaveBeenCalled()
      await reset()
    })

    it('asks nothing: there is no unsaved-changes prompt, as before', async () => {
      const confirm = vi.spyOn(window, 'confirm')
      await open(lot, { onBackToItem: vi.fn() })
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(confirm).not.toHaveBeenCalled()
      confirm.mockRestore()
      await reset()
    })

    it('new equipment started from an item goes back to that item', async () => {
      const onBackToItem = vi.fn()
      render(<AssetScreen {...mockProps} itemId="item-k12" onBackToItem={onBackToItem} />)
      fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
      expect(onBackToItem).toHaveBeenCalledWith('item-k12')
      expect(mockProps.onCancel).not.toHaveBeenCalled()
    })

    it('new equipment with no item goes to the Equipment list', () => {
      render(<AssetScreen {...mockProps} />)
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(mockProps.onCancel).toHaveBeenCalledTimes(1)
    })
  })
})
