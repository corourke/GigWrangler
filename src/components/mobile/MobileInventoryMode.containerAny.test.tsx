import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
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

// A container whose contents are six "any" lines (11, 4, 5, 1, 14, 15 = 50 pieces) filled from 11 lots, listed under a group.
const LINES = [['xlr20', 11], ['xlr10', 4], ['xlr5', 5], ['di', 1], ['snake', 14], ['power', 15]] as const
const records: Record<string, any[]> = {}
let lotNo = 0
for (const [item, qty] of LINES) {
  const lots = item === 'xlr20' ? 3 : item === 'xlr10' ? 2 : item === 'xlr5' ? 2 : item === 'di' ? 1 : item === 'snake' ? 2 : 1
  records[`item-${item}`] = Array.from({ length: lots }, (_, i) => ({ id: `lot-${++lotNo}`, quantity: Math.ceil(qty / lots), at_home: Math.ceil(qty / lots), at_gig: 0, created_at: `2026-01-0${i + 1}T00:00:00Z` }))
}
const list = () => ({
  gig_id: 'gig-1', gig_title: 'Load-In', top_level_kit_ids: ['group'],
  hierarchy_edges: [{ parent_kit_id: 'group', child_kit_id: 'box', quantity: 1 }],
  kits: [
    { kit_id: 'group', kit: { id: 'group', name: 'Cable Group', is_container: false, direct_assets: [], assets: [], any_lines: [] } },
    { kit_id: 'box', kit: { id: 'box', name: 'Cable Box', is_container: true, tag_number: 'BOX-1', assets: [],
      any_lines: LINES.map(([item, quantity]) => ({ item_id: `item-${item}`, item_name: item === 'xlr20' ? "20' XLR" : item, quantity })) } },
  ],
  item_records: records,
  tracking: [],
})
const queued = () => vi.mocked(offlineSyncService.queueTrackingUpdate).mock.calls.map((c) => c[0] as any)

describe('a container shown under a group: what a tap on one of its own "any" lines writes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    vi.mocked(idbStore.getGigs).mockResolvedValue([{ id: 'gig-1', title: 'Load-In' }])
    vi.mocked(idbStore.getPackingList).mockImplementation(async () => list())
    vi.mocked(packingListService.fetchGigPackingList).mockImplementation(async () => list() as any)
  })

  it('lists the container as one row, and its own lines are NOT rows on the checkout list (Cameron: a container is one row)', async () => {
    const user = userEvent.setup()
    render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
    await user.click(await screen.findByText('Cable Box'))
    expect(screen.queryByRole('button', { name: "Check 20' XLR" })).not.toBeInTheDocument()
  })

  it('a tap on the 20\' line (if it is listed) writes only that line\'s lots, never the container row', async () => {
    const user = userEvent.setup()
    render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
    const boxRow = await screen.findByText('Cable Box')
    await user.click(boxRow)
    await user.click(await screen.findByRole('button', { name: "Check 20' XLR" }))
    expect(queued().every((r) => r.asset_id)).toBe(true)
    expect(queued().reduce((n, r) => n + r.quantity, 0)).toBeLessThanOrEqual(11)
  })

  it('has no way to expand a container on the checkout list: no chevron, no expandable body', async () => {
    render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
    const row = (await screen.findByText('Cable Box')).closest('.flex.items-stretch') as HTMLElement
    expect(row.querySelector('[aria-expanded]')).toBeNull()
    expect(row.querySelectorAll('button').length).toBe(2) // its check and its note; nothing that expands
  })

  it('ticking the container row checks the WHOLE container: its own row and every line\'s lots, 50 pieces', async () => {
    const user = userEvent.setup()
    render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
    const row = (await screen.findByText('Cable Box')).closest('.flex.items-stretch') as HTMLElement
    await user.click(row.querySelector('button')!)
    expect(queued().filter((r) => !r.asset_id)).toHaveLength(1)
    expect(queued().filter((r) => r.asset_id).reduce((n, r) => n + r.quantity, 0)).toBe(50)
  })

  it('Unload is left as it is for now: a container still lists its lines there', async () => {
    const user = userEvent.setup()
    render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
    await user.click(await screen.findByText(SCANNING_MODES.find((m) => m.id === 'unload')!.label))
    await user.click(await screen.findByText('Cable Box'))
    expect(await screen.findByRole('button', { name: /20' XLR/ })).toBeInTheDocument()
  })
})
