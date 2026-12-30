import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithQuery as render } from '../../test/renderWithQuery';
import KitTrackingCard from './KitTrackingCard';
import { getKitTrackingDetail } from '../../services/inventoryManagement.service';

vi.mock('../../services/inventoryManagement.service', () => ({ getKitTrackingDetail: vi.fn() }));
vi.mock('../../services/kitGigs.service', () => ({ getKitUpcomingGigs: vi.fn() }));

const now = (over: Record<string, unknown> = {}) => ({ status: 'On Site', location: 'Stage', gigId: 'g1', gigTitle: 'Spring Gala', ...over });
const setup = () => render(<KitTrackingCard organizationId="org-1" kitId="k1" isContainer={false} />);

beforeEach(() => {
  vi.clearAllMocks();
  (getKitTrackingDetail as any).mockResolvedValue(now());
});

describe('KitTrackingCard: one line of current status', () => {
  it('says where the kit is now and at which gig, in one line', async () => {
    setup();
    expect(await screen.findByRole('heading', { name: 'Tracking' })).toBeInTheDocument();
    const line = await screen.findByTestId('kit-tracking-now');
    expect(line).toHaveTextContent('On Site');
    expect(line).toHaveTextContent('Stage');
    expect(line).toHaveTextContent('at Spring Gala');
  });

  it('asks for the kit’s status only, with its case rule', async () => {
    render(<KitTrackingCard organizationId="org-1" kitId="k1" isContainer />);
    await screen.findByTestId('kit-tracking-now');
    expect(getKitTrackingDetail).toHaveBeenCalledWith('org-1', 'k1', true);
  });

  it('says so for a kit that has never been scanned', async () => {
    (getKitTrackingDetail as any).mockResolvedValue(now({ status: null, location: null, gigId: null, gigTitle: null }));
    setup();
    expect(await screen.findByText('Not tracked yet')).toBeInTheDocument();
  });

  it('says a kit that came home is at no gig', async () => {
    (getKitTrackingDetail as any).mockResolvedValue(now({ status: 'In Warehouse', location: 'Garage', gigId: null, gigTitle: null }));
    setup();
    const line = await screen.findByTestId('kit-tracking-now');
    expect(line).toHaveTextContent('In Warehouse');
    expect(line).toHaveTextContent('Garage');
    expect(line).not.toHaveTextContent('at ');
  });

  it('has no last-scanned time, history, pieces table or gigs list', async () => {
    setup();
    await screen.findByTestId('kit-tracking-now');
    for (const text of ['Where its pieces are', 'Not with the kit', 'Gigs', 'History', 'Not scanned for this gig', 'Whole kit']) {
      expect(screen.queryByText(text)).not.toBeInTheDocument();
    }
    expect(screen.queryByText(/Last scanned/)).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Show all/ })).not.toBeInTheDocument();
  });

  it('shows nothing when tracking can not be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    (getKitTrackingDetail as any).mockRejectedValue(new Error('down'));
    setup();
    await vi.waitFor(() => expect(getKitTrackingDetail).toHaveBeenCalled());
    expect(screen.queryByText("Couldn't load tracking.")).not.toBeInTheDocument();
  });
});
