import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

  it('off: a qty-5 lot with 2 pieces split off to maintenance takes the 3 at home, not the whole line', async () => {
    const split = () => ({ ...list(), maintenance_split: { 'lot-xlr': 2 } })
    vi.mocked(idbStore.getPackingList).mockImplementation(async () => split())
    vi.mocked(packingListService.fetchGigPackingList).mockImplementation(async () => split() as any)
    const user = userEvent.setup()
    await start(user, false)
    await user.click(await screen.findByRole('button', { name: "Check 10' XLR" }))
    expect(calls()[0]).toMatchObject({ assetId: 'lot-xlr', quantity: 3 })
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
      const row = screen.getByText(name).closest('div.items-stretch') as HTMLElement
      // Mockup B: a light-blue fill (#f0f9ff) with a blue border (#38bdf8) and a 14px radius, not an outline ring.
      expect(row.className).toContain('bg-sky-50')
      expect(row.className).toContain('border-sky-400')
      expect(row.className).toContain('rounded-[14px]')
      expect(row.className).not.toMatch(/\bring-/)
    }
    await user.click(screen.getByText('DI Box'))
    expect(await screen.findByRole('dialog', { name: 'Exceptions: DI Box' })).toBeInTheDocument()
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    await user.click(screen.getByRole('button', { name: 'Check DI Box' }))
    expect(await screen.findByRole('dialog', { name: 'Exceptions: DI Box' })).toBeInTheDocument()
    expect(calls()).toHaveLength(0)
  })

  it('320px: a long item name wraps in the line and the sheet (no truncate or nowrap on the name)', async () => {
    const long = () => { const l = list() as any; l.kits[0].kit.assets[0].asset.manufacturer_model = 'Extra Long Named Multicore Stage Snake Cable Assembly'; return l }
    vi.mocked(idbStore.getPackingList).mockImplementation(async () => long())
    vi.mocked(packingListService.fetchGigPackingList).mockImplementation(async () => long() as any)
    const user = userEvent.setup()
    await start(user, true)
    const name = screen.getByText('Extra Long Named Multicore Stage Snake Cable Assembly')
    expect(name.className).not.toMatch(/truncate|whitespace-nowrap|text-ellipsis/)
    expect(name.className).toMatch(/break-words|\[overflow-wrap:anywhere\]/)
    const dialog = await sheetOf(user, 'Extra Long Named Multicore Stage Snake Cable Assembly')
    expect(within(dialog).getByText('Exceptions: Extra Long Named Multicore Stage Snake Cable Assembly').className).toMatch(/break-words/)
  })

  it('on: a qty-5 line opens the sheet from its body with Take, Missing, Maintenance and Remain; nothing moves', async () => {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    const user = userEvent.setup()
    await start(user, true)
    await user.click(screen.getByText("10' XLR"))
    const dialog = await screen.findByRole('dialog', { name: "Exceptions: 10' XLR" })
    for (const field of ['Take', 'Missing', 'Maintenance', 'Remain']) {
      expect(within(dialog).getByRole('spinbutton', { name: field })).toBeInTheDocument()
    }
    expect(calls()).toHaveLength(0)
  })

  const sheetOf = async (user: ReturnType<typeof userEvent.setup>, name = "10' XLR") => {
    await user.click(screen.getByText(name))
    return screen.findByRole('dialog', { name: `Exceptions: ${name}` })
  }
  const setCount = async (user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, field: string, n: number) => {
    const input = within(dialog).getByRole('spinbutton', { name: field })
    await user.clear(input)
    await user.type(input, String(n))
  }

  it('on: Take 2, Missing 1, Maintenance 1 leaves Remain 1; Apply writes the take, the write-off and the maintenance flag', async () => {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    const user = userEvent.setup()
    await start(user, true)
    const dialog = await sheetOf(user)
    await setCount(user, dialog, 'Take', 2)
    await setCount(user, dialog, 'Missing', 1)
    await setCount(user, dialog, 'Maintenance', 1)
    expect(within(dialog).getByRole('spinbutton', { name: 'Remain' })).toHaveValue(1)
    await user.click(within(dialog).getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(writeOffPieces).toHaveBeenCalledWith(expect.objectContaining({ assetId: 'lot-xlr', quantity: 1, gigId: 'gig-1' })))
    expect(inventoryTrackingService.sendToMaintenance).toHaveBeenCalledWith(expect.objectContaining({ assetId: 'lot-xlr', quantity: 1 }))
    expect(calls().some((c) => c.assetId === 'lot-xlr' && c.quantity === 2)).toBe(true)
  })

  it('a line with Take 2, 1 missing, 1 maintenance is not complete; Take 3 completes it', async () => {
    const line = (take: number) => ({
      ...list(),
      tracking: [{ id: 't', gig_id: 'gig-1', kit_id: 'box', asset_id: 'lot-xlr', status: mode.resultingStatus, quantity: take, scanned_at: '2027-01-01T10:00:00Z', created_at: '2027-01-01T10:00:00Z' }],
      written_off: [{ id: 'miss-1', item_id: null, kit_id: 'box', lot_id: 'lot-xlr', quantity: 1 }],
      maintenance_split: { 'lot-xlr': 1 },
    })
    const done = (take: number) => inventoryTrackingService.getLotLineDone(line(take), 'box', 'lot-xlr', 5, mode.resultingStatus)
    expect(done(2)).toBe(4)
    expect(done(3)).toBe(5)
  })

  it('on, as Staff: the sheet has no Missing counter', async () => {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    auth.role = 'Staff'
    try {
      const user = userEvent.setup()
      await start(user, true)
      const dialog = await sheetOf(user)
      expect(within(dialog).queryByRole('spinbutton', { name: 'Missing' })).not.toBeInTheDocument()
      expect(within(dialog).getByRole('spinbutton', { name: 'Take' })).toBeInTheDocument()
    } finally { auth.role = 'Admin' }
  })

  it('on, offline: Missing is refused with a message; Take and Maintenance stay', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    const user = userEvent.setup()
    await start(user, true)
    const dialog = await sheetOf(user)
    expect(within(dialog).queryByRole('spinbutton', { name: 'Missing' })).not.toBeInTheDocument()
    expect(within(dialog).getByText('Missing needs a connection.')).toBeInTheDocument()
    expect(within(dialog).getByRole('spinbutton', { name: 'Maintenance' })).toBeInTheDocument()
  })

  it('on: a single unit already in maintenance cannot be taken, and Maintenance cannot go below it', async () => {
    const inMaint = () => { const l = list() as any; l.kits[0].kit.assets[0].asset.status = 'Maintenance'; return l }
    vi.mocked(idbStore.getPackingList).mockImplementation(async () => inMaint())
    vi.mocked(packingListService.fetchGigPackingList).mockImplementation(async () => inMaint() as any)
    const user = userEvent.setup()
    await start(user, true)
    const dialog = await sheetOf(user, 'DI Box')
    const maint = within(dialog).getByRole('spinbutton', { name: 'Maintenance' })
    expect(maint).toHaveValue(1)
    expect(within(dialog).getByRole('spinbutton', { name: 'Take' })).toHaveValue(0)
    await user.click(within(dialog).getByRole('button', { name: 'One more Take' }))
    expect(within(dialog).getByRole('spinbutton', { name: 'Take' })).toHaveValue(0)
  })
})

