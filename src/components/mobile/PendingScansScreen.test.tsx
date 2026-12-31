import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PendingScansScreen from './PendingScansScreen'
import type { ChangeView } from '../../services/mobile/offlineSync.service'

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
  sync.reviewChanges.mockResolvedValue({ me: 'u-1', changes: [
    scan(1, 'waiting'), scan(2, 'failed', { last_error: '23514: check violation' }), scan(3, 'other-account'),
  ] })
})

describe('PendingScansScreen: what is waiting on this phone (read-only)', () => {
  it('lists each change with what it is, where, its state, attempts and last error', async () => {
    render(<PendingScansScreen userRole="Admin" onBack={vi.fn()} />)
    const items = await screen.findAllByRole('listitem')
    expect(items).toHaveLength(3)
    expect(within(items[0]).getByText('Road Case')).toBeInTheDocument()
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
    // Nothing on the screen offers to retry or discard yet.
    expect(screen.queryByRole('button', { name: /retry|resend|discard|delete|clear/i })).not.toBeInTheDocument()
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
    expect(within(items[0]).getByText('Road Case')).toBeInTheDocument()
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

  it('says so when nothing is waiting', async () => {
    sync.reviewChanges.mockResolvedValue({ me: 'u-1', changes: [] })
    render(<PendingScansScreen userRole="Admin" onBack={vi.fn()} />)
    expect(await screen.findByText('Nothing is waiting to send.')).toBeInTheDocument()
  })
})
