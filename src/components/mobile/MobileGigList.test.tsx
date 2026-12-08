import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { screen, waitFor, fireEvent, within, act } from '@testing-library/react'
import { renderWithQuery as render } from '../../test/renderWithQuery'
import MobileGigList from './MobileGigList'

const mockGigs = [
  {
    id: 'gig-1',
    title: 'Summer Festival',
    status: 'Booked',
    start: new Date(Date.now() + 86400000).toISOString(),
    end: new Date(Date.now() + 90000000).toISOString(),
    timezone: 'America/New_York',
    tags: ['festival'],
    participants: [
      { id: 'p1', role: 'Venue', organization: { id: 'org-1', name: 'Central Park' } },
    ],
  },
  {
    id: 'gig-2',
    title: 'Past Concert',
    status: 'Completed',
    start: new Date(Date.now() - 172800000).toISOString(),
    end: new Date(Date.now() - 168000000).toISOString(),
    timezone: 'America/New_York',
    tags: [],
    participants: [],
  },
]

const auth = vi.hoisted(() => ({ role: 'Admin' as string | undefined }))
vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    selectedOrganization: { id: 'org-1', name: 'Test Org' },
    user: { id: 'user-1' },
    userRole: auth.role,
  }),
}))

vi.mock('../../services/gig.service', () => ({
  getGigsForOrganization: vi.fn(),
  createGig: vi.fn(),
  updateGig: vi.fn(),
}))

vi.mock('../../services/organization.service', () => ({
  searchOrganizations: vi.fn().mockResolvedValue([]),
}))

vi.mock('../../utils/timezones', () => ({
  getAllTimezones: () => ['America/New_York', 'America/Chicago'],
}))

import { getGigsForOrganization } from '../../services/gig.service'
import { searchOrganizations } from '../../services/organization.service'
import { readGigNavContext } from '../../utils/listViewState'



