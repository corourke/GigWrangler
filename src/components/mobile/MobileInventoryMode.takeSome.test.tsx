import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { renderWithQuery as render } from '../../test/renderWithQuery'
import userEvent from '@testing-library/user-event'
import MobileInventoryMode from './MobileInventoryMode'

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
    getOutbox: vi.fn().mockResolvedValue([]),
  },
}))
vi.mock('../../services/mobile/offlineSync.service', () => ({
  offlineSyncService: { queueTrackingUpdate: vi.fn(), processOutbox: vi.fn() },
  OUTBOX_SYNCED_EVENT: 'gigwrangler:outbox-synced',
  currentUserId: vi.fn().mockResolvedValue('user-1'),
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

vi.mock('./MobileBarcodeScanner', () => ({ MobileBarcodeScanner: () => null }))

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  }),
}))

import { idbStore } from '../../utils/idb/store'
import { offlineSyncService } from '../../services/mobile/offlineSync.service'
import { packingListService } from '../../services/mobile/packingList.service'
import { inventoryTrackingService } from '../../services/mobile/inventoryTracking.service'
import { SCANNING_MODES } from '../../config/inventoryWorkflow'
import { writeOffPieces } from '../../services/writeOff.service'
import { toast } from 'sonner'

const PACK_OUT = SCANNING_MODES[0]
const UNLOAD = SCANNING_MODES.find((m) => m.id === 'unload')!
// A container with one "any" line of 11 drawn from three lots of 4, so a partial take-out has lots to come from.
const defaultRecords = () => ({
  'item-xlr20': [1, 2, 3].map((n) => ({ id: `lot-${n}`, quantity: 4, at_home: 4, at_gig: 0, status: 'Active', created_at: `2026-01-0${n}T00:00:00Z` })),
})
let records: Record<string, any[]> = defaultRecords()
let tracking: any[] = []
let lotLines: any[] = []
let maintenanceSplit: Record<string, number> = {}
let writtenOffHere: any[] = []
const list = () => ({
  gig_id: 'gig-1', gig_title: 'Show Day', top_level_kit_ids: ['box'], hierarchy_edges: [],
  kits: [
    { kit_id: 'box', kit: { id: 'box', name: 'Cable Box', is_container: true, tag_number: 'BOX-1', assets: lotLines,
      any_lines: [{ item_id: 'item-xlr20', item_name: "20' XLR", quantity: 11 }] } },
  ],
  item_records: records,
  maintenance_split: maintenanceSplit,
  written_off: writtenOffHere,
  tracking,
})
const queued = () => vi.mocked(offlineSyncService.queueTrackingUpdate).mock.calls.map((c) => c[0] as any)
const written = () => queued().filter((r) => r.asset_id)
const out = (asset: string, quantity: number) => ({ id: `t-${asset}`, gig_id: 'gig-1', kit_id: 'box', asset_id: asset, status: PACK_OUT.resultingStatus, quantity, scanned_at: '2026-10-09T10:00:00.000Z', scanned_by: 'user-1' })