// E10: the line text says what was done to it.
describe('what a line says about maintenance and missing', () => {
  const render0 = async (modeLabel: string, patch: (l: any) => void) => {
    vi.clearAllMocks()
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    const l = list() as any
    patch(l)
    vi.mocked(idbStore.getGigs).mockResolvedValue([{ id: 'gig-1', title: 'Show Day' }])
    vi.mocked(idbStore.getPackingList).mockImplementation(async () => l)
    vi.mocked(packingListService.fetchGigPackingList).mockImplementation(async () => l as any)
    const user = userEvent.setup()
    render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
    await screen.findByText('Stage Box')
    await user.click(screen.getByText(modeLabel))
  }

  it.each(MODES.map((m) => [m.label] as const))('%s: a lot line only sent to maintenance says "1 maintenance"', async (label) => {
    await render0(label, (l) => { l.maintenance_split = { 'lot-xlr': 1 } })
    const row = (await screen.findByText("10' XLR")).closest('div.items-stretch') as HTMLElement
    expect(within(row).getByText('1 maintenance')).toBeInTheDocument()
  })

  it.each(MODES.map((m) => [m.label] as const))('%s: an Any line only sent to maintenance says "1 maintenance"', async (label) => {
    await render0(label, (l) => { l.item_records['item-xlr20'].push({ id: 'lot-m', quantity: 1, at_home: 0, at_gig: 0, status: 'Maintenance', created_at: '2026-02-01T00:00:00Z' }) })
    const row = (await screen.findByText("20' XLR")).closest('div.items-stretch') as HTMLElement
    expect(within(row).getByText('1 maintenance')).toBeInTheDocument()
  })

  it('Unload: lot and Any lines say "N missing" for pieces written off at Unload', async () => {
    await render0('Unload', (l) => {
      l.written_off_unload = [
        { id: 'lot-xlr', item_id: null, kit_id: 'box', lot_id: 'lot-xlr', quantity: 2 },
        { id: 'miss-a', item_id: 'item-xlr20', kit_id: 'box', lot_id: 'lot-20', quantity: 3 },
      ]
    })
    const lot = (await screen.findByText("10' XLR")).closest('div.items-stretch') as HTMLElement
    expect(within(lot).getByText('2 missing')).toBeInTheDocument()
    const any = screen.getByText("20' XLR").closest('div.items-stretch') as HTMLElement
    expect(within(any).getByText('3 missing')).toBeInTheDocument()
  })
})