describe('MobileGigList', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    auth.role = 'Admin'
    vi.mocked(getGigsForOrganization).mockResolvedValue(mockGigs)
  })

  it('renders gig list with upcoming section', async () => {
    render(<MobileGigList onViewGig={vi.fn()} />)

    await waitFor(() => {
      expect(screen.getByText('Summer Festival')).toBeInTheDocument()
    })
  })

  it('shows search input', async () => {
    render(<MobileGigList onViewGig={vi.fn()} />)

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Search gigs...')).toBeInTheDocument()
    })
  })

  it('filters gigs by search query', async () => {
    render(<MobileGigList onViewGig={vi.fn()} />)

    await waitFor(() => {
      expect(screen.getByText('Summer Festival')).toBeInTheDocument()
    })

    const searchInput = screen.getByPlaceholderText('Search gigs...')
    fireEvent.change(searchInput, { target: { value: 'summer' } })

    expect(screen.getByText('Summer Festival')).toBeInTheDocument()
  })

  it('counts one gig in the singular', async () => {
    vi.mocked(getGigsForOrganization).mockResolvedValue([mockGigs[0]] as any)
    render(<MobileGigList onViewGig={vi.fn()} />)
    expect(await screen.findByText(/· 1 gig$/)).toBeInTheDocument()
  })

  it('filters gigs by status tab', async () => {
    render(<MobileGigList onViewGig={vi.fn()} />)

    await waitFor(() => {
      expect(screen.getByText('Summer Festival')).toBeInTheDocument()
    })

    const statusTabs = screen.getAllByText('Booked')
    const tabButton = statusTabs.find(el => el.tagName === 'BUTTON' || el.closest('button'))
    fireEvent.click(tabButton || statusTabs[0])

    expect(screen.getByText('Summer Festival')).toBeInTheDocument()
  })

  it('calls onViewGig when a gig card is clicked', async () => {
    const onViewGig = vi.fn()
    render(<MobileGigList onViewGig={onViewGig} />)

    await waitFor(() => {
      expect(screen.getByText('Summer Festival')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Summer Festival'))
    expect(onViewGig).toHaveBeenCalledWith('gig-1')
  })

  it('shows empty state when no gigs match', async () => {
    vi.mocked(getGigsForOrganization).mockResolvedValue([])
    render(<MobileGigList onViewGig={vi.fn()} />)

    await waitFor(() => {
      expect(screen.getByText('No gigs found.')).toBeInTheDocument()
    })
  })

  it('shows all status tabs', async () => {
    render(<MobileGigList onViewGig={vi.fn()} />)

    await waitFor(() => {
      expect(screen.getByText('All Statuses')).toBeInTheDocument()
    })
    expect(screen.getByText('All Statuses')).toBeInTheDocument()
  })

  it('has a date filter toggle button', async () => {
    render(<MobileGigList onViewGig={vi.fn()} />)

    await waitFor(() => {
      expect(screen.getByText('All Dates')).toBeInTheDocument()
    })
  })

  it('toggles date filter between upcoming and all', async () => {
    render(<MobileGigList onViewGig={vi.fn()} />)

    // Initial state should be "All Dates"
    await waitFor(() => {
      expect(screen.getByText('All Dates')).toBeInTheDocument()
    })

    // Open dropdown
    const filterButton = screen.getByText('All Dates')
    fireEvent.click(filterButton)

    // In the dropdown, select +7d
    const plus7dOption = await screen.findByText('+7d')
    fireEvent.click(plus7dOption)

    // Button should now show +7d
    await waitFor(() => {
      // Find the one in the header or button
      expect(screen.getAllByText('+7d').length).toBeGreaterThan(0)
    })
  })

  it('shows quick create button', async () => {
    render(<MobileGigList onViewGig={vi.fn()} />)

    await waitFor(() => {
      expect(screen.getByText('Summer Festival')).toBeInTheDocument()
    })

    const buttons = screen.getAllByRole('button')
    const plusButton = buttons.find(btn => btn.querySelector('svg.lucide-plus'))
    expect(plusButton).toBeDefined()
  })

  describe('the New Gig sheet on a phone (#442)', () => {
    afterEach(() => vi.unstubAllGlobals())
    const openSheet = async () => {
      render(<MobileGigList onViewGig={vi.fn()} />)
      await waitFor(() => expect(screen.getByText('Summer Festival')).toBeInTheDocument())
      const plus = screen.getAllByRole('button').find(btn => btn.querySelector('svg.lucide-plus'))!
      fireEvent.click(plus)
      return screen.getByTestId('new-gig-sheet')
    }

    it('sits in the area the keyboard leaves visible', async () => {
      const vv = Object.assign(new EventTarget(), { height: window.innerHeight, offsetTop: 0, width: 390, scale: 1 })
      vi.stubGlobal('visualViewport', vv)
      const sheet = await openSheet()
      // The Title field has focus as the sheet opens; the keyboard comes up for it.
      expect(document.activeElement).toBe(within(sheet).getByPlaceholderText('Gig title'))
      act(() => { Object.assign(vv, { height: 380, offsetTop: 60 }); vv.dispatchEvent(new Event('resize')) })
      expect(sheet.style.top).toBe('60px')
      expect(sheet.style.height).toBe('380px')
      expect(sheet.style.bottom).toBe('auto')
      act(() => { Object.assign(vv, { height: window.innerHeight, offsetTop: 0 }); vv.dispatchEvent(new Event('resize')) })
      expect(sheet.style.bottom).toContain('56px')
    })

    it('keeps its header below the status bar', async () => {
      const sheet = await openSheet()
      expect(sheet.className).toContain('pt-[env(safe-area-inset-top,0px)]')
    })

    it('scrolls a field into view when it gets focus', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        const sheet = await openSheet()
        const title = within(sheet).getByPlaceholderText('Gig title')
        const scroll = vi.fn()
        title.scrollIntoView = scroll
        fireEvent.focus(title)
        act(() => { vi.advanceTimersByTime(400) })
        expect(scroll).toHaveBeenCalledWith({ block: 'center' })
      } finally {
        vi.useRealTimers()
      }
    })

    it('keeps the date and time fields inside the screen width', async () => {
      const sheet = await openSheet()
      for (const input of sheet.querySelectorAll('input[type=date], input[type=time]')) {
        expect(input.className).toContain('min-w-0')
        expect(input.parentElement!.className).toContain('min-w-0')
      }
    })
  })

  it('sorts upcoming gigs in ascending order (nearest first)', async () => {
    const now = Date.now()
    const nearFuture = new Date(now + 86400000).toISOString()
    const farFuture = new Date(now + 864000000).toISOString()
    vi.mocked(getGigsForOrganization).mockResolvedValue([
      { id: 'far', title: 'Far Future Gig', status: 'Booked', start: farFuture, end: farFuture, timezone: 'UTC', tags: [], participants: [] },
      { id: 'near', title: 'Near Future Gig', status: 'Booked', start: nearFuture, end: nearFuture, timezone: 'UTC', tags: [], participants: [] },
    ])
    render(<MobileGigList onViewGig={vi.fn()} />)
    await waitFor(() => {
      expect(screen.getByText('Near Future Gig')).toBeInTheDocument()
    })
    const cards = screen.getAllByText(/Future Gig/)
    expect(cards[0].textContent).toBe('Near Future Gig')
    expect(cards[1].textContent).toBe('Far Future Gig')
  })

  it('keeps a gig that started earlier today in Upcoming until its day is over (#74)', async () => {
    // 15:00 in New York; the gig ran 10:00-12:00 there the same day.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-09-25T19:00:00.000Z'))
    try {
      vi.mocked(getGigsForOrganization).mockResolvedValue([
        { id: 'today', title: 'Today Gig', status: 'Booked', start: '2026-09-25T14:00:00.000Z', end: '2026-09-25T16:00:00.000Z', timezone: 'America/New_York', tags: [], participants: [] },
      ])
      render(<MobileGigList onViewGig={vi.fn()} />)
      await waitFor(() => {
        expect(screen.getByText('Today Gig')).toBeInTheDocument()
      })
      expect(screen.getByText('Upcoming (1)')).toBeInTheDocument()
      expect(screen.queryByText(/^Past \(/)).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('sorts past gigs in descending order (most recent first)', async () => {
    const now = Date.now()
    const recentPast = new Date(now - 86400000).toISOString()
    const olderPast = new Date(now - 864000000).toISOString()
    vi.mocked(getGigsForOrganization).mockResolvedValue([
      { id: 'older', title: 'Older Past Gig', status: 'Completed', start: olderPast, end: olderPast, timezone: 'UTC', tags: [], participants: [] },
      { id: 'recent', title: 'Recent Past Gig', status: 'Completed', start: recentPast, end: recentPast, timezone: 'UTC', tags: [], participants: [] },
    ])
    render(<MobileGigList onViewGig={vi.fn()} />)
    await waitFor(() => {
      expect(screen.getByText('Recent Past Gig')).toBeInTheDocument()
    })
    const cards = screen.getAllByText(/Past Gig/)
    expect(cards[0].textContent).toBe('Recent Past Gig')
    expect(cards[1].textContent).toBe('Older Past Gig')
  })

  it('restores scroll position via initialScrollTop', async () => {
    const container = document.createElement('div')
    container.setAttribute('data-mobile-scroll', '')
    container.scrollTop = 0
    const scrollSpy = vi.fn()
    Object.defineProperty(container, 'scrollTop', {
      get: () => 0,
      set: scrollSpy,
      configurable: true,
    })
    document.body.appendChild(container)

    render(<MobileGigList onViewGig={vi.fn()} initialScrollTop={200} />)

    await waitFor(() => {
      expect(scrollSpy).toHaveBeenCalledWith(200)
    })

    document.body.removeChild(container)
  })

  // #175: only the owner's Admins and Managers change a gig's status, as on the gig page.
  describe('status menu on the cards (#175)', () => {
    const ownedBy = (owner: string) => [{ ...mockGigs[0], owner_organization_id: owner }]
    const openMenu = async () => {
      render(<MobileGigList onViewGig={vi.fn()} />)
      await screen.findByText('Summer Festival')
      fireEvent.click(screen.getByText('Booked'))
    }

    it.each(['Admin', 'Manager'])("opens for the owner's %s", async (role) => {
      auth.role = role
      vi.mocked(getGigsForOrganization).mockResolvedValue(ownedBy('org-1'))
      await openMenu()
      expect(screen.getByText('Change status:')).toBeInTheDocument()
    })

    it("doesn't open for the owner's Staff", async () => {
      auth.role = 'Staff'
      vi.mocked(getGigsForOrganization).mockResolvedValue(ownedBy('org-1'))
      await openMenu()
      expect(screen.queryByText('Change status:')).not.toBeInTheDocument()
    })

    it("doesn't open for another participant's Admin", async () => {
      auth.role = 'Admin'
      vi.mocked(getGigsForOrganization).mockResolvedValue(ownedBy('org-9'))
      await openMenu()
      expect(screen.queryByText('Change status:')).not.toBeInTheDocument()
    })
  })
})

// Mobile receipt capture (11-10): the Gigs header has a Capture receipt button for Admins and Managers.
describe('MobileGigList: Capture receipt', () => {
  afterEach(() => { auth.role = 'Admin' })
  it.each([['Admin', true], ['Manager', true], ['Staff', false], ['Viewer', false]])('%s sees it: %s', async (role, shown) => {
    auth.role = role
    vi.mocked(getGigsForOrganization).mockResolvedValueOnce([] as any)
    render(<MobileGigList onViewGig={vi.fn()} />)
    await screen.findByRole('heading', { name: 'Gigs' })
    expect(!!screen.queryByRole('button', { name: 'Capture receipt' })).toBe(shown)
  })
})

// A19: the new-gig sheet's fields are named by their labels.
describe('MobileGigList new-gig sheet: labelled fields (A19)', () => {
  it('names the title and notes fields, and the status, date and participants groups', async () => {
    render(<MobileGigList onViewGig={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('Summer Festival')).toBeInTheDocument())
    const plus = screen.getAllByRole('button').find(btn => btn.querySelector('svg.lucide-plus'))!
    fireEvent.click(plus)
    expect(screen.getByLabelText('Title *')).toHaveAttribute('placeholder', 'Gig title')
    expect(screen.getByLabelText('Notes')).toHaveAttribute('placeholder', 'Optional notes…')
    for (const name of ['Status', 'Date & Time', 'Participants']) {
      expect(screen.getByRole('group', { name })).toBeInTheDocument()
    }
  })
})

// A19: the participant pickers' options can be chosen from the keyboard.
describe('MobileGigList new-gig sheet: participant pickers from the keyboard (A19)', () => {
  it('Enter on a role or an organization chooses it', async () => {
    vi.mocked(searchOrganizations).mockResolvedValue([{ id: 'o1', name: 'Hall One' }] as any)
    render(<MobileGigList onViewGig={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('Summer Festival')).toBeInTheDocument())
    fireEvent.click(screen.getAllByRole('button').find(btn => btn.querySelector('svg.lucide-plus'))!)
    fireEvent.click(screen.getByRole('button', { name: /Add Participant/ }))
    fireEvent.click(screen.getByRole('button', { name: /Select role/ }))
    const roles = screen.getByRole('listbox', { name: 'Roles' })
    const firstRole = within(roles).getAllByRole('option')[0]
    const roleName = firstRole.textContent!
    fireEvent.keyDown(firstRole, { key: 'Enter' })
    expect(screen.queryByRole('listbox', { name: 'Roles' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: roleName })).toBeInTheDocument()
    fireEvent.change(screen.getByPlaceholderText('Search organizations…'), { target: { value: 'Hall' } })
    const org = await screen.findByRole('option', { name: 'Hall One' }, { timeout: 2000 })
    fireEvent.keyDown(org, { key: 'Enter' })
    expect(screen.getByPlaceholderText('Search organizations…')).toHaveValue('Hall One')
    expect(screen.queryByRole('listbox', { name: 'Organizations' })).not.toBeInTheDocument()
  })
})

// A10 characterization: the new gig's add-participant organization search.
describe('MobileGigList: organization search in New Gig (A10 characterization)', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    auth.role = 'Admin'
    vi.mocked(getGigsForOrganization).mockResolvedValue(mockGigs)
    const { searchOrganizations } = await import('../../services/organization.service')
    vi.mocked(searchOrganizations).mockImplementation(async (f: any) => [
      { id: `o-${f.search}-${f.type ?? 'any'}`, name: `${f.search} (${f.type ?? 'any'})` } as any,
    ])
  })

  const openSearch = async () => {
    render(<MobileGigList onViewGig={vi.fn()} />)
    await screen.findByText('Summer Festival')
    fireEvent.click(screen.getByRole('button', { name: 'New gig' }))
    fireEvent.click(await screen.findByText('Add Participant'))
    return screen.findByPlaceholderText('Search organizations…')
  }

  it('searches what was typed, then again by type once a role is picked', async () => {
    const { searchOrganizations } = await import('../../services/organization.service')
    const box = await openSearch()
    fireEvent.change(box, { target: { value: 'Hall' } })
    expect(await screen.findByText('Hall (any)', {}, { timeout: 1000 })).toBeInTheDocument()
    expect(searchOrganizations).toHaveBeenCalledWith({ search: 'Hall' })
    fireEvent.click(screen.getByText('Select role…'))
    fireEvent.click((await screen.findAllByText('Venue')).find((el) => el.tagName === 'LI')!)
    expect(await screen.findByText('Hall (Venue)', {}, { timeout: 1000 })).toBeInTheDocument()
  })

  it('clearing the box clears the results', async () => {
    const box = await openSearch()
    fireEvent.change(box, { target: { value: 'Hall' } })
    expect(await screen.findByText('Hall (any)', {}, { timeout: 1000 })).toBeInTheDocument()
    fireEvent.change(box, { target: { value: '' } })
    await waitFor(() => expect(screen.queryByText('Hall (any)')).not.toBeInTheDocument())
  })
})

