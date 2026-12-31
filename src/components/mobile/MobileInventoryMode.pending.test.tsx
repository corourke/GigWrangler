import { beforeEach, describe, expect, it, vi } from 'vitest'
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
import { writeOffPieces } from '../../services/writeOff.service'
import { packingListService } from '../../services/mobile/packingList.service'



import { toast } from 'sonner'


const PACK_OUT = SCANNING_MODES[0]

const list = (tracking: any[], unsent: any[] = []) => ({
  gig_id: 'gig-1', gig_title: 'Spring Gala', top_level_kit_ids: ['rack'], hierarchy_edges: [],
  kits: [{ kit_id: 'rack', kit: { id: 'rack', name: 'FOH Rack', is_container: false,
    direct_assets: [{ asset_id: 'amp', quantity: 1, asset: { id: 'amp', manufacturer_model: 'Amp Model A', tag_number: 'A-1' } }],
    assets: [{ asset_id: 'amp', quantity: 1 }] } }],
  tracking, unsent,
})
const row = (over: Record<string, unknown>) => ({ gig_id: 'gig-1', kit_id: 'rack', asset_id: 'amp', status: PACK_OUT.resultingStatus, quantity: 1, scanned_at: '2026-12-02T10:00:00.000Z', scanned_by: 'user-1', ...over })

const setList = (l: () => any) => {
  vi.mocked(idbStore.getPackingList).mockImplementation(async () => l())
  vi.mocked(packingListService.fetchGigPackingList).mockImplementation(async () => l() as any)
}

describe('Inventory Mode: scans waiting to send, and scans that did not sync (#623)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    auth.role = 'Admin'
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    vi.mocked(idbStore.getGigs).mockResolvedValue([{ id: 'gig-1', title: 'Spring Gala' }])
  })

  it('a scan that is waiting to send counts as done, with a very small cloud named "Waiting to send"', async () => {
    setList(() => list([row({ pending: true, client_id: 'c1' })]))
    render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
    await screen.findByText('FOH Rack')
    await userEvent.setup().click(screen.getByText('FOH Rack'))
    const amp = (await screen.findByText('Amp Model A')).closest('div.rounded-lg') as HTMLElement
    const cloud = within(amp).getByLabelText('Waiting to send')
    expect(cloud).toHaveAttribute('title', 'Waiting to send')
    expect(cloud.className).toMatch(/w-3|h-3/)
    expect(within(amp).getByRole('button', { name: 'Uncheck Amp Model A' })).toBeInTheDocument()
  })

  it('a scan the server has shows no cloud', async () => {
    setList(() => list([row({ id: 't1' })]))
    render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
    await userEvent.setup().click(await screen.findByText('FOH Rack'))
    const amp = (await screen.findByText('Amp Model A')).closest('div.rounded-lg') as HTMLElement
    expect(within(amp).queryByLabelText('Waiting to send')).not.toBeInTheDocument()
  })

  it('the header says how many are waiting to send, and how many could not send, and opens Pending scans', async () => {
    const onOpenPending = vi.fn()
    setList(() => list(
      [row({ pending: true, client_id: 'c1' }), row({ pending: true, client_id: 'c2', asset_id: null })],
      [{ reason: 'failed', row: row({ client_id: 'c3' }) }, { reason: 'orphan', row: row({ client_id: 'c4' }) }, { reason: 'orphan', row: row({ client_id: 'c5' }) }],
    ))
    render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} onOpenPending={onOpenPending} />)
    expect(await screen.findByText('2 waiting to send')).toBeInTheDocument()
    expect(screen.getByText("3 couldn't send")).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Review' }))
    expect(onOpenPending).toHaveBeenCalledTimes(1)
  })

  it('says nothing when everything has reached the server', async () => {
    setList(() => list([row({ id: 't1' })]))
    render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} onOpenPending={vi.fn()} />)
    await screen.findByText('FOH Rack')
    expect(screen.queryByText(/waiting to send|couldn't send/)).not.toBeInTheDocument()
  })

  it('a scan held as not synced is not the status and not done', async () => {
    setList(() => list([], [{ reason: 'orphan', row: row({ client_id: 'c4' }) }]))
    render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} onOpenPending={vi.fn()} />)
    await userEvent.setup().click(await screen.findByText('FOH Rack'))
    const amp = (await screen.findByText('Amp Model A')).closest('div.rounded-lg') as HTMLElement
    expect(within(amp).getByRole('button', { name: 'Check Amp Model A' })).toBeInTheDocument()
    expect(within(amp).queryByLabelText('Waiting to send')).not.toBeInTheDocument()
  })
})