// Acceptance 7 (320px): a long gig name wraps inside its own column; the piece count and the Scan button keep their own space.
describe('the header at 320px with a long gig name', () => {
  it('lets the name shrink and wrap, and keeps the count and the buttons from being pushed', async () => {
    vi.clearAllMocks()
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    const l = { ...list(), gig_title: 'A Very Long Gig Name For The Annual Summer Charity Showcase And Awards Evening' } as any
    vi.mocked(idbStore.getGigs).mockResolvedValue([{ id: 'gig-1', title: l.gig_title }])
    vi.mocked(idbStore.getPackingList).mockImplementation(async () => l)
    vi.mocked(packingListService.fetchGigPackingList).mockImplementation(async () => l as any)
    render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
    // Header option 1: the name is the title (a heading) in a column that may shrink; the count sits under it, never split.
    const name = await screen.findByRole('heading', { name: l.gig_title })
    expect(name.className).not.toMatch(/truncate|whitespace-nowrap|text-ellipsis/)
    expect(name.className).toMatch(/break-words/)
    const column = name.closest('div.min-w-0') as HTMLElement
    expect(column.className).toMatch(/\bflex-1\b/)
    const count = within(column).getByText(/\/ \d+ pieces?/)
    expect(count.className).toMatch(/whitespace-nowrap/)
    // the buttons never shrink, and stay outside the text column
    const scan = screen.getByRole('button', { name: /Scan/ })
    expect(scan.className).toMatch(/\bshrink-0\b/)
    expect(column.contains(scan)).toBe(false)
  })
})

