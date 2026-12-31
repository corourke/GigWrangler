import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PendingSyncBanner from './PendingSyncBanner'
import type { ChangeView } from '../../services/mobile/offlineSync.service'

const sync = vi.hoisted(() => ({ reviewChanges: vi.fn() }))
vi.mock('../../services/mobile/offlineSync.service', async () => ({
  offlineSyncService: sync,
  OUTBOX_SYNCED_EVENT: 'gigwrangler:outbox-synced',
  OUTBOX_CHANGED_EVENT: 'gigwrangler:outbox-changed',
}))

const NOW = Date.now()
const change = (state: ChangeView['state'], ageMs = 10_000): ChangeView => ({ state, item: { id: 1, type: 'INVENTORY_SCAN', timestamp: NOW - ageMs, attempts: 0, payload: {} } as any })
const show = (changes: ChangeView[]) => sync.reviewChanges.mockResolvedValue({ me: 'u-1', changes })

beforeEach(() => vi.clearAllMocks())

describe('PendingSyncBanner: a one-line way into Pending scans', () => {
  it('says nothing when nothing is waiting, or a scan has only just been taken', async () => {
    show([change('waiting', 5_000)])
    render(<PendingSyncBanner onReview={vi.fn()} />)
    await vi.waitFor(() => expect(sync.reviewChanges).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: /Review/ })).not.toBeInTheDocument()
  })

  it('says how many changes could not be sent', async () => {
    show([change('failed'), change('failed'), change('waiting', 5_000)])
    render(<PendingSyncBanner onReview={vi.fn()} />)
    expect(await screen.findByText("2 changes couldn't send")).toBeInTheDocument()
  })

  it('says how many have waited a few minutes', async () => {
    show([change('waiting', 5 * 60_000)])
    render(<PendingSyncBanner onReview={vi.fn()} />)
    expect(await screen.findByText('1 change waiting to send')).toBeInTheDocument()
  })

  it('says how many belong to another account', async () => {
    show([change('other-account')])
    render(<PendingSyncBanner onReview={vi.fn()} />)
    expect(await screen.findByText('1 change on this phone is from another account')).toBeInTheDocument()
  })

  it('Review opens Pending scans', async () => {
    show([change('failed')])
    const onReview = vi.fn()
    render(<PendingSyncBanner onReview={onReview} />)
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Review' }))
    expect(onReview).toHaveBeenCalledTimes(1)
  })
})
