import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithQuery as render } from '../../test/renderWithQuery';
import KitTrackingCard from './KitTrackingCard';
import { getKitTrackingDetail } from '../../services/inventoryManagement.service';
import { getKitPackingAtGig } from '../../services/kitPacking.service';

vi.mock('../../services/inventoryManagement.service', () => ({ getKitTrackingDetail: vi.fn() }));
vi.mock('../../services/kitPacking.service', () => ({ getKitPackingAtGig: vi.fn() }));
vi.mock('../../services/kitGigs.service', () => ({ getKitUpcomingGigs: vi.fn() }));

const now = (over: Record<string, unknown> = {}) => ({ status: 'On Site', location: 'Stage', gigId: 'g1', gigTitle: 'Spring Gala', ...over });
const setup = () => render(<KitTrackingCard organizationId="org-1" kitId="k1" isContainer={false} />);

beforeEach(() => {
  vi.clearAllMocks();
  (getKitTrackingDetail as any).mockResolvedValue(now());
  (getKitPackingAtGig as any).mockResolvedValue(undefined);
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

  it('says the same as the kit list: the pieces lead with "N of M", not just the newest row', async () => {
    (getKitTrackingDetail as any).mockResolvedValue(now({ status: 'In Transit' }));
    (getKitPackingAtGig as any).mockResolvedValue({ total: 15, packed: 9, byStatus: new Map([['On Site', 6], ['In Transit', 3]]), byLocation: new Map() });
    setup();
    const line = await screen.findByTestId('kit-tracking-now');
    await screen.findByText('6 of 15');
    expect(line).toHaveTextContent('On Site');
    expect(line).not.toHaveTextContent('In Transit');
    expect(line).toHaveTextContent('at Spring Gala');
    expect(getKitPackingAtGig).toHaveBeenCalledWith('org-1', 'g1', 'k1');
  });

  it('asks for no packing count for a case (one piece) or a kit at no gig', async () => {
    (getKitTrackingDetail as any).mockResolvedValue(now({ gigId: null, gigTitle: null, status: 'In Warehouse' }));
    setup();
    await screen.findByTestId('kit-tracking-now');
    expect(getKitPackingAtGig).not.toHaveBeenCalled();
    render(<KitTrackingCard organizationId="org-1" kitId="k2" isContainer />);
    await screen.findAllByTestId('kit-tracking-now');
    expect(getKitPackingAtGig).not.toHaveBeenCalled();
  });

  // A kit whose newest scan returned one piece while others are still packed leads with the still-packed pieces.
  it('a partly returned kit leads with the pieces still packed and the gig they are at', async () => {
    (getKitTrackingDetail as any).mockResolvedValue(now({ status: 'In Warehouse', location: 'Garage', gigId: null, gigTitle: null, rowGigId: 'g1', rowGigTitle: 'Spring Gala' }));
    (getKitPackingAtGig as any).mockResolvedValue({ total: 6, packed: 5, byStatus: new Map([['Checked Out', 5]]), byLocation: new Map() });
    setup();
    await screen.findByText('5 of 6');
    const line = screen.getByTestId('kit-tracking-now');
    expect(line).toHaveTextContent('Checked Out');
    expect(line).not.toHaveTextContent('In Warehouse');
    expect(line).toHaveTextContent('at Spring Gala');
    expect(getKitPackingAtGig).toHaveBeenCalledWith('org-1', 'g1', 'k1');
  });

  it('a partly returned kit shows where the packed pieces are, not where the returned piece went', async () => {
    (getKitTrackingDetail as any).mockResolvedValue(now({ status: 'In Warehouse', location: 'Warehouse', gigId: null, gigTitle: null, rowGigId: 'g1', rowGigTitle: 'Spring Gala' }));
    (getKitPackingAtGig as any).mockResolvedValue({ total: 29, packed: 5, byStatus: new Map([['Checked Out', 5]]), byLocation: new Map([['Staging Area', 5]]) });
    setup();
    await screen.findByText('5 of 29');
    const line = screen.getByTestId('kit-tracking-now');
    expect(line).toHaveTextContent('Staging Area');
    expect(line).not.toHaveTextContent('Warehouse');
  });

  it('a fully returned kit still says In Warehouse, at no gig, with no count', async () => {
    (getKitTrackingDetail as any).mockResolvedValue(now({ status: 'In Warehouse', location: 'Garage', gigId: null, gigTitle: null, rowGigId: 'g1', rowGigTitle: 'Spring Gala' }));
    (getKitPackingAtGig as any).mockResolvedValue({ total: 6, packed: 0, byStatus: new Map(), byLocation: new Map() });
    setup();
    const line = await screen.findByTestId('kit-tracking-now');
    await vi.waitFor(() => expect(line).toHaveTextContent('In Warehouse'));
    expect(line).not.toHaveTextContent(/ of /);
    expect(line).not.toHaveTextContent('at ');
  });

  it('shows no status until the count arrives, so the newest scan\'s status never flashes', async () => {
    let resolve!: (v: unknown) => void;
    (getKitPackingAtGig as any).mockReturnValue(new Promise((r) => { resolve = r; }));
    setup();
    const line = await screen.findByTestId('kit-tracking-now');
    expect(line).not.toHaveTextContent('On Site');
    expect(line).toHaveTextContent('…');
    resolve({ total: 15, packed: 9, byStatus: new Map([['Checked Out', 9]]), byLocation: new Map() });
    await screen.findByText('9 of 15');
    expect(line).toHaveTextContent('Checked Out');
  });
});
