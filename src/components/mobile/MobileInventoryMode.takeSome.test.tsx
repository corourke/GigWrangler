import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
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
import { SCANNING_MODES } from '../../config/inventoryWorkflow'

const PACK_OUT = SCANNING_MODES[0]
const UNLOAD = SCANNING_MODES.find((m) => m.id === 'unload')!
// A container with one "any" line of 11 drawn from three lots of 4, so a partial take-out has lots to come from.
const records: Record<string, any[]> = {
  'item-xlr20': [1, 2, 3].map((n) => ({ id: `lot-${n}`, quantity: 4, at_home: 4, at_gig: 0, created_at: `2026-01-0${n}T00:00:00Z` })),
}
let tracking: any[] = []
const list = () => ({
  gig_id: 'gig-1', gig_title: 'Show Day', top_level_kit_ids: ['box'], hierarchy_edges: [],
  kits: [
    { kit_id: 'box', kit: { id: 'box', name: 'Cable Box', is_container: true, tag_number: 'BOX-1', assets: [],
      any_lines: [{ item_id: 'item-xlr20', item_name: "20' XLR", quantity: 11 }] } },
  ],
  item_records: records,
  tracking,
})
const queued = () => vi.mocked(offlineSyncService.queueTrackingUpdate).mock.calls.map((c) => c[0] as any)
const written = () => queued().filter((r) => r.asset_id)
const out = (asset: string, quantity: number) => ({ id: `t-${asset}`, gig_id: 'gig-1', kit_id: 'box', asset_id: asset, status: PACK_OUT.resultingStatus, quantity, scanned_at: '2026-10-09T10:00:00.000Z', scanned_by: 'user-1' })

describe('Exceptions in every mode: take out only some of a container\'s "any" line', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    tracking = []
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

  it('a tap on the line asks how many; 4 writes 4 pieces from the oldest lot and NOT the box', async () => {
    const user = userEvent.setup()
    await openLine(user)
    await user.click(await screen.findByRole('button', { name: "Check 20' XLR" }))
    const how = await screen.findByRole('spinbutton', { name: 'How many' })
    await user.clear(how)
    await user.type(how, '4')
    await user.click(screen.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(written().length).toBeGreaterThan(0))
    expect(written().reduce((n, r) => n + r.quantity, 0)).toBe(4)
    expect(written().map((r) => r.asset_id)).toEqual(['lot-1'])
    expect(queued().filter((r) => !r.asset_id)).toHaveLength(0) // the box's own record is untouched
    expect(new Set(queued().map((r) => r.client_id)).size).toBe(queued().length)
  })

  it('a second take-out sets the total: it starts at what is out, cannot go lower, and writes only the difference', async () => {
    tracking = [out('lot-1', 4)]
    const user = userEvent.setup()
    await openLine(user)
    await user.click(await screen.findByRole('button', { name: /20' XLR/ }))
    const how = await screen.findByRole('spinbutton', { name: 'How many' })
    expect(how).toHaveValue(4)
    await user.click(screen.getByRole('button', { name: 'One fewer' }))
    expect(how).toHaveValue(4)
    await user.click(screen.getByRole('button', { name: 'One more' }))
    await user.click(screen.getByRole('button', { name: 'One more' }))
    await user.click(screen.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(written().length).toBeGreaterThan(0))
    // 6 in all: lot-1's 4 stay, 2 more from a lot; no lot holds more than its 4
    const byLot: Record<string, number> = { 'lot-1': 4 }
    for (const r of written()) byLot[r.asset_id] = r.quantity
    expect(Object.values(byLot).reduce((n, q) => n + q, 0)).toBe(6)
    expect(Math.max(...Object.values(byLot))).toBeLessThanOrEqual(4)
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
})
