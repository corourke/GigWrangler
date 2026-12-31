import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PendingScansScreen from './PendingScansScreen'
import type { ChangeView } from '../../services/mobile/offlineSync.service'

const actions = vi.hoisted(() => ({ retryChange: vi.fn(), discardChange: vi.fn(), retryUnsent: vi.fn(), discardUnsent: vi.fn() }))
vi.mock('../../services/mobile/pendingActions.service', async () => {
  const real = await vi.importActual<typeof import('../../services/mobile/pendingActions.service')>('../../services/mobile/pendingActions.service')
  return { ...real, ...actions }
})
const sync = vi.hoisted(() => ({
  reviewChanges: vi.fn(),
  processOutbox: vi.fn(),
  queueTrackingUpdate: vi.fn(),
  sendOutbox: vi.fn(),
}))
vi.mock('../../services/mobile/offlineSync.service', () => ({
  offlineSyncService: sync,
  OUTBOX_SYNCED_EVENT: 'gigwrangler:outbox-synced',
  OUTBOX_CHANGED_EVENT: 'gigwrangler:outbox-changed',
}))
const idb = vi.hoisted(() => ({
  getPackingList: vi.fn(),
  getAllPackingLists: vi.fn().mockResolvedValue([]),
  getAllHeldScans: vi.fn().mockResolvedValue([]),
  getOutbox: vi.fn().mockResolvedValue([]),
  removeFromOutbox: vi.fn(),
  updateOutboxItem: vi.fn(),
  addToOutbox: vi.fn(),
  putPackingList: vi.fn(),
}))
vi.mock('../../utils/idb/store', () => ({ idbStore: idb, heldKey: (r: any) => `${r.gig_id}|${r.client_id}` }))

const NOW = Date.now()
const scan = (id: number, state: ChangeView['state'], over: Record<string, unknown> = {}, payload: Record<string, unknown> = {}): ChangeView => ({
  state,
  item: {
    id, type: 'INVENTORY_SCAN', timestamp: NOW - 2 * 3600_000, attempts: state === 'failed' ? 5 : 0, failed: state === 'failed', actor_id: state === 'other-account' ? 'u-2' : 'u-1',
    payload: { gig_id: 'g1', kit_id: 'kit-case', asset_id: null, status: 'Checked Out', quantity: 1, scanned_at: 't', ...payload },
    ...over,
  } as any,
})

const list = { gig_id: 'g1', gig_title: 'Spring Gala', kits: [{ kit_id: 'kit-case', kit: { id: 'kit-case', name: 'Road Case', is_container: true, assets: [] } }] }

beforeEach(() => {
  vi.clearAllMocks()
  idb.getAllPackingLists.mockResolvedValue([])
  idb.getPackingList.mockResolvedValue(list)
  idb.getAllHeldScans.mockResolvedValue([])
  idb.getOutbox.mockResolvedValue([])
  sync.reviewChanges.mockResolvedValue({ me: 'u-1', changes: [
    scan(1, 'waiting'), scan(2, 'failed', { last_error: '23514: check violation' }), scan(3, 'other-account'),
  ] })
})