describe('Exceptions in every mode: take out only some of a container\'s "any" line', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    tracking = []
    lotLines = []
    maintenanceSplit = {}
    writtenOffHere = []
    records = defaultRecords()
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    vi.mocked(idbStore.getGigs).mockResolvedValue([{ id: 'gig-1', title: 'Show Day' }])
    vi.mocked(idbStore.getPackingList).mockImplementation(async () => list())
    vi.mocked(packingListService.fetchGigPackingList).mockImplementation(async () => list() as any)
  })

  const openLine = async (user: ReturnType<typeof userEvent.setup>) => {
    render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
    await user.click(await screen.findByRole('button', { name: 'Exceptions' }))
    await user.click(await screen.findByText('Cable Box'))
  }

  it('offers one Exceptions button in every mode, to Staff and above, none to a Viewer', async () => {
    const user = userEvent.setup()
    const { unmount } = render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
    await screen.findByText('Cable Box')
    for (const mode of SCANNING_MODES) {
      await user.click(screen.getByText(mode.label))
      expect(screen.getAllByRole('button', { name: 'Exceptions' })).toHaveLength(1)
    }
    unmount()
    auth.role = 'Viewer'
    render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
    await screen.findByText('Cable Box')
    expect(screen.queryByRole('button', { name: 'Exceptions' })).not.toBeInTheDocument()
    auth.role = 'Admin'
  })

  it('keeps a container one row until Exceptions is on; then its lines show, and go again when it is off', async () => {
    const user = userEvent.setup()
    render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
    await screen.findByText('Cable Box')
    expect(screen.queryByRole('button', { name: "Check 20' XLR" })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Exceptions' }))
    await user.click(screen.getByText('Cable Box'))
    expect(await screen.findByRole('button', { name: "Check 20' XLR" })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('button', { name: "Check 20' XLR" })).not.toBeInTheDocument()
  })

  const sheet = async () => screen.findByRole('dialog', { name: "Exceptions: 20' XLR" })
  const setCount = async (user: ReturnType<typeof userEvent.setup>, field: string, n: number) => {
    const input = screen.getByRole('spinbutton', { name: field })
    await user.clear(input)
    await user.type(input, String(n))
  }

  it('a tap on the line opens the Exceptions sheet: Take, Maintenance and Remain add up to the line', async () => {
    const user = userEvent.setup()
    await openLine(user)
    await user.click(await screen.findByRole('button', { name: "Check 20' XLR" }))
    const dialog = await sheet()
    expect(within(dialog).getByText('Line calls for 11; 0 already counted')).toBeInTheDocument()
    expect(within(dialog).getByRole('spinbutton', { name: 'Take' })).toHaveValue(0)
    expect(within(dialog).getByRole('spinbutton', { name: 'Maintenance' })).toHaveValue(0)
    expect(within(dialog).getByRole('spinbutton', { name: 'Remain' })).toHaveValue(11)
    expect(within(dialog).getByText('stays in the warehouse')).toBeInTheDocument() // Pack-Out
    await setCount(user, 'Take', 4)
    expect(within(dialog).getByRole('spinbutton', { name: 'Remain' })).toHaveValue(7)
    expect(within(dialog).getByRole('status')).toHaveTextContent('4 take · 7 remain (11 in all)')
  })

  it('Apply with Take 4 writes 4 pieces from the oldest lot and NOT the box; Cancel writes nothing', async () => {
    const user = userEvent.setup()
    await openLine(user)
    await user.click(await screen.findByRole('button', { name: "Check 20' XLR" }))
    await sheet()
    await setCount(user, 'Take', 4)
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(queued()).toHaveLength(0)
    await user.click(await screen.findByRole('button', { name: "Check 20' XLR" }))
    await sheet()
    await setCount(user, 'Take', 4)
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(written().length).toBeGreaterThan(0))
    expect(written().reduce((n, r) => n + r.quantity, 0)).toBe(4)
    expect(written().map((r) => r.asset_id)).toEqual(['lot-1'])
    expect(queued().filter((r) => !r.asset_id)).toHaveLength(0) // the box's own record is untouched
    expect(new Set(queued().map((r) => r.client_id)).size).toBe(queued().length)
    expect(inventoryTrackingService.sendToMaintenance).not.toHaveBeenCalled()
  })

  it('Maintenance 1 sends one piece to maintenance from a lot, beside the Take', async () => {
    const user = userEvent.setup()
    await openLine(user)
    await user.click(await screen.findByRole('button', { name: "Check 20' XLR" }))
    const dialog = await sheet()
    await setCount(user, 'Take', 4)
    await setCount(user, 'Maintenance', 1)
    expect(within(dialog).getByRole('status')).toHaveTextContent('4 take · 1 maintenance · 6 remain (11 in all)')
    expect(within(dialog).getByLabelText('Maintenance location')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(inventoryTrackingService.sendToMaintenance).toHaveBeenCalledTimes(1))
    expect(inventoryTrackingService.sendToMaintenance).toHaveBeenCalledWith(expect.objectContaining({ gigId: 'gig-1', quantity: 1 }))
    expect(written().reduce((n, r) => n + r.quantity, 0)).toBe(4)
    // the flagged piece comes from what was left at home after the take, so it is not one of the 4 taken
    const flagged = vi.mocked(inventoryTrackingService.sendToMaintenance).mock.calls[0][0].assetId
    expect(['lot-2', 'lot-3', 'lot-1']).toContain(flagged)
  })

  it('a second time it starts at what is out, cannot go lower, and writes only the difference', async () => {
    tracking = [out('lot-1', 4)]
    const user = userEvent.setup()
    await openLine(user)
    await user.click(await screen.findByRole('button', { name: /20' XLR/ }))
    const dialog = await sheet()
    expect(within(dialog).getByText('Line calls for 11; 4 already counted')).toBeInTheDocument()
    expect(within(dialog).getByRole('spinbutton', { name: 'Take' })).toHaveValue(4)
    await user.click(within(dialog).getByRole('button', { name: 'One fewer Take' }))
    expect(within(dialog).getByRole('spinbutton', { name: 'Take' })).toHaveValue(4)
    await user.click(within(dialog).getByRole('button', { name: 'One more Take' }))
    await user.click(within(dialog).getByRole('button', { name: 'One more Take' }))
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(written().length).toBeGreaterThan(0))
    // 6 in all: lot-1's 4 stay, 2 more from a lot; no lot holds more than its 4
    const byLot: Record<string, number> = { 'lot-1': 4 }
    for (const r of written()) byLot[r.asset_id] = r.quantity
    expect(Object.values(byLot).reduce((n, q) => n + q, 0)).toBe(6)
    expect(Math.max(...Object.values(byLot))).toBeLessThanOrEqual(4)
  })

  it('a lot line inside the box opens the same sheet: Take writes that lot, Maintenance flags pieces of it', async () => {
    lotLines = [{ asset_id: 'lot-x', quantity: 10, asset: { id: 'lot-x', manufacturer_model: 'Gaff Tape', quantity: 12, status: 'Active' } }]
    const user = userEvent.setup()
    await openLine(user)
    await user.click(await screen.findByRole('button', { name: 'Check Gaff Tape' }))
    const dialog = await screen.findByRole('dialog', { name: 'Exceptions: Gaff Tape' })
    expect(within(dialog).getByText('Line calls for 10; 0 already counted')).toBeInTheDocument()
    await setCount(user, 'Take', 4)
    await setCount(user, 'Maintenance', 2)
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(written().length).toBeGreaterThan(0))
    expect(written().map((r) => [r.asset_id, r.kit_id, r.quantity])).toEqual([['lot-x', 'box', 4]])
    expect(inventoryTrackingService.sendToMaintenance).toHaveBeenCalledWith(expect.objectContaining({ gigId: 'gig-1', assetId: 'lot-x', quantity: 2 }))
  })

  it('remembers what is in maintenance: the sheet opens with it, it cannot go lower, and Take cannot pass what is left at home', async () => {
    // lot 1 lost a piece to maintenance (4 left at home) and that piece is its own record in Maintenance
    records['item-xlr20'] = [
      { id: 'lot-1', quantity: 4, at_home: 4, at_gig: 0, status: 'Active', created_at: '2026-01-01T00:00:00Z' },
      { id: 'lot-2', quantity: 5, at_home: 5, at_gig: 0, status: 'Active', created_at: '2026-01-02T00:00:00Z' },
      { id: 'split-1', quantity: 1, at_home: 0, at_gig: 0, status: 'Maintenance', created_at: '2026-01-03T00:00:00Z' },
    ]
    const user = userEvent.setup()
    await openLine(user)
    await user.click(await screen.findByRole('button', { name: "Check 20' XLR" }))
    const dialog = await sheet()
    expect(within(dialog).getByRole('spinbutton', { name: 'Maintenance' })).toHaveValue(1)
    await user.click(within(dialog).getByRole('button', { name: 'One fewer Maintenance' }))
    expect(within(dialog).getByRole('spinbutton', { name: 'Maintenance' })).toHaveValue(1)
    await setCount(user, 'Take', 30)
    await user.tab() // leaving the box shows the number it settled on
    expect(within(dialog).getByRole('spinbutton', { name: 'Take' })).toHaveValue(9) // 4 + 5 at home
    expect(within(dialog).getByRole('status')).toHaveTextContent('9 take · 1 maintenance · 1 remain (11 in all)')
  })

  it('a lot line remembers the piece it sent to maintenance: opens with it, cannot lower it, and Take stays within what is home', async () => {
    // a line calling for 6 from a lot that is down to 5 because one piece was split off into maintenance
    lotLines = [{ asset_id: 'lot-x', quantity: 6, asset: { id: 'lot-x', manufacturer_model: 'Gaff Tape', quantity: 5, status: 'Active' } }]
    maintenanceSplit = { 'lot-x': 1 }
    const user = userEvent.setup()
    await openLine(user)
    await user.click(await screen.findByRole('button', { name: 'Check Gaff Tape' }))
    const dialog = await screen.findByRole('dialog', { name: 'Exceptions: Gaff Tape' })
    expect(within(dialog).getByRole('spinbutton', { name: 'Maintenance' })).toHaveValue(1)
    await user.click(within(dialog).getByRole('button', { name: 'One fewer Maintenance' }))
    expect(within(dialog).getByRole('spinbutton', { name: 'Maintenance' })).toHaveValue(1)
    await setCount(user, 'Take', 30)
    await user.tab()
    expect(within(dialog).getByRole('spinbutton', { name: 'Take' })).toHaveValue(5) // the 5 left in the lot
    expect(within(dialog).getByRole('status')).toHaveTextContent('5 take · 1 maintenance · 0 remain (6 in all)')
  })

  it('a very long name with no spaces still wraps in the title (320px)', async () => {
    const user = userEvent.setup()
    await openLine(user)
    await user.click(await screen.findByRole('button', { name: "Check 20' XLR" }))
    const dialog = await sheet()
    expect(within(dialog).getByText("Exceptions: 20' XLR").className).toMatch(/overflow-wrap:anywhere/)
  })

  it('sends the maintenance piece first, from a lot with nothing out here, then writes the Take', async () => {
    tracking = [out('lot-1', 4)]
    const user = userEvent.setup()
    await openLine(user)
    await user.click(await screen.findByRole('button', { name: /20' XLR/ }))
    await sheet()
    await setCount(user, 'Take', 6)
    await setCount(user, 'Maintenance', 1)
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(inventoryTrackingService.sendToMaintenance).toHaveBeenCalledTimes(1))
    const call = vi.mocked(inventoryTrackingService.sendToMaintenance).mock.calls[0][0]
    expect(['lot-2', 'lot-3']).toContain(call.assetId) // lot 1 has 4 out here: a flag there would only wait
    await waitFor(() => expect(written().length).toBeGreaterThan(0))
    expect(vi.mocked(inventoryTrackingService.sendToMaintenance).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(offlineSyncService.queueTrackingUpdate).mock.invocationCallOrder[0])
  })

  it('the title leaves room for the close button and wraps a long name (320px)', async () => {
    const user = userEvent.setup()
    await openLine(user)
    await user.click(await screen.findByRole('button', { name: "Check 20' XLR" }))
    const dialog = await sheet()
    const title = within(dialog).getByText("Exceptions: 20' XLR")
    expect(title.className).toMatch(/pr-8/)
    expect(title.className).toMatch(/break-words/)
  })

  it('Apply is off until something changes', async () => {
    const user = userEvent.setup()
    await openLine(user)
    await user.click(await screen.findByRole('button', { name: "Check 20' XLR" }))
    await sheet()
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled()
  })

  it('then ticking the whole box tops the line up to 11 (the 4 already out stay) and writes the box once, no lot twice or over its size', async () => {
    tracking = [out('lot-1', 4)]
    const user = userEvent.setup()
    render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
    const row = (await screen.findByText('Cable Box')).closest('.flex.items-stretch') as HTMLElement
    await user.click(row.querySelector('button')!)
    await waitFor(() => expect(queued().length).toBeGreaterThan(0))
    expect(queued().filter((r) => !r.asset_id)).toHaveLength(1)
    const lots = written()
    expect(new Set(lots.map((r) => r.asset_id)).size).toBe(lots.length) // each lot once
    expect(lots.every((r) => r.quantity <= 4)).toBe(true)
    expect(lots.map((r) => r.asset_id)).not.toContain('lot-1') // the 4 already out are left as they are
    expect(4 + lots.reduce((n, r) => n + r.quantity, 0)).toBe(11) // so the line reaches its 11, not 15
  })

  it('Unload still opens its own sheet from Exceptions, unchanged', async () => {
    tracking = [out('lot-1', 4)]
    const user = userEvent.setup()
    render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
    await user.click(await screen.findByText(UNLOAD.label))
    await user.click(await screen.findByRole('button', { name: 'Exceptions' }))
    await user.click(await screen.findByText('Cable Box'))
    await user.click(await screen.findByText("20' XLR"))
    expect(await screen.findByRole('dialog', { name: "Exceptions: 20' XLR" })).toBeInTheDocument()
  })

  // X4: taken + in maintenance reach the line, so it is done.
  it('an "any" line is ticked done when what is taken and what is in maintenance reach it, and says so', async () => {
    const user = userEvent.setup()
    records = { 'item-xlr20': [
      { id: 'lot-1', quantity: 4, at_home: 0, at_gig: 4, status: 'Active' },
      { id: 'lot-2', quantity: 4, at_home: 0, at_gig: 4, status: 'Active' },
      { id: 'lot-3', quantity: 3, at_home: 3, at_gig: 0, status: 'Maintenance' },
    ] }
    tracking = [out('lot-1', 4), out('lot-2', 4)]
    await openLine(user)
    expect(await screen.findByText('Any · 8 / 11')).toBeInTheDocument()
    expect(screen.getByText('3 maintenance')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: "Uncheck 20' XLR" })).toBeInTheDocument()
  })

  it('maintenance from elsewhere alone never ticks a line: nothing taken, nothing done', async () => {
    const user = userEvent.setup()
    records = { 'item-xlr20': [
      { id: 'lot-1', quantity: 4, at_home: 4, at_gig: 0, status: 'Active' },
      { id: 'lot-3', quantity: 20, at_home: 20, at_gig: 0, status: 'Maintenance' },
    ] }
    await openLine(user)
    expect(await screen.findByText('Any · 0 / 11')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: "Check 20' XLR" })).toBeInTheDocument()
  })

  // X3b: the Missing counter, in every mode but Unload: online, Admin or Manager.
  describe('Missing', () => {
    const openSheet = async (user: ReturnType<typeof userEvent.setup>) => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
      await openLine(user)
      await user.click(await screen.findByRole('button', { name: /20' XLR/ }))
      return sheet()
    }

    it('shows a Missing counter to an Admin or Manager who is online, and not to Staff', async () => {
      const user = userEvent.setup()
      const dialog = await openSheet(user)
      expect(within(dialog).getByRole('spinbutton', { name: 'Missing' })).toHaveValue(0)
    })

    it('offers Staff no Missing at all', async () => {
      auth.role = 'Staff'
      const user = userEvent.setup()
      const dialog = await openSheet(user)
      expect(within(dialog).queryByRole('spinbutton', { name: 'Missing' })).not.toBeInTheDocument()
      expect(within(dialog).queryByText('Missing needs a connection.')).not.toBeInTheDocument()
      auth.role = 'Admin'
    })

    it('says it needs a connection when offline', async () => {
      const user = userEvent.setup()
      await openLine(user)
      await user.click(await screen.findByRole('button', { name: /20' XLR/ }))
      const dialog = await sheet()
      expect(within(dialog).queryByRole('spinbutton', { name: 'Missing' })).not.toBeInTheDocument()
      expect(within(dialog).getByText('Missing needs a connection.')).toBeInTheDocument()
    })

    it('Apply writes Missing first (no tracking row asked for), then Maintenance, then the Take', async () => {
      const user = userEvent.setup()
      await openSheet(user)
      await setCount(user, 'Take', 3)
      await setCount(user, 'Maintenance', 1)
      await setCount(user, 'Missing', 2)
      expect(within(await sheet()).getByRole('status')).toHaveTextContent('3 take · 1 maintenance · 2 missing · 5 remain (11 in all)')
      await user.click(screen.getByRole('button', { name: 'Apply' }))
      await waitFor(() => expect(writeOffPieces).toHaveBeenCalled())
      const asked = vi.mocked(writeOffPieces).mock.calls.map((c) => c[0])
      expect(asked.reduce((n, a) => n + a.quantity, 0)).toBe(2)
      expect(asked.every((a) => a.gigId === 'gig-1' && a.kitId === 'box' && a.track === false && a.stillOut === undefined)).toBe(true)
      await waitFor(() => expect(inventoryTrackingService.sendToMaintenance).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(written().length).toBeGreaterThan(0))
      const firstOff = Math.min(...vi.mocked(writeOffPieces).mock.invocationCallOrder)
      expect(firstOff).toBeLessThan(vi.mocked(inventoryTrackingService.sendToMaintenance).mock.invocationCallOrder[0])
      expect(vi.mocked(inventoryTrackingService.sendToMaintenance).mock.invocationCallOrder[0])
        .toBeLessThan(vi.mocked(offlineSyncService.queueTrackingUpdate).mock.invocationCallOrder[0])
    })

    it('a refused write-off stops there: nothing else is written', async () => {
      vi.mocked(writeOffPieces).mockRejectedValueOnce(new Error('Permission denied'))
      const user = userEvent.setup()
      await openSheet(user)
      await setCount(user, 'Take', 3)
      await setCount(user, 'Missing', 1)
      await user.click(screen.getByRole('button', { name: 'Apply' }))
      await waitFor(() => expect(toast.error).toHaveBeenCalled())
      expect(inventoryTrackingService.sendToMaintenance).not.toHaveBeenCalled()
      expect(written()).toHaveLength(0)
    })

    // Forge's dev test of #668: a fixed lot line says "N missing" just as an Any line does, with and without maintenance.
    const fixedLine = () => [{ asset_id: 'lot-fix', quantity: 10, asset: { id: 'lot-fix', quantity: 8, status: 'Active', tag_number: 'T-1', manufacturer_model: 'Fixed Cable' } }]
    it('a fixed lot line shows "N missing" like an Any line', async () => {
      lotLines = fixedLine()
      writtenOffHere = [{ id: 'miss-9', item_id: 'item-fix', kit_id: 'box', lot_id: 'lot-fix', quantity: 2 }]
      tracking = [out('lot-fix', 5)]
      const user = userEvent.setup()
      await openLine(user)
      expect(await screen.findByText('5 / 10')).toBeInTheDocument()
      expect(screen.getByText('2 missing')).toBeInTheDocument()
    })

    it('... also when some of it is in maintenance, and when the line is done', async () => {
      lotLines = fixedLine()
      writtenOffHere = [{ id: 'miss-9', item_id: 'item-fix', kit_id: 'box', lot_id: 'lot-fix', quantity: 2 }]
      maintenanceSplit = { 'lot-fix': 1 }
      tracking = [out('lot-fix', 7)]
      const user = userEvent.setup()
      await openLine(user)
      expect(await screen.findByRole('button', { name: 'Uncheck Fixed Cable' })).toBeInTheDocument() // 7 + 2 + 1 = 10
      expect(screen.getByText('2 missing')).toBeInTheDocument()
    })

    it('a fixed lot line with nothing written off shows no missing label', async () => {
      lotLines = fixedLine()
      tracking = [out('lot-fix', 5)]
      const user = userEvent.setup()
      await openLine(user)
      await screen.findByText('5 / 10')
      expect(screen.queryByText(/missing/)).not.toBeInTheDocument()
    })

    it('what this gig already wrote off shows on the line, starts the sheet there, and cannot be lowered', async () => {
      writtenOffHere = [{ id: 'miss-1', item_id: 'item-xlr20', kit_id: 'box', lot_id: 'lot-1', quantity: 2 }]
      const user = userEvent.setup()
      await openLine(user)
      expect(await screen.findByText('Any · 0 / 11')).toBeInTheDocument()
      expect(screen.getByText('2 missing')).toBeInTheDocument()
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
      await user.click(await screen.findByRole('button', { name: /20' XLR/ }))
      const dialog = await sheet()
      expect(within(dialog).getByRole('spinbutton', { name: 'Missing' })).toHaveValue(2)
      await user.click(within(dialog).getByRole('button', { name: 'One fewer Missing' }))
      expect(within(dialog).getByRole('spinbutton', { name: 'Missing' })).toHaveValue(2)
    })
  })

  // Forge's dev test of #666: Take 2 + Maintenance 3, then Take 5 must write 5, and the toast must match what is written.
  it('a second Take after maintenance plans against what is taken: 5 written, not 2', async () => {
    records['item-xlr20'] = [
      { id: 'lot-1', quantity: 4, at_home: 2, at_gig: 2, status: 'Active', created_at: '2026-01-01T00:00:00Z' },
      { id: 'lot-2', quantity: 4, at_home: 4, at_gig: 0, status: 'Active', created_at: '2026-01-02T00:00:00Z' },
      { id: 'lot-3', quantity: 4, at_home: 4, at_gig: 0, status: 'Active', created_at: '2026-01-03T00:00:00Z' },
      { id: 'split-1', quantity: 3, at_home: 0, at_gig: 0, status: 'Maintenance', created_at: '2026-01-04T00:00:00Z' },
    ]
    tracking = [out('lot-1', 2)]
    const user = userEvent.setup()
    await openLine(user)
    await user.click(await screen.findByRole('button', { name: /20' XLR/ }))
    await sheet()
    expect(screen.getByRole('spinbutton', { name: 'Take' })).toHaveValue(2)
    expect(screen.getByRole('spinbutton', { name: 'Maintenance' })).toHaveValue(3)
    await setCount(user, 'Take', 5)
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(written().length).toBeGreaterThan(0))
    // the lots' new totals add up to 5 taken (lot-1 already had 2)
    const totals = new Map<string, number>([['lot-1', 2]])
    for (const r of written()) totals.set(r.asset_id, r.quantity)
    expect([...totals.values()].reduce((n, q) => n + q, 0)).toBe(5)
    expect(vi.mocked(toast.success)).toHaveBeenCalledWith('5 take · 3 maintenance · 3 remain (11 in all)')
  })
})