// Header option 1 ("Tidy toolbar", Cameron's pick, mockup/header/option1.html): the gig name is the title with the count under it;
// Scan, + and a ⋮ menu beside it; Edit List lives in the menu (Admin and Manager); no visible "Inventory Mode" words.
describe('the header (option 1)', () => {
  const show = async (role: string, modeLabel?: string) => {
    vi.clearAllMocks()
    auth.role = role
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    vi.mocked(idbStore.getGigs).mockResolvedValue([{ id: 'gig-1', title: 'Show Day' }])
    vi.mocked(idbStore.getPackingList).mockImplementation(async () => list())
    vi.mocked(packingListService.fetchGigPackingList).mockImplementation(async () => list() as any)
    const user = userEvent.setup()
    render(<MobileInventoryMode gigId="gig-1" onSelectGig={vi.fn()} />)
    await screen.findByText('Stage Box')
    if (modeLabel) await user.click(screen.getByRole('button', { name: modeLabel }))
    return user
  }
  afterEach(() => { auth.role = 'Admin' })

  it('the gig name is the title (a heading), the words "Inventory Mode" are for screen readers only', async () => {
    await show('Admin')
    expect(screen.getByRole('heading', { name: 'Show Day' })).toBeInTheDocument()
    const title = screen.getByText('Inventory Mode')
    expect(title.className).toMatch(/\bsr-only\b/)
  })

  const menuItems = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    return screen.findAllByRole('menuitem')
  }

  it('Admin in Pack-Out: Scan and a ⋮ menu only; the menu holds Add item, then Edit List, each a 44px target', async () => {
    const user = await show('Admin')
    expect(screen.getByRole('button', { name: /Scan/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add equipment' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit List' })).not.toBeInTheDocument()
    const items = await menuItems(user)
    expect(items.map((i) => i.textContent)).toEqual(['Add item', 'Edit List'])
    for (const item of items) expect(item.className).toMatch(/\bmin-h-11\b/)
    await user.click(items[0])
    expect(await screen.findByLabelText('Find equipment')).toBeInTheDocument()
  })

  it('Admin: Edit List from the menu opens the list editor', async () => {
    const user = await show('Admin')
    await menuItems(user)
    await user.click(screen.getByRole('menuitem', { name: 'Edit List' }))
    expect(await screen.findByText('EditList stub')).toBeInTheDocument()
  })

  it('Staff in Pack-Out: the same header; the menu holds only Add item', async () => {
    const user = await show('Staff')
    expect(screen.getByRole('button', { name: /Scan/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add equipment' })).not.toBeInTheDocument()
    const items = await menuItems(user)
    expect(items.map((i) => i.textContent)).toEqual(['Add item'])
  })

  it('Staff outside Pack-Out and Load Truck: no ⋮ at all (it would be empty)', async () => {
    await show('Staff', 'Load-In')
    expect(screen.queryByRole('button', { name: 'More actions' })).not.toBeInTheDocument()
  })

  it('Admin outside Pack-Out and Load Truck: the menu holds only Edit List', async () => {
    const user = await show('Admin', 'Load-In')
    const items = await menuItems(user)
    expect(items.map((i) => i.textContent)).toEqual(['Edit List'])
  })

  it('the mode buttons and the Exceptions button have 44px touch targets', async () => {
    await show('Admin')
    for (const m of SCANNING_MODES) expect(screen.getByRole('button', { name: m.label }).className).toMatch(/\bmin-h-11\b|\bh-11\b/)
    expect(screen.getByRole('button', { name: 'Exceptions' }).className).toMatch(/\bmin-h-11\b|\bh-11\b/)
  })

  it('the title column may shrink (min-w-0 flex-1) and the name wraps', async () => {
    await show('Admin')
    const name = screen.getByRole('heading', { name: 'Show Day' })
    expect(name.className).toMatch(/break-words|\[overflow-wrap:anywhere\]/)
    expect(name.className).not.toMatch(/truncate|whitespace-nowrap/)
    expect((name.closest('div.min-w-0') as HTMLElement).className).toMatch(/\bflex-1\b/)
  })

  it('a kit\'s lines are indented about half as far as before (28px, not 56px)', async () => {
    await show('Admin')
    const lines = screen.getByText("10' XLR").closest('div.space-y-1\\.5') as HTMLElement
    expect(lines.className).toMatch(/\bml-5\b/)
    expect(lines.className).toMatch(/\bpl-2\b/)
    expect(lines.className).not.toMatch(/\bml-10\b|\bpl-4\b/)
  })
})
