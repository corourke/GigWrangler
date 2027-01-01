import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { AppRoutes } from './screens';

const mockUseAuth = vi.fn();
vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('./appShell', () => ({
  useAppShell: () => ({
    isMobile: false,
    openEditProfile: vi.fn(),
    lockMobile: vi.fn(),
    mobileGigListScrollTop: { current: 0 },
  }),
}));

// Keep the sign-in landing prefetch out of the way
vi.mock('./prefetch', async (importOriginal) => ({ ...(await importOriginal<typeof import('./prefetch')>()), prefetchLandingScreen: vi.fn() }));

vi.mock('../components/OrganizationSelectionScreen', () => ({
  default: () => <div>OrganizationSelectionScreen stub</div>,
}));
vi.mock('../components/Dashboard', () => ({
  default: () => <div>Dashboard stub</div>,
}));
// Stands in for the gig page: its Next button reports the mode the page is really in (#477).
const stepMode = vi.hoisted(() => ({ editing: false }));
vi.mock('../components/gig/GigPage', () => ({
  default: ({ gigId, onOpenGig }: { gigId: string; onOpenGig?: (id: string, editing: boolean) => void }) => (
    <button onClick={() => onOpenGig?.('g2', stepMode.editing)}>step from {gigId}</button>
  ),
}));
vi.mock('../components/GigListScreen', () => ({
  default: () => <div>GigListScreen stub</div>,
}));

vi.mock('../components/AssetScreen', () => ({
  default: () => <div>AssetScreen stub</div>,
}));
vi.mock('../components/ImportScreen', () => ({ default: () => <div>ImportScreen stub</div> }));
vi.mock('../components/FinancialsScreen', () => ({
  default: () => <div>FinancialsScreen stub</div>,
}));

// The screen fails with a chunk-load error, as a lazy screen whose chunk failed to fetch does when
// React renders it. (A module whose default export throws on read no longer works: React 19 also
// reads it for its dev tools, outside render, and that error goes unhandled.)
vi.mock('../components/TeamScreen', () => ({
  default: (): never => {
    throw new TypeError('Failed to fetch dynamically imported module: /assets/TeamScreen-x.js');
  },
}));

const org = { id: 'org-1', name: 'Org' };

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe('AppRoutes lazy screens', () => {
  beforeEach(() => {
    mockUseAuth.mockReturnValue({
      isLoading: false,
      user: { id: 'u1', first_name: 'A', last_name: 'B', email: 'a@b.c' },
      organizations: [{ organization: org, role: 'Admin' }],
      selectedOrganization: org,
      userRole: 'Admin',
      selectOrganization: vi.fn(),
      logout: vi.fn(),
      setUser: vi.fn(),
      setOrganizations: vi.fn(),
      refreshProfile: vi.fn(),
    });
  });

  it('shows the loading fallback first, then the screen once its chunk loads', async () => {
    renderAt('/dashboard');
    // Lazy: the screen is not in the first paint, the Suspense fallback is
    expect(screen.queryByText('Dashboard stub')).not.toBeInTheDocument();
    expect(await screen.findByText('Dashboard stub')).toBeInTheDocument();
  });

  // A17: the organization picker (and the app header it brings) stays out of the entry chunk.
  it('lazy-loads the organization picker the same way', async () => {
    renderAt('/org-selection');
    expect(screen.queryByText('OrganizationSelectionScreen stub')).not.toBeInTheDocument();
    expect(await screen.findByText('OrganizationSelectionScreen stub')).toBeInTheDocument();
  });

  it('lazy-loads the gig list the same way', async () => {
    renderAt('/gigs');
    expect(screen.queryByText('GigListScreen stub')).not.toBeInTheDocument();
    expect(await screen.findByText('GigListScreen stub')).toBeInTheDocument();
  });

  it('repairs and reloads once, then offers a reload, when a screen chunk fails to load', async () => {
    const swallow = (e: ErrorEvent) => e.preventDefault();
    window.addEventListener('error', swallow);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const originalLocation = window.location;
    const reload = vi.fn();
    Object.defineProperty(window, 'location', { configurable: true, value: { ...originalLocation, reload } });
    try {
      const first = renderAt('/team');
      expect(await screen.findByText('Updating the app…')).toBeInTheDocument();
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
      first.unmount();

      // Still failing after that reload: no second automatic reload
      renderAt('/team');
      expect(await screen.findByRole('button', { name: 'Reload' })).toBeInTheDocument();
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
      consoleError.mockRestore();
      window.removeEventListener('error', swallow);
    }
  });
});