describe('PendingScansScreen: what is waiting on this phone (read-only)', () => {
  it('lists each change with what it is, where, its state, attempts and last error', async () => {
    render(<PendingScansScreen userRole="Admin" onBack={vi.fn()} />)
    const items = await screen.findAllByRole('listitem')
    expect(items).toHaveLength(3)
    expect(within(items[0]).getByText('Road Case (whole box)')).toBeInTheDocument()
    expect(within(items[0]).getByText('Spring Gala')).toBeInTheDocument()
    expect(within(items[0]).getByText('Waiting to send')).toBeInTheDocument()
    expect(within(items[1]).getByText("Couldn't send")).toBeInTheDocument()
    expect(within(items[1]).getByText(/5 tries/)).toBeInTheDocument()
    expect(within(items[1]).getByText(/23514/)).toBeInTheDocument()
    expect(within(items[2]).getByText('Another account')).toBeInTheDocument()
  })

  it('an Admin sees every change on the phone; anyone else only their own', async () => {
    const { unmount } = render(<PendingScansScreen userRole="Staff" onBack={vi.fn()} />)
    expect(await screen.findAllByRole('listitem')).toHaveLength(2)
    expect(screen.queryByText('Another account')).not.toBeInTheDocument()
    unmount()
    render(<PendingScansScreen userRole="Admin" onBack={vi.fn()} />)
    expect(await screen.findAllByRole('listitem')).toHaveLength(3)
  })

  it('makes no change of any kind: nothing sent, retried, queued, removed or saved', async () => {
    const user = userEvent.setup()
    render(<PendingScansScreen userRole="Admin" onBack={vi.fn()} />)
    await screen.findAllByRole('listitem')
    await user.click(screen.getByRole('button', { name: 'Copy diagnostic' }))
    expect(sync.processOutbox).not.toHaveBeenCalled()
    expect(sync.sendOutbox).not.toHaveBeenCalled()
    expect(sync.queueTrackingUpdate).not.toHaveBeenCalled()
    for (const fn of [idb.removeFromOutbox, idb.updateOutboxItem, idb.addToOutbox, idb.putPackingList]) expect(fn).not.toHaveBeenCalled()
    // Looking changes nothing: the actions only run when a person presses them.
    for (const fn of Object.values(actions)) expect(fn).not.toHaveBeenCalled()
  })

  it('Copy diagnostic puts text on the clipboard that has no names', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<PendingScansScreen userRole="Admin" onBack={vi.fn()} />)
    await screen.findAllByRole('listitem')
    await user.click(screen.getByRole('button', { name: 'Copy diagnostic' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    const text = writeText.mock.calls[0][0] as string
    expect(text).toContain('failed: 1')
    expect(text).not.toContain('Road Case')
    expect(text).not.toContain('Spring Gala')
  })

  it('lists scans held as not synced from the gigs on the phone, apart from the changes, with why', async () => {
    const withUnsent = { ...list, unsent: [
      { reason: 'orphan', row: { gig_id: 'g1', kit_id: 'kit-case', asset_id: null, status: 'Checked Out', quantity: 1, scanned_at: '2026-12-01T10:00:00Z', client_id: 'c9' } },
    ] }
    idb.getPackingList.mockResolvedValue(withUnsent)
    idb.getAllPackingLists.mockResolvedValue([withUnsent])
    sync.reviewChanges.mockResolvedValue({ me: 'u-1', changes: [] })
    render(<PendingScansScreen userRole="Admin" onBack={vi.fn()} />)
    const heading = await screen.findByRole('heading', { name: 'Not synced' })
    const items = within(heading.closest('section') as HTMLElement).getAllByRole('listitem')
    expect(items).toHaveLength(1)
    expect(within(items[0]).getByText('Road Case (whole box)')).toBeInTheDocument()
    expect(within(items[0]).getByText(/never reached the server|no change is waiting/i)).toBeInTheDocument()
    expect(screen.queryByText('Nothing is waiting to send.')).not.toBeInTheDocument()
  })

  it('lists scans parked at sign-out too, though their gig has no saved list on the phone now', async () => {
    idb.getPackingList.mockResolvedValue(undefined)
    idb.getAllPackingLists.mockResolvedValue([])
    idb.getAllHeldScans.mockResolvedValue([{ reason: 'orphan', row: { gig_id: 'g1', kit_id: 'kit-case', asset_id: null, status: 'Checked Out', quantity: 1, scanned_at: '2026-12-01T10:00:00Z', client_id: 'c4' } }])
    sync.reviewChanges.mockResolvedValue({ me: 'u-1', changes: [] })
    render(<PendingScansScreen userRole="Admin" onBack={vi.fn()} />)
    const heading = await screen.findByRole('heading', { name: 'Not synced' })
    expect(within(heading.closest('section') as HTMLElement).getAllByRole('listitem')).toHaveLength(1)
  })

  it('Copy diagnostic also carries counts for the lists on this phone, still no names, and the screen says when to use it', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    idb.getAllPackingLists.mockResolvedValue([{ ...list, last_synced: Date.now() }])
    render(<PendingScansScreen userRole="Admin" onBack={vi.fn()} />)
    await screen.findAllByRole('listitem')
    expect(screen.getByText(/If a total looks wrong, copy the diagnostic from the phone that shows it/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Copy diagnostic' }))
    await waitFor(() => expect(writeText).toHaveBeenCalled())
    const text = writeText.mock.calls[0][0] as string
    expect(text).toContain('Lists on this phone')
    expect(text).toContain('gig ')
    expect(text).not.toContain('Spring Gala')
    expect(text).not.toContain('Road Case')
  })

  describe('says what was scanned (#623)', () => {
    const boxList = { ...list,
      kits: [{ kit_id: 'kit-case', kit: { id: 'kit-case', name: 'Road Case', is_container: true, assets: [{ asset_id: 'unit-di', quantity: 1, asset: { id: 'unit-di', manufacturer_model: 'DI Box', tag_number: 'DI-1' } }], any_lines: [{ item_id: 'item-xlr', item_name: "20' XLR", quantity: 11 }] } }],
      item_records: { 'item-xlr': [{ id: 'lot-1', quantity: 10 }, { id: 'lot-2', quantity: 1 }] } }

    it('a lot filling an "any" line: the item, how many, and the box it is in', async () => {
      idb.getPackingList.mockResolvedValue(boxList)
      sync.reviewChanges.mockResolvedValue({ me: 'u-1', changes: [scan(1, 'waiting', {}, { asset_id: 'lot-1', quantity: 10 }), scan(2, 'waiting', {}, { asset_id: 'lot-2', quantity: 1 })] })
      render(<PendingScansScreen userRole="Admin" onBack={vi.fn()} />)
      expect(await screen.findByText("20' XLR ×10 · in Road Case")).toBeInTheDocument()
      expect(screen.getByText("20' XLR ×1 · in Road Case")).toBeInTheDocument()
    })

    it('a unit line: its name, tag and box; the whole box: the box and "(whole box)"', async () => {
      idb.getPackingList.mockResolvedValue(boxList)
      sync.reviewChanges.mockResolvedValue({ me: 'u-1', changes: [scan(1, 'waiting', {}, { asset_id: 'unit-di', quantity: 1 }), scan(2, 'waiting', {}, { asset_id: null })] })
      render(<PendingScansScreen userRole="Admin" onBack={vi.fn()} />)
      expect(await screen.findByText('DI Box (DI-1) · in Road Case')).toBeInTheDocument()
      expect(screen.getByText('Road Case (whole box)')).toBeInTheDocument()
    })

    it('a long label wraps to two lines (the tag, count and box at its end stay readable) with the full text in a title', async () => {
      idb.getPackingList.mockResolvedValue(boxList)
      sync.reviewChanges.mockResolvedValue({ me: 'u-1', changes: [scan(1, 'waiting', {}, { asset_id: 'lot-1', quantity: 10 })] })
      render(<PendingScansScreen userRole="Admin" onBack={vi.fn()} />)
      const label = await screen.findByText("20' XLR ×10 · in Road Case")
      expect(label.className).toContain('line-clamp-2')
      expect(label.className).not.toContain('truncate')
      expect(label).toHaveAttribute('title', "20' XLR ×10 · in Road Case")
    })

    it('a held scan\'s label wraps the same way', async () => {
      const held = { reason: 'orphan', row: { gig_id: 'g1', kit_id: 'kit-case', asset_id: 'lot-1', status: 'Checked Out', quantity: 10, scanned_at: '2026-12-01T10:00:00Z', client_id: 'c5' } }
      const l = { ...boxList, unsent: [held] }
      idb.getPackingList.mockResolvedValue(l)
      idb.getAllPackingLists.mockResolvedValue([l])
      sync.reviewChanges.mockResolvedValue({ me: 'u-1', changes: [] })
      render(<PendingScansScreen userRole="Admin" onBack={vi.fn()} />)
      const label = await screen.findByText("20' XLR ×10 · in Road Case")
      expect(label.className).toContain('line-clamp-2')
      expect(label).toHaveAttribute('title', "20' XLR ×10 · in Road Case")
    })

    it('still gives the gig, the status and how long ago on each entry', async () => {
      idb.getPackingList.mockResolvedValue(boxList)
      sync.reviewChanges.mockResolvedValue({ me: 'u-1', changes: [scan(1, 'waiting', {}, { asset_id: 'lot-1', quantity: 10 })] })
      render(<PendingScansScreen userRole="Admin" onBack={vi.fn()} />)
      const item = (await screen.findAllByRole('listitem'))[0]
      expect(within(item).getByText('Spring Gala')).toBeInTheDocument()
      expect(within(item).getByText(/Checked Out/)).toBeInTheDocument()
      expect(within(item).getByText(/2 h ago/)).toBeInTheDocument()
    })
  })

  it('lists whatever the Inventory screen counts as couldn\'t send: a row on the phone with no change and no server row, though the saved held list is empty', async () => {
    const orphan = { gig_id: 'g1', kit_id: 'kit-case', asset_id: null, status: 'Checked Out', quantity: 1, scanned_at: '2026-12-01T10:00:00Z', scanned_by: 'u-1', client_id: 'c7' }
    const l = { ...list, tracking: [orphan], unsent: [] }
    idb.getPackingList.mockResolvedValue(l)
    idb.getAllPackingLists.mockResolvedValue([l])
    idb.getOutbox.mockResolvedValue([])
    sync.reviewChanges.mockResolvedValue({ me: 'u-1', changes: [] })
    render(<PendingScansScreen userRole="Admin" onBack={vi.fn()} />)
    const heading = await screen.findByRole('heading', { name: 'Not synced' })
    expect(within(heading.closest('section') as HTMLElement).getAllByRole('listitem')).toHaveLength(1)
  })

  it('does not list a row that was sent (marked synced) as not synced', async () => {
    const sent = { gig_id: 'g1', kit_id: 'kit-case', asset_id: null, status: 'Checked Out', quantity: 1, scanned_at: '2026-12-01T10:00:00Z', scanned_by: 'u-1', client_id: 'c8', synced: true }
    const l = { ...list, tracking: [sent], unsent: [] }
    idb.getPackingList.mockResolvedValue(l)
    idb.getAllPackingLists.mockResolvedValue([l])
    idb.getOutbox.mockResolvedValue([])
    sync.reviewChanges.mockResolvedValue({ me: 'u-1', changes: [] })
    render(<PendingScansScreen userRole="Admin" onBack={vi.fn()} />)
    expect(await screen.findByText('Nothing is waiting to send.')).toBeInTheDocument()
  })

  it('says so when nothing is waiting', async () => {
    sync.reviewChanges.mockResolvedValue({ me: 'u-1', changes: [] })
    render(<PendingScansScreen userRole="Admin" onBack={vi.fn()} />)
    expect(await screen.findByText('Nothing is waiting to send.')).toBeInTheDocument()
  })
})

describe('PendingScansScreen: Retry and Discard (#623)', () => {
  it('a change that gave up can be retried or discarded by an Admin, and a waiting one only discarded or retried now', async () => {
    render(<PendingScansScreen userRole="Admin" organizationId="org-1" onBack={vi.fn()} />)
    const items = await screen.findAllByRole('listitem')
    expect(within(items[1]).getByRole('button', { name: /^Retry/ })).toBeInTheDocument()
    expect(within(items[1]).getByRole('button', { name: /^Discard/ })).toBeInTheDocument()
    // Another account's change: an Admin may discard it, never resend it as themselves.
    expect(within(items[2]).queryByRole('button', { name: /^Retry/ })).not.toBeInTheDocument()
    expect(within(items[2]).getByRole('button', { name: /^Discard/ })).toBeInTheDocument()
  })

  it('Retry runs the retry', async () => {
    const user = userEvent.setup()
    render(<PendingScansScreen userRole="Admin" organizationId="org-1" onBack={vi.fn()} />)
    const items = await screen.findAllByRole('listitem')
    await user.click(within(items[1]).getByRole('button', { name: /^Retry/ }))
    expect(actions.retryChange).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }))
  })

  it('Discard asks first, says what it does, and does nothing if cancelled', async () => {
    const user = userEvent.setup()
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(<PendingScansScreen userRole="Admin" organizationId="org-1" onBack={vi.fn()} />)
    const items = await screen.findAllByRole('listitem')
    await user.click(within(items[1]).getByRole('button', { name: /^Discard/ }))
    expect(confirmSpy).toHaveBeenCalledWith(expect.stringMatching(/discard.*can't be undone|can't be undone/i))
    expect(actions.discardChange).not.toHaveBeenCalled()
    confirmSpy.mockReturnValue(true)
    await user.click(within(items[1]).getByRole('button', { name: /^Discard/ }))
    await waitFor(() => expect(actions.discardChange).toHaveBeenCalledWith(expect.objectContaining({ id: 2 })))
    confirmSpy.mockRestore()
  })

  it('a scanner can act on their own changes only; a Viewer on none', async () => {
    const { unmount } = render(<PendingScansScreen userRole="Staff" organizationId="org-1" onBack={vi.fn()} />)
    const items = await screen.findAllByRole('listitem')
    expect(items).toHaveLength(2)
    for (const li of items) expect(within(li).getAllByRole('button').length).toBeGreaterThan(0)
    unmount()
    render(<PendingScansScreen userRole="Viewer" organizationId="org-1" onBack={vi.fn()} />)
    await screen.findAllByRole('listitem')
    expect(screen.queryByRole('button', { name: /^(Retry|Discard)/ })).not.toBeInTheDocument()
  })

  it('an Inactive organization on the gig gets no actions', async () => {
    idb.getPackingList.mockResolvedValue({ ...list, participants: [{ organization_id: 'org-1', inactive: true }] })
    render(<PendingScansScreen userRole="Admin" organizationId="org-1" onBack={vi.fn()} />)
    await screen.findAllByRole('listitem')
    expect(screen.queryByRole('button', { name: /^(Retry|Discard)/ })).not.toBeInTheDocument()
  })

  it('a held scan in Not synced can be resent or discarded', async () => {
    const user = userEvent.setup()
    const held = { reason: 'orphan', row: { gig_id: 'g1', kit_id: 'kit-case', asset_id: null, status: 'Checked Out', quantity: 1, scanned_at: '2026-12-01T10:00:00Z', scanned_by: 'u-1', client_id: 'c9' } }
    const withUnsent = { ...list, unsent: [held] }
    idb.getPackingList.mockResolvedValue(withUnsent)
    idb.getAllPackingLists.mockResolvedValue([withUnsent])
    sync.reviewChanges.mockResolvedValue({ me: 'u-1', changes: [] })
    render(<PendingScansScreen userRole="Admin" organizationId="org-1" onBack={vi.fn()} />)
    const section = (await screen.findByRole('heading', { name: 'Not synced' })).closest('section') as HTMLElement
    await user.click(within(section).getByRole('button', { name: /^Retry/ }))
    expect(actions.retryUnsent).toHaveBeenCalledWith('g1', held)
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await user.click(within(section).getByRole('button', { name: /^Discard/ }))
    await waitFor(() => expect(actions.discardUnsent).toHaveBeenCalledWith('g1', held))
  })
})
