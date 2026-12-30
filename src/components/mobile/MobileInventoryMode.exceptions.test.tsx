import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import { renderWithQuery as render } from '../../test/renderWithQuery'
import userEvent from '@testing-library/user-event'
import MobileInventoryMode from './MobileInventoryMode'
import { SCANNING_MODES } from '../../config/inventoryWorkflow'

const auth = vi.hoisted(() => ({ role: 'Admin' as string | undefined, orgId: 'org-1' }))
vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', first_name: 'Sam', last_name: 'Lee', email: 'sam@example.test' },
    selectedOrganization: { id: auth.orgId },
    userRole: auth.role,
  }),
}))

// The org's equipment index: a fixed one; findTag and search are the real ones.
const orgIndex = vi.hoisted(() => ({ value: null as any }))
vi.mock('../../services/mobile/orgIndex.service', async (importOriginal) => {
  const actual: any = await importOriginal()
  return { orgIndexService: { ...actual.orgIndexService, get: vi.fn(async () => orgIndex.value), refresh: vi.fn(async () => orgIndex.value) } }
})

const members = vi.hoisted(() => ({ list: vi.fn() }))
vi.mock('../../services/organization.service', () => ({ getOrganizationMembers: members.list }))

const overlap = vi.hoisted(() => ({ warnings: vi.fn() }))
vi.mock('../../services/conflictDetection.service', () => ({ additionWarnings: overlap.warnings }))
vi.mock('../../services/writeOff.service', () => ({
  writeOffPieces: vi.fn().mockResolvedValue('split-1'),
}))

vi.mock('../../utils/idb/store', () => ({
  idbStore: {
    getPackingList: vi.fn(),
    getGigs: vi.fn(),
    putPackingList: vi.fn(),
  },
}))

vi.mock('../../services/mobile/packingList.service', () => ({
  packingListService: {
    fetchGigPackingList: vi.fn(),
  },
}))

// The pure helpers (latest record, cascade, "any" slots, progress) are the real ones; only
// the writes are mocked.
vi.mock('../../services/mobile/inventoryTracking.service', async (importOriginal) => {
  const actual: any = await importOriginal()
  return {
  inventoryTrackingService: {
    ...actual.inventoryTrackingService,
    matchTag: vi.fn(),
    addExtraAsset: vi.fn(),
    addKitAtPackOut: vi.fn(),
    removePackOutKit: vi.fn(),
    submitScan: vi.fn(),
    clearTracking: vi.fn(),
    saveNote: vi.fn(async () => ({ saved: true })),
    updateAssetStatus: vi.fn(),
    sendToMaintenance: vi.fn(),
    returnFromMaintenance: vi.fn(),
    updateMaintenanceDetails: vi.fn(),
  },
  }
})

vi.mock('./inventory/EditListSheet', () => ({ default: ({ open }: any) => (open ? <div>EditList stub</div> : null) }))

let scannerProps: any = null
vi.mock('./MobileBarcodeScanner', () => ({
  MobileBarcodeScanner: (props: any) => { scannerProps = props; return null },
}))

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  }),
}))

import { idbStore } from '../../utils/idb/store'
import { inventoryTrackingService } from '../../services/mobile/inventoryTracking.service'
import { writeOffPieces } from '../../services/writeOff.service'
import { packingListService } from '../../services/mobile/packingList.service'



import { toast } from 'sonner'

const UNLOAD = SCANNING_MODES.find((m) => m.id === 'unload')!
const PACK_OUT = SCANNING_MODES[0]

const out = (asset_id: string, quantity: number, status = 'On Site', kit_id = 'box') =>
  ({ id: `t-${asset_id}-${status}`, gig_id: 'gig-1', kit_id, asset_id, status, quantity, scanned_at: '2026-10-09T10:00:00.000Z', scanned_by: 'user-1' })

