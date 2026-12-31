import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import MobileLayout from './MobileLayout'
import { AuthProvider } from '../../contexts/AuthProvider'

vi.mock('../../utils/supabase/client', () => ({
  createClient: vi.fn(() => ({
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  })),
}))
vi.mock('./PendingSyncBanner', () => ({ default: ({ onReview }: { onReview: () => void }) => <button onClick={onReview}>Banner Review</button> }))

describe('MobileLayout: the way into Pending scans', () => {
  it('shows the pending banner under the header, and Review goes to Pending scans', () => {
    const onNavigate = vi.fn()
    render(
      <AuthProvider>
        <MobileLayout currentRoute="mobile-today" onNavigate={onNavigate} userRole="Admin"><div>Body</div></MobileLayout>
      </AuthProvider>,
    )
    fireEvent.click(screen.getByText('Banner Review'))
    expect(onNavigate).toHaveBeenCalledWith('mobile-pending')
  })
})
