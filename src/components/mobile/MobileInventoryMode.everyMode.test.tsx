import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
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
import { SCANNING_MODES } from '../../config/inventoryWorkflow'

// Spec: docs/specs/exceptions-every-mode/SPEC.md. Every mode but Unload (which keeps its own sheet and labels) is checked here.
const MODES = SCANNING_MODES.filter((m) => m.id !== 'unload')
const list = () => ({
  gig_id: 'gig-1', gig_title: 'Show Day', top_level_kit_ids: ['box'], hierarchy_edges: [],
  kits: [{
    kit_id: 'box',
    kit: {
      id: 'box', name: 'Stage Box', is_container: false, tag_number: 'BOX-1',
      assets: [
        { asset_id: 'unit-di', quantity: 1, asset: { id: 'unit-di', manufacturer_model: 'DI Box', tag_number: 'DI-1', quantity: 1 } },
        { asset_id: 'lot-xlr', quantity: 5, asset: { id: 'lot-xlr', manufacturer_model: "10' XLR", quantity: 5 } },
      ],
      any_lines: [{ item_id: 'item-xlr20', item_name: "20' XLR", quantity: 10 }],
    },
  }],
  item_records: { 'item-xlr20': [{ id: 'lot-20', quantity: 10, at_home: 10, at_gig: 0, created_at: '2026-01-01T00:00:00Z' }] },
  tracking: [],
})
const calls = () => vi.mocked(inventoryTrackingService.submitScan).mock.calls.map((c) => c[0] as any)

describe.each(MODES.map((m) => [m.label, m] as const))('Exceptions in %s', (_label, mode) => {
  beforeEach(() => {
    vi.clearAllMocks()
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    vi.mocked(idbStore.getGigs).mockResolvedValue([{ id: 'gig-1', title: 'Show Day' }])
    vi.mocked(idbStore.getPackingList).mockImplementation(async () => list())
    vi.mocked(packingListService.fetchGigPackingList).mockImplementation(async () => list() as any)
  })
  const start = async (user: ReturnType<typeof userEvent.setup>, on: boolean) => {
    render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
    await screen.findByText('Stage Box')
    await user.click(screen.getByText(mode.label))
    if (on) await user.click(screen.getByRole('button', { name: 'Exceptions' }))
    if (!screen.queryByRole('button', { name: "Check 10' XLR" })) await user.click(screen.getByText('Stage Box'))
  }

  it('off: checking a qty-5 line moves the whole line, with no quantity dialog', async () => {
    const user = userEvent.setup()
    await start(user, false)
    await user.click(await screen.findByRole('button', { name: "Check 10' XLR" }))
    expect(screen.queryByText(/Line calls for/)).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(calls()).toHaveLength(1)
    expect(calls()[0]).toMatchObject({ kitId: 'box', assetId: 'lot-xlr' })
  })

  it('off: checking a qty-1 unit moves it', async () => {
    const user = userEvent.setup()
    await start(user, false)
    await user.click(await screen.findByRole('button', { name: 'Check DI Box' }))
    expect(calls()).toHaveLength(1)
    expect(calls()[0]).toMatchObject({ kitId: 'box', assetId: 'unit-di' })
  })

  it('on: every line is highlighted, and a tap on the body or the checkbox of a qty-1 unit opens the sheet and moves nothing', async () => {
    const user = userEvent.setup()
    await start(user, true)
    for (const name of ['DI Box', "10' XLR", "20' XLR"]) {
      const row = screen.getByText(name).closest('div.rounded-lg') as HTMLElement
      expect(row.className).toMatch(/ring-1/)
    }
    await user.click(screen.getByText('DI Box'))
    expect(await screen.findByRole('dialog', { name: 'Exceptions: DI Box' })).toBeInTheDocument()
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    await user.click(screen.getByRole('button', { name: 'Check DI Box' }))
    expect(await screen.findByRole('dialog', { name: 'Exceptions: DI Box' })).toBeInTheDocument()
    expect(calls()).toHaveLength(0)
  })

  it('on: a qty-5 line opens the sheet from its body with Take, Missing, Maintenance and Remain; nothing moves', async () => {
    const user = userEvent.setup()
    await start(user, true)
    await user.click(screen.getByText("10' XLR"))
    const dialog = await screen.findByRole('dialog', { name: "Exceptions: 10' XLR" })
    for (const field of ['Take', 'Missing', 'Maintenance', 'Remain']) {
      expect(within(dialog).getByRole('spinbutton', { name: field })).toBeInTheDocument()
    }
    expect(calls()).toHaveLength(0)
  })
})