// A cable box with an "Any" line: 11 × 20' XLR, filled from lots.
const withAny = (tracking: any[], records: any[] = [{ id: 'lot-x', quantity: 11, at_home: 0, at_gig: 11, created_at: '2026-01-01T00:00:00Z' }]) => ({
  gig_id: 'gig-1',
  gig_title: 'Warehouse Check-In',
  top_level_kit_ids: ['box'],
  hierarchy_edges: [],
  kits: [{ kit_id: 'box', kit: { id: 'box', name: 'Cable Box', is_container: false, direct_assets: [], assets: [],
    any_lines: [{ item_id: 'item-xlr', item_name: "20' XLR", quantity: 11 }] } }],
  item_records: { 'item-xlr': records },
  tracking,
})

const openProblems = async (user: ReturnType<typeof userEvent.setup>, name = "20' XLR") => {
  await user.click(await screen.findByText(UNLOAD.label))
  await user.click(await screen.findByRole('button', { name: `Problems with ${name}` }))
  return screen.findByRole('dialog', { name: `Problems: ${name}` })
}
const more = async (user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, field: string, n = 1) => {
  for (let i = 0; i < n; i++) await user.click(within(dialog).getByRole('button', { name: `One more ${field}` }))
}
const fewer = async (user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, field: string, n = 1) => {
  for (let i = 0; i < n; i++) await user.click(within(dialog).getByRole('button', { name: `One fewer ${field}` }))
}