// #226 item 8: Staff and Viewer opening a manage-only URL are sent to their
// landing page (the same canManage rule the menus use), never shown the form.
describe('AppRoutes manage-only URLs', () => {
  const paths: [string, string][] = [
    ['/assets/new', 'AssetScreen stub'],
    ['/assets/a1/edit', 'AssetScreen stub'],
    ['/financials', 'FinancialsScreen stub'],
    ['/import', 'ImportScreen stub'],
  ];
  const landing: Record<string, string> = { Staff: 'Dashboard stub', Viewer: 'GigListScreen stub' };

  function signInAs(role: string) {
    mockUseAuth.mockReturnValue({
      isLoading: false,
      user: { id: 'u1', first_name: 'A', last_name: 'B', email: 'a@b.c' },
      organizations: [{ organization: org, role }],
      selectedOrganization: org,
      userRole: role,
      selectOrganization: vi.fn(),
      logout: vi.fn(),
      setUser: vi.fn(),
      setOrganizations: vi.fn(),
      refreshProfile: vi.fn(),
    });
  }

  for (const [path, stub] of paths) {
    for (const role of ['Staff', 'Viewer']) {
      it(`sends ${role} away from ${path} to their landing page`, async () => {
        signInAs(role);
        renderAt(path);
        expect(await screen.findByText(landing[role])).toBeInTheDocument();
        expect(screen.queryByText(stub)).not.toBeInTheDocument();
      });
    }
    for (const role of ['Admin', 'Manager']) {
      it(`lets ${role} open ${path}`, async () => {
        signInAs(role);
        renderAt(path);
        expect(await screen.findByText(stub)).toBeInTheDocument();
      });
    }
  }
});

// Plan #477: Next / Previous open the next gig in the mode the page is in, not the one the address names.
describe('AppRoutes: Next and Previous on the gig page (#477)', () => {
  function Where() {
    const l = useLocation();
    return <div data-testid="where">{l.pathname}{l.search}</div>;
  }
  const stepFrom = async (path: string, editing: boolean) => {
    stepMode.editing = editing;
    render(
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
        <Where />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /^step from/ }));
  };

  beforeEach(() => {
    mockUseAuth.mockReturnValue({
      isLoading: false,
      user: { id: 'u1', first_name: 'A', last_name: 'B', email: 'a@b.c' },
      organizations: [{ organization: { id: 'org-1', name: 'Org', roles: ['Production'] }, role: 'Admin' }],
      selectedOrganization: { id: 'org-1', name: 'Org', roles: ['Production'] },
      userRole: 'Admin',
      selectOrganization: vi.fn(),
      logout: vi.fn(),
      setUser: vi.fn(),
      setOrganizations: vi.fn(),
      refreshProfile: vi.fn(),
    });
  });

  it('opens the next gig in edit mode when the page is editing, though the address has no /edit', async () => {
    await stepFrom('/gigs/g1', true);
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/gigs/g2/edit'));
  });

  it('opens the next gig in view mode when the page is viewing, though the address says /edit', async () => {
    await stepFrom('/gigs/g1/edit', false);
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/gigs/g2'));
  });

  it('keeps the open tab and any ?from=calendar', async () => {
    await stepFrom('/gigs/g1/financials?from=calendar', false);
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/gigs/g2/financials?from=calendar'));
  });
});