// Plan #477 (Cameron 12-08): the search is still there when coming back from a gig.
describe('MobileGigList: remembers its search while in the app (#477)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    sessionStorage.clear()
    vi.mocked(getGigsForOrganization).mockResolvedValue(mockGigs as any)
  })

  it('shows the search again after opening a gig and coming back', async () => {
    const first = render(<MobileGigList onViewGig={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('Summer Festival')).toBeInTheDocument())
    fireEvent.change(screen.getByPlaceholderText('Search gigs...'), { target: { value: 'Summer' } })
    first.unmount()

    render(<MobileGigList onViewGig={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('Summer Festival')).toBeInTheDocument())
    expect(screen.getByPlaceholderText('Search gigs...')).toHaveValue('Summer')
    expect(screen.queryByText('Past Concert')).not.toBeInTheDocument()
  })

  it('forgets the search once it is cleared', async () => {
    const first = render(<MobileGigList onViewGig={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('Summer Festival')).toBeInTheDocument())
    fireEvent.change(screen.getByPlaceholderText('Search gigs...'), { target: { value: 'Summer' } })
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    first.unmount()

    render(<MobileGigList onViewGig={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('Summer Festival')).toBeInTheDocument())
    expect(screen.getByPlaceholderText('Search gigs...')).toHaveValue('')
  })

  it('does not carry the search to another organization', async () => {
    sessionStorage.setItem('gw.gigListView.user-1.org-9', JSON.stringify({ search: 'Summer' }))
    render(<MobileGigList onViewGig={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('Summer Festival')).toBeInTheDocument())
    expect(screen.getByPlaceholderText('Search gigs...')).toHaveValue('')
    expect(sessionStorage.getItem('gw.gigListView.user-1.org-9')).toBeNull()
  })
})

