import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithQuery as render } from '../../test/renderWithQuery'
import userEvent from '@testing-library/user-event'
import MobileInventoryMode from './MobileInventoryMode'
import { useInventoryScreen } from './inventory/useInventoryScreen'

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

vi.mock('./MobileBarcodeScanner', () => ({ MobileBarcodeScanner: () => null }))

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  }),
}))

import { idbStore } from '../../utils/idb/store'
import { inventoryTrackingService } from '../../services/mobile/inventoryTracking.service'
import { packingListService } from '../../services/mobile/packingList.service'

// A tap on ONE line writes rows for that line only. A tap on the box itself (its own check) cascades to its contents, by design.
// Every kind of row in a box: a unit line, a counted lot line, a line in a nested group, an "any" line, and the box.
const box = () => ({
  gig_id: 'gig-1',
  gig_title: 'Load-In',
  top_level_kit_ids: ['box'],
  hierarchy_edges: [],
  kits: [{
    kit_id: 'box',
    kit: {
      id: 'box', name: 'Cable Box', is_container: false, tag_number: 'BOX-1',
      assets: [
        { asset_id: 'unit-di', quantity: 1, asset: { id: 'unit-di', manufacturer_model: 'DI Box', tag_number: 'DI-1', quantity: 1 } },
        { asset_id: 'lot-xlr', quantity: 6, asset: { id: 'lot-xlr', manufacturer_model: "10' XLR", quantity: 6 } },
      ],
      any_lines: [{ item_id: 'item-xlr20', item_name: "20' XLR", quantity: 11 }],
    },
  }],
  item_records: { 'item-xlr20': [{ id: 'lot-20', quantity: 11, at_home: 11, at_gig: 0, created_at: '2026-01-01T00:00:00Z' }] },
  tracking: [],
})

const setList = (list: () => any) => {
  vi.mocked(idbStore.getPackingList).mockImplementation(async () => list())
  vi.mocked(packingListService.fetchGigPackingList).mockImplementation(async () => list() as any)
}
const calls = () => vi.mocked(inventoryTrackingService.submitScan).mock.calls.map((c) => c[0] as any)

describe('what one tap in Pack-Out writes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    vi.mocked(idbStore.getGigs).mockResolvedValue([{ id: 'gig-1', title: 'Load-In' }])
    setList(box)
  })

  // A kit that is not a container starts open; open it if it is not.
  const expand = async (user: ReturnType<typeof userEvent.setup>) => {
    const title = await screen.findByText('Cable Box')
    if (!screen.queryByRole('button', { name: "Check 20' XLR" })) await user.click(title)
  }

  it('a unit line writes its own row: the box and the unit, never the box on its own', async () => {
    const user = userEvent.setup()
    render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
    await expand(user)
    await user.click(await screen.findByRole('button', { name: 'Check DI Box' }))
    expect(calls()).toHaveLength(1)
    expect(calls()[0]).toMatchObject({ kitId: 'box', assetId: 'unit-di' })
  })

  it('a counted lot line writes the whole line at once, that line only, with no quantity dialog', async () => {
    const user = userEvent.setup()
    render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
    await expand(user)
    await user.click(await screen.findByRole('button', { name: "Check 10' XLR" }))
    expect(screen.queryByLabelText('How many')).not.toBeInTheDocument()
    expect(calls()).toHaveLength(1)
    expect(calls()[0]).toMatchObject({ kitId: 'box', assetId: 'lot-xlr', quantity: 6 })
  })

  it('an "any" line fills from its lots with a row per lot, each naming its record, and never the box', async () => {
    const user = userEvent.setup()
    render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
    await expand(user)
    await user.click(await screen.findByRole('button', { name: "Check 20' XLR" }))
    expect(calls().length).toBeGreaterThan(0)
    for (const c of calls()) {
      expect(c.assetId).toEqual(expect.any(String))
      expect(c.kitId).toBe('box')
    }
  })

  it('only the box\'s own check cascades, and it is the only tap that can write a row with no record', async () => {
    const user = userEvent.setup()
    render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
    await expand(user)
    const kitRow = (await screen.findByText('Cable Box')).closest('.flex.items-stretch') as HTMLElement
    await user.click(kitRow.querySelector('button')!)
    expect(calls()).toHaveLength(1)
    expect(calls()[0]).toMatchObject({ kitId: 'box' })
    expect(calls()[0].assetId).toBeUndefined()
  })

  // A box that is itself listed as a row in a group looks like a line, but its check is the box's own: it writes the box and
  // everything inside it, and the screen shows one row ticked (its contents are not rows of their own).
  it('a container listed in a group is one row whose check writes the box and all its lines; the screen shows that one row', async () => {
    setList(() => ({
      gig_id: 'gig-1', gig_title: 'Load-In', top_level_kit_ids: ['group'],
      hierarchy_edges: [{ parent_kit_id: 'group', child_kit_id: 'xlr-box', quantity: 1 }],
      kits: [
        { kit_id: 'group', kit: { id: 'group', name: 'Cable Group', is_container: false, direct_assets: [], assets: [], any_lines: [] } },
        { kit_id: 'xlr-box', kit: { id: 'xlr-box', name: "20' XLR Box", is_container: true, tag_number: 'XB-1', assets: [
          { asset_id: 'a1', quantity: 6, asset: { id: 'a1', manufacturer_model: "20' XLR", quantity: 6 } },
          { asset_id: 'a2', quantity: 4, asset: { id: 'a2', manufacturer_model: "10' XLR", quantity: 4 } },
        ] } },
      ],
      item_records: {}, tracking: [],
    }))
    const user = userEvent.setup()
    render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
    await screen.findByText('Cable Group')
    const boxRow = (await screen.findByText("20' XLR Box")).closest('.flex.items-stretch') as HTMLElement
    await user.click(boxRow.querySelector('button')!)
    expect(calls()).toHaveLength(1)
    expect(calls()[0]).toMatchObject({ kitId: 'xlr-box' })
    expect(calls()[0].assetId).toBeUndefined()
    // The service turns that one call into the box's row plus a row per line (see the scan-row tests).
    expect(screen.queryByRole('button', { name: "Check 10' XLR" })).not.toBeInTheDocument()
  })

  // Forge's note on the explicit cascade flag: the line handler can never authorise a whole-kit scan.
  it('a line handler with a missing record id throws and writes nothing; only the kit handler cascades', async () => {
    let screenApi: ReturnType<typeof useInventoryScreen> | null = null
    const Probe = () => { screenApi = useInventoryScreen('gig-1'); return null }
    render(<Probe />)
    await vi.waitFor(() => expect(screenApi?.packingList).toBeTruthy())
    await expect(screenApi!.handleManualToggle('box', undefined as unknown as string)).rejects.toThrow()
    expect(calls()).toHaveLength(0)
    await screenApi!.handleKitToggle('box')
    expect(calls()).toHaveLength(1)
    expect(calls()[0]).toMatchObject({ kitId: 'box', cascade: true })
    expect(calls()[0].assetId).toBeUndefined()
  })
})
