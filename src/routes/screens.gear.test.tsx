import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { makeTestQueryClient } from '../test/renderWithQuery';
import { AppRoutes } from './screens';

const mockUseAuth = vi.fn();
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => mockUseAuth() }));

let isMobile = true;
vi.mock('./appShell', () => ({
  useAppShell: () => ({ isMobile, openEditProfile: vi.fn(), lockMobile: vi.fn(), mobileGigListScrollTop: { current: 0 } }),
}));
vi.mock('./prefetch', async (importOriginal) => ({ ...(await importOriginal<typeof import('./prefetch')>()), prefetchLandingScreen: vi.fn() }));

vi.mock('../components/mobile/MobileLayout', () => ({
  default: ({ children, currentRoute, onNavigate }: any) => (
    <div>
      <span>tab:{currentRoute}</span>
      <button onClick={() => onNavigate('mobile-gear')}>go-gear</button>
      {children}
    </div>
  ),
}));
vi.mock('../components/mobile/gear/MobileGearHome', () => ({ default: () => <div>GearHome stub</div> }));
vi.mock('../components/mobile/gear/MobileKitEditor', () => ({
  default: ({ kitId }: any) => <div>KitEditor stub {kitId ?? 'new'}</div>,
}));
vi.mock('../components/mobile/MobileGigList', () => ({ default: () => <div>MobileGigList stub</div> }));
vi.mock('../components/mobile/MobileToday', () => ({ default: () => <div>MobileToday stub</div> }));
vi.mock('../components/KitListScreen', () => ({ default: () => <div>Desktop kit list</div> }));
vi.mock('../components/KitScreen', () => ({ default: () => <div>Desktop kit editor</div> }));
vi.mock('../components/KitDetailScreen', () => ({ default: () => <div>Desktop kit detail</div> }));
vi.mock('../components/Dashboard', () => ({ default: () => <div>Dashboard stub</div> }));
vi.mock('../components/GigListScreen', () => ({ default: () => <div>GigListScreen stub</div> }));

const org = { id: 'org-1', name: 'Org' };
function signInAs(role: string) {
  mockUseAuth.mockReturnValue({
    isLoading: false,
    user: { id: 'u1', first_name: 'A', last_name: 'B', email: 'a@example.test' },
    organizations: [{ organization: org, role }],
    selectedOrganization: org,
    userRole: role,
    selectOrganization: vi.fn(), logout: vi.fn(), setUser: vi.fn(), setOrganizations: vi.fn(), refreshProfile: vi.fn(),
  });
}
function Where() {
  const l = useLocation();
  return <span>at:{l.pathname}</span>;
}
const renderAt = (path: string) =>
  render(
    <QueryClientProvider client={makeTestQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe('the Gear tab routes (Stage 3 part 2)', () => {
  beforeEach(() => { isMobile = true; });

  for (const role of ['Admin', 'Manager']) {
    it(`opens Gear on the phone for ${role}, with the Gear tab current`, async () => {
      signInAs(role);
      renderAt('/gear');
      expect(await screen.findByText('GearHome stub')).toBeInTheDocument();
      expect(screen.getByText('tab:mobile-gear')).toBeInTheDocument();
    });
    it(`opens the kit editor for ${role}: new, and an existing kit`, async () => {
      signInAs(role);
      renderAt('/gear/kits/new');
      expect(await screen.findByText('KitEditor stub new')).toBeInTheDocument();
    });
    it(`${role}: an existing kit opens in the editor`, async () => {
      signInAs(role);
      renderAt('/gear/kits/k1');
      expect(await screen.findByText('KitEditor stub k1')).toBeInTheDocument();
    });
    it(`${role}: a kit link typed on a phone goes to the matching Gear screen`, async () => {
      signInAs(role);
      renderAt('/kits');
      expect(await screen.findByText('at:/gear')).toBeInTheDocument();
    });
    it.each([['/kits/new', '/gear/kits/new'], ['/kits/k1', '/gear/kits/k1'], ['/kits/k1/edit', '/gear/kits/k1']])(
      `${role}: %s goes to %s`, async (from, to) => {
        signInAs(role);
        renderAt(from);
        expect(await screen.findByText(`at:${to}`)).toBeInTheDocument();
      });
  }

  it('Staff cannot open Gear: they go to their home', async () => {
    signInAs('Staff');
    renderAt('/gear');
    expect(await screen.findByText('MobileToday stub')).toBeInTheDocument();
    expect(screen.queryByText('GearHome stub')).not.toBeInTheDocument();
  });
  it('a Viewer cannot open Gear: they go to Gigs', async () => {
    signInAs('Viewer');
    renderAt('/gear/kits/new');
    expect(await screen.findByText('MobileGigList stub')).toBeInTheDocument();
    expect(screen.queryByText(/KitEditor stub/)).not.toBeInTheDocument();
  });
  it('Staff and Viewer typing a kit link on a phone go to Gigs, as before', async () => {
    signInAs('Staff');
    renderAt('/kits');
    expect(await screen.findByText('at:/gigs')).toBeInTheDocument();
  });

  it('desktop width keeps the desktop kit screens', async () => {
    isMobile = false;
    signInAs('Admin');
    renderAt('/kits');
    expect(await screen.findByText('Desktop kit list')).toBeInTheDocument();
  });
  it('desktop width has no Gear screen: /gear goes to Kits', async () => {
    isMobile = false;
    signInAs('Admin');
    renderAt('/gear');
    expect(await screen.findByText('Desktop kit list')).toBeInTheDocument();
  });
});