// Plan #477: a gig opened from the phone list remembers the order it was shown in.
describe('MobileGigList: records the order a gig was opened from (#477)', () => {
  const day = 86_400_000
  const mk = (id: string, title: string, offsetDays: number) => ({
    ...mockGigs[0], id, title, tags: [],
    start: new Date(Date.now() + offsetDays * day).toISOString(), end: new Date(Date.now() + offsetDays * day + 3_600_000).toISOString(),
  })
  const later = mk('up-2', 'Later Show', 5)
  const sooner = mk('up-1', 'Sooner Show', 2)
  const recent = mk('past-1', 'Recent Show', -2)
  const old = mk('past-2', 'Old Show', -9)

  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    sessionStorage.clear()
    vi.mocked(getGigsForOrganization).mockResolvedValue([later, old, sooner, recent] as any)
  })

  it('records the gigs as shown: Upcoming nearest first, then Past newest first', async () => {
    const onViewGig = vi.fn()
    render(<MobileGigList onViewGig={onViewGig} />)
    await waitFor(() => expect(screen.getByText('Sooner Show')).toBeInTheDocument())
    fireEvent.click(screen.getByText('Later Show'))
    expect(onViewGig).toHaveBeenCalledWith('up-2')
    expect(readGigNavContext('user-1', 'org-1')).toEqual(['up-1', 'up-2', 'past-1', 'past-2'])
  })

  it('records only what the search leaves', async () => {
    render(<MobileGigList onViewGig={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('Sooner Show')).toBeInTheDocument())
    fireEvent.change(screen.getByPlaceholderText('Search gigs...'), { target: { value: 'show' } })
    fireEvent.change(screen.getByPlaceholderText('Search gigs...'), { target: { value: 'er show' } })
    fireEvent.click(screen.getByText('Sooner Show'))
    expect(readGigNavContext('user-1', 'org-1')).toEqual(['up-1', 'up-2'])
  })
})