// Unload exceptions: problems with an "Any" line, a lot or a unit, in a separate sheet that only opens when asked for.
describe('Unload exceptions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    auth.role = 'Admin'
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    vi.mocked(idbStore.getGigs).mockResolvedValue([{ id: 'gig-1', title: 'Warehouse Check-In' }])
    const list = () => withAny([out('lot-x', 11)])
    vi.mocked(idbStore.getPackingList).mockImplementation(async () => list())
    vi.mocked(packingListService.fetchGigPackingList).mockImplementation(async () => list() as any)
    vi.mocked(writeOffPieces).mockResolvedValue('split-1')
  })

  describe('the normal row', () => {
    it('has no Problems button outside Unload', async () => {
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      await screen.findByText("20' XLR")
      expect(screen.queryByRole('button', { name: /^Problems with/ })).not.toBeInTheDocument()
      await userEvent.setup().click(screen.getByText(PACK_OUT.label))
      expect(screen.queryByRole('button', { name: /^Problems with/ })).not.toBeInTheDocument()
    })

    it('on Unload, ticking the line still brings all of it back at once', async () => {
      const user = userEvent.setup()
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      await user.click(await screen.findByText(UNLOAD.label))
      await user.click(await screen.findByRole('button', { name: "Check 20' XLR" }))
      expect(inventoryTrackingService.submitScan).toHaveBeenCalledWith(expect.objectContaining({ kitId: 'box', assetId: 'lot-x', quantity: 11, status: UNLOAD.resultingStatus }))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('has a Problems button only while pieces are still out', async () => {
      vi.mocked(idbStore.getPackingList).mockImplementation(async () => withAny([out('lot-x', 11, UNLOAD.resultingStatus)]))
      const user = userEvent.setup()
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      await user.click(await screen.findByText(UNLOAD.label))
      await screen.findByText("20' XLR")
      expect(screen.queryByRole('button', { name: /^Problems with/ })).not.toBeInTheDocument()
    })
  })

  describe('the sheet', () => {
    it('opens on request and says how many are still out, with all of them back to start', async () => {
      const user = userEvent.setup()
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      const dialog = await openProblems(user)
      expect(within(dialog).getByText('11 still out at the gig')).toBeInTheDocument()
      expect(within(dialog).getByLabelText('Back home')).toHaveValue(11)
      expect(within(dialog).getByLabelText('Missing')).toHaveValue(0)
      expect(within(dialog).getByLabelText('To maintenance')).toHaveValue(0)
      expect(within(dialog).getByText('11 back')).toBeInTheDocument()
    })

    it('the steppers keep to what is out, and say what is left at the gig', async () => {
      const user = userEvent.setup()
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      const dialog = await openProblems(user)
      await more(user, dialog, 'Missing')
      expect(within(dialog).getByLabelText('Back home')).toHaveValue(10)
      await fewer(user, dialog, 'Back home', 2)
      expect(within(dialog).getByText('Left at the gig: 2')).toBeInTheDocument()
      expect(within(dialog).getByText('8 back · 1 missing · 2 left at the gig')).toBeInTheDocument()
    })

    it('Cancel writes nothing', async () => {
      const user = userEvent.setup()
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      const dialog = await openProblems(user)
      await more(user, dialog, 'Missing')
      await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
      expect(writeOffPieces).not.toHaveBeenCalled()
      expect(inventoryTrackingService.submitScan).not.toHaveBeenCalled()
      expect(inventoryTrackingService.sendToMaintenance).not.toHaveBeenCalled()
    })

    it('Missing is for Admins and Managers only', async () => {
      auth.role = 'Staff'
      const user = userEvent.setup()
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      const dialog = await openProblems(user)
      expect(within(dialog).queryByLabelText('Missing')).not.toBeInTheDocument()
      expect(within(dialog).getByLabelText('To maintenance')).toBeInTheDocument()
    })

    it('Missing needs a connection, and says so; maintenance does not', async () => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
      const user = userEvent.setup()
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      const dialog = await openProblems(user)
      expect(within(dialog).queryByLabelText('Missing')).not.toBeInTheDocument()
      expect(within(dialog).getByText('Marking missing needs a connection.')).toBeInTheDocument()
      expect(within(dialog).getByLabelText('To maintenance')).toBeInTheDocument()
    })
  })

  describe('Apply', () => {
    it('all back is the same row the tick writes', async () => {
      const user = userEvent.setup()
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      const dialog = await openProblems(user)
      await user.click(within(dialog).getByRole('button', { name: 'Apply' }))
      await vi.waitFor(() => expect(inventoryTrackingService.submitScan).toHaveBeenCalledWith(expect.objectContaining({ kitId: 'box', assetId: 'lot-x', quantity: 11, status: UNLOAD.resultingStatus })))
      expect(writeOffPieces).not.toHaveBeenCalled()
    })

    it('missing asks first, then writes the piece off and leaves nothing marked back that was not', async () => {
      const user = userEvent.setup()
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      const dialog = await openProblems(user)
      await more(user, dialog, 'Missing')
      await user.click(within(dialog).getByRole('button', { name: 'Apply' }))
      expect(within(dialog).getByText("Mark 1 missing? This writes it off and can't be undone here.")).toBeInTheDocument()
      expect(writeOffPieces).not.toHaveBeenCalled()
      await user.click(within(dialog).getByRole('button', { name: 'Mark missing' }))
      await vi.waitFor(() => expect(writeOffPieces).toHaveBeenCalledWith({ assetId: 'lot-x', quantity: 1, gigId: 'gig-1', kitId: 'box', stillOut: 0 }))
      // The write-off writes the bucket's closing row itself.
      expect(inventoryTrackingService.submitScan).not.toHaveBeenCalled()
    })

    it('"Go back" at the confirm writes nothing', async () => {
      const user = userEvent.setup()
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      const dialog = await openProblems(user)
      await more(user, dialog, 'Missing')
      await user.click(within(dialog).getByRole('button', { name: 'Apply' }))
      await user.click(within(dialog).getByRole('button', { name: 'Go back' }))
      expect(writeOffPieces).not.toHaveBeenCalled()
      expect(within(dialog).getByLabelText('Missing')).toHaveValue(1)
    })

    it('passes what stays at the gig to the write-off, so its closing row is Not Returned', async () => {
      const user = userEvent.setup()
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      const dialog = await openProblems(user)
      await more(user, dialog, 'Missing')
      await fewer(user, dialog, 'Back home', 2)
      await user.click(within(dialog).getByRole('button', { name: 'Apply' }))
      await user.click(within(dialog).getByRole('button', { name: 'Mark missing' }))
      await vi.waitFor(() => expect(writeOffPieces).toHaveBeenCalledWith({ assetId: 'lot-x', quantity: 1, gigId: 'gig-1', kitId: 'box', stillOut: 2 }))
    })

    it('what is left at the gig is one Not Returned row, as the short-return prompt writes it', async () => {
      const user = userEvent.setup()
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      const dialog = await openProblems(user)
      await fewer(user, dialog, 'Back home', 3)
      await user.click(within(dialog).getByRole('button', { name: 'Apply' }))
      await vi.waitFor(() => expect(inventoryTrackingService.submitScan).toHaveBeenCalledWith(expect.objectContaining({ kitId: 'box', assetId: 'lot-x', quantity: 3, status: 'Not Returned' })))
      expect(inventoryTrackingService.submitScan).toHaveBeenCalledTimes(1)
    })

    it('maintenance works offline: the pieces come back, then are sent with the note, place and date', async () => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
      const user = userEvent.setup()
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      const dialog = await openProblems(user)
      await more(user, dialog, 'To maintenance')
      await user.type(within(dialog).getByLabelText('Maintenance location'), 'Repair Bench')
      await user.type(within(dialog).getByLabelText('Expected back'), '2027-01-20')
      await user.type(within(dialog).getByLabelText('Note'), 'Cut jacket')
      await user.click(within(dialog).getByRole('button', { name: 'Apply' }))
      await vi.waitFor(() => expect(inventoryTrackingService.sendToMaintenance).toHaveBeenCalledWith({
        gigId: 'gig-1', assetId: 'lot-x', quantity: 1, notes: 'Cut jacket', location: 'Repair Bench', expectedBack: '2027-01-20',
      }))
      expect(inventoryTrackingService.submitScan).toHaveBeenCalledWith(expect.objectContaining({ assetId: 'lot-x', quantity: 11, status: UNLOAD.resultingStatus }))
      const scanOrder = vi.mocked(inventoryTrackingService.submitScan).mock.invocationCallOrder[0]
      const sendOrder = vi.mocked(inventoryTrackingService.sendToMaintenance).mock.invocationCallOrder[0]
      expect(scanOrder).toBeLessThan(sendOrder)
      expect(writeOffPieces).not.toHaveBeenCalled()
    })

    it('missing, maintenance and left at the gig together: one write-off, one flag, no second row', async () => {
      const user = userEvent.setup()
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      const dialog = await openProblems(user)
      await more(user, dialog, 'Missing')
      await more(user, dialog, 'To maintenance')
      await fewer(user, dialog, 'Back home', 1)
      expect(within(dialog).getByText('8 back · 1 missing · 1 to maintenance · 1 left at the gig')).toBeInTheDocument()
      await user.click(within(dialog).getByRole('button', { name: 'Apply' }))
      await user.click(within(dialog).getByRole('button', { name: 'Mark missing' }))
      await vi.waitFor(() => expect(inventoryTrackingService.sendToMaintenance).toHaveBeenCalledWith(expect.objectContaining({ assetId: 'lot-x', quantity: 1 })))
      expect(writeOffPieces).toHaveBeenCalledWith({ assetId: 'lot-x', quantity: 1, gigId: 'gig-1', kitId: 'box', stillOut: 1 })
      expect(inventoryTrackingService.submitScan).not.toHaveBeenCalled()
    })

    it('a failed write-off shows the existing error and leaves the rest at the gig, marking nothing back', async () => {
      vi.mocked(writeOffPieces).mockRejectedValue(new Error('refused'))
      const user = userEvent.setup()
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      const dialog = await openProblems(user)
      await more(user, dialog, 'Missing')
      await more(user, dialog, 'To maintenance')
      await user.click(within(dialog).getByRole('button', { name: 'Apply' }))
      await user.click(within(dialog).getByRole('button', { name: 'Mark missing' }))
      await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith('Could not mark them missing. Try again, or leave them at the gig.'))
      // Everything of that record that was out stays out, as Not Returned; nothing is recorded back.
      expect(inventoryTrackingService.submitScan).toHaveBeenCalledTimes(1)
      expect(inventoryTrackingService.submitScan).toHaveBeenCalledWith(expect.objectContaining({ assetId: 'lot-x', quantity: 11, status: 'Not Returned' }))
      expect(inventoryTrackingService.sendToMaintenance).not.toHaveBeenCalled()
    })

    it('when a later record fails, earlier ones keep what was written and the rest is left at the gig', async () => {
      vi.mocked(idbStore.getPackingList).mockImplementation(async () => withAny(
        [out('lot-a', 5), out('lot-b', 6)],
        [{ id: 'lot-a', quantity: 5, created_at: '2026-01-01T00:00:00Z' }, { id: 'lot-b', quantity: 6, created_at: '2026-02-01T00:00:00Z' }]))
      vi.mocked(writeOffPieces).mockResolvedValueOnce('ok').mockRejectedValueOnce(new Error('refused'))
      const user = userEvent.setup()
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      const dialog = await openProblems(user)
      await more(user, dialog, 'Missing', 8)
      await user.click(within(dialog).getByRole('button', { name: 'Apply' }))
      await user.click(within(dialog).getByRole('button', { name: 'Mark missing' }))
      await vi.waitFor(() => expect(toast.error).toHaveBeenCalled())
      expect(writeOffPieces).toHaveBeenCalledTimes(2)
      // lot-b (6 out, the most) was written off in full; lot-a failed and stays at the gig.
      expect(inventoryTrackingService.submitScan).toHaveBeenCalledTimes(1)
      expect(inventoryTrackingService.submitScan).toHaveBeenCalledWith(expect.objectContaining({ assetId: 'lot-a', quantity: 5, status: 'Not Returned' }))
    })
  })

  describe('which records', () => {
    const twoLots = () => withAny(
      [out('lot-a', 5), out('lot-b', 6)],
      [{ id: 'lot-a', quantity: 5, created_at: '2026-01-01T00:00:00Z' }, { id: 'lot-b', quantity: 6, created_at: '2026-02-01T00:00:00Z' }])

    beforeEach(() => { vi.mocked(idbStore.getPackingList).mockImplementation(async () => twoLots()) })

    it('does not ask with one record, and asks "Which ones?" with more than one', async () => {
      const user = userEvent.setup()
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      const dialog = await openProblems(user)
      expect(within(dialog).queryByText('Which ones?')).not.toBeInTheDocument()
      await more(user, dialog, 'Missing')
      expect(within(dialog).getByText('Which ones?')).toBeInTheDocument()
    })

    it('takes missing pieces from the record with the most out first, and lets the person change it', async () => {
      const user = userEvent.setup()
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      const dialog = await openProblems(user)
      await more(user, dialog, 'Missing', 2)
      expect(within(dialog).getByLabelText('Missing from lot of 6')).toHaveValue(2)
      expect(within(dialog).getByLabelText('Missing from lot of 5')).toHaveValue(0)
      await fewer(user, dialog, 'Missing from lot of 6', 2)
      await more(user, dialog, 'Missing from lot of 5', 2)
      await user.click(within(dialog).getByRole('button', { name: 'Apply' }))
      await user.click(within(dialog).getByRole('button', { name: 'Mark missing' }))
      await vi.waitFor(() => expect(writeOffPieces).toHaveBeenCalledWith({ assetId: 'lot-a', quantity: 2, gigId: 'gig-1', kitId: 'box', stillOut: 0 }))
      expect(writeOffPieces).toHaveBeenCalledTimes(1)
    })

    it('Apply waits until each kind adds up across the records', async () => {
      const user = userEvent.setup()
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      const dialog = await openProblems(user)
      await more(user, dialog, 'Missing', 2)
      await fewer(user, dialog, 'Missing from lot of 6', 1)
      expect(within(dialog).getByRole('button', { name: 'Apply' })).toBeDisabled()
      expect(within(dialog).getByText('Missing: 1 of 2 chosen')).toBeInTheDocument()
    })
  })

  describe('lots and units', () => {
    const withLotAndUnit = (tracking: any[]) => ({
      gig_id: 'gig-1', gig_title: 'Warehouse Check-In', top_level_kit_ids: ['top'], hierarchy_edges: [],
      kits: [{ kit_id: 'top', kit: { id: 'top', name: 'Stage Box', is_container: false,
        direct_assets: [
          { asset_id: 'xlr', quantity: 10, asset: { id: 'xlr', manufacturer_model: 'XLR Cable', quantity: 20 } },
          { asset_id: 'k12', quantity: 1, asset: { id: 'k12', manufacturer_model: 'K12 Speaker', tag_number: 'K12-1' } },
        ],
        assets: [{ asset_id: 'xlr', quantity: 10 }, { asset_id: 'k12', quantity: 1 }] } }],
      tracking,
    })

    beforeEach(() => {
      vi.mocked(idbStore.getPackingList).mockImplementation(async () => withLotAndUnit([out('xlr', 10, 'On Site', 'top'), out('k12', 1, 'On Site', 'top')]))
    })

    it('a lot row and a unit row each have the button on Unload', async () => {
      const user = userEvent.setup()
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      await user.click(await screen.findByText(UNLOAD.label))
      expect(await screen.findByRole('button', { name: 'Problems with XLR Cable' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Problems with K12 Speaker' })).toBeInTheDocument()
    })

    it('a lot: 9 back and 1 missing writes the one piece off', async () => {
      const user = userEvent.setup()
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      await user.click(await screen.findByText(UNLOAD.label))
      await user.click(await screen.findByRole('button', { name: 'Problems with XLR Cable' }))
      const dialog = await screen.findByRole('dialog', { name: 'Problems: XLR Cable' })
      expect(within(dialog).getByText('10 still out at the gig')).toBeInTheDocument()
      await more(user, dialog, 'Missing')
      await user.click(within(dialog).getByRole('button', { name: 'Apply' }))
      await user.click(within(dialog).getByRole('button', { name: 'Mark missing' }))
      await vi.waitFor(() => expect(writeOffPieces).toHaveBeenCalledWith({ assetId: 'xlr', quantity: 1, gigId: 'gig-1', kitId: 'top', stillOut: 0 }))
    })

    it('a unit can go to maintenance', async () => {
      const user = userEvent.setup()
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      await user.click(await screen.findByText(UNLOAD.label))
      await user.click(await screen.findByRole('button', { name: 'Problems with K12 Speaker' }))
      const dialog = await screen.findByRole('dialog', { name: 'Problems: K12 Speaker' })
      await more(user, dialog, 'To maintenance')
      await user.click(within(dialog).getByRole('button', { name: 'Apply' }))
      await vi.waitFor(() => expect(inventoryTrackingService.sendToMaintenance).toHaveBeenCalledWith(expect.objectContaining({ assetId: 'k12', quantity: 1 })))
    })

    it('the lot counter offers the same sheet: "Some didn\'t come back?"', async () => {
      const user = userEvent.setup()
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      await user.click(await screen.findByText(UNLOAD.label))
      await user.click(await screen.findByRole('button', { name: 'Check XLR Cable' }))
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: "Some didn't come back?" }))
      expect(await screen.findByRole('dialog', { name: 'Problems: XLR Cable' })).toBeInTheDocument()
    })
  })

  describe('a line already handled', () => {
    it('shows what was left at the gig and what is flagged for maintenance, and no Problems button', async () => {
      vi.mocked(idbStore.getPackingList).mockImplementation(async () => withAny(
        [out('lot-x', 2, 'Not Returned')],
        [{ id: 'lot-x', quantity: 11, maintenance_pending: true, maintenance_pending_quantity: 1 }]))
      const user = userEvent.setup()
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      await user.click(await screen.findByText(UNLOAD.label))
      expect(await screen.findByText('2 left at the gig')).toBeInTheDocument()
      expect(screen.getByText('1 to maintenance')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /^Problems with/ })).not.toBeInTheDocument()
    })

    it('Finish unload does not list it again, so nothing is written off twice', async () => {
      vi.mocked(idbStore.getPackingList).mockImplementation(async () => withAny([out('lot-x', 2, 'Not Returned')]))
      const user = userEvent.setup()
      render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
      await user.click(await screen.findByText(UNLOAD.label))
      await user.click(await screen.findByRole('button', { name: 'Finish unload' }))
      expect(screen.getByText('0 still out')).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Done' }))
      expect(writeOffPieces).not.toHaveBeenCalled()
    })
  })
})
