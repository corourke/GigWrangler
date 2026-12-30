import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, within } from '@testing-library/react';
import { renderWithQuery as render } from '../../test/renderWithQuery';
import KitTrackingCard from './KitTrackingCard';
import { getKitTrackingDetail } from '../../services/inventoryManagement.service';
import { getKitUpcomingGigs } from '../../services/kitGigs.service';

vi.mock('../../services/inventoryManagement.service', () => ({ getKitTrackingDetail: vi.fn() }));
vi.mock('../../services/kitGigs.service', () => ({ getKitUpcomingGigs: vi.fn() }));

const assets = [{ id: 'u1', label: 'Amp (#A-1)' }, { id: 'u2', label: 'Mixer' }];
const history = (n: number) => Array.from({ length: n }, (_, i) => ({
  id: `h${i}`, scanned_at: `2026-10-${String(20 - i).padStart(2, '0')}T10:00:00Z`, status: 'On Site', location: 'Stage', gigTitle: 'Spring Gala',
  what: i === 0 ? 'Whole kit' : `Item ${i}`, quantity: 1, scannedBy: 'Sam Lee', notes: null,
}));
const detail = (over: Record<string, unknown> = {}) => ({
  summary: { status: 'On Site', location: 'Stage', gigId: 'g1', gigTitle: 'Spring Gala', lastScannedAt: '2026-10-20T10:00:00Z' },
  pieces: [
    { asset_id: 'u1', status: 'On Site', location: 'Stage', gigTitle: 'Spring Gala', kitName: 'FOH Rack', withKit: true, scannedAt: '2026-10-20T10:00:00Z' },
    { asset_id: 'u2', status: 'Checked Out', location: 'Dock', gigTitle: 'Fall Ball', kitName: 'Other Rack', withKit: false, scannedAt: '2026-10-21T10:00:00Z' },
  ],
  byGig: new Map([['g1', { status: 'On Site', location: 'Stage' }]]),
  history: history(3),
  ...over,
});
const gigs = [
  { assignmentId: 'a1', gigId: 'g1', title: 'Spring Gala', start: '2026-12-30T18:00:00Z', end: '2026-12-30T23:00:00Z' },
  { assignmentId: 'a2', gigId: 'g3', title: 'Winter Ball', start: '2027-01-15T18:00:00Z', end: '2027-01-15T23:00:00Z' },
];

const setup = () => render(<KitTrackingCard organizationId="org-1" kitId="k1" isContainer={false} assets={assets} />);

beforeEach(() => {
  vi.clearAllMocks();
  (getKitTrackingDetail as any).mockResolvedValue(detail());
  (getKitUpcomingGigs as any).mockResolvedValue(gigs);
});

describe('KitTrackingCard (E4: Inventory Tracking for a kit)', () => {
  it('says where the kit is now, at which gig, and when it was last scanned', async () => {
    setup();
    expect(await screen.findByRole('heading', { name: 'Tracking' })).toBeInTheDocument();
    const now = await screen.findByTestId('kit-tracking-now');
    expect(now).toHaveTextContent('On Site');
    expect(now).toHaveTextContent('Stage');
    expect(now).toHaveTextContent('at Spring Gala');
    expect(now).toHaveTextContent('Last scanned');
  });

  it('says so for a kit that has never been scanned', async () => {
    (getKitTrackingDetail as any).mockResolvedValue(detail({
      summary: { status: null, location: null, gigId: null, gigTitle: null, lastScannedAt: null }, pieces: [], history: [], byGig: new Map(),
    }));
    setup();
    expect(await screen.findByText('Not tracked yet')).toBeInTheDocument();
    expect(screen.queryByText('History')).not.toBeInTheDocument();
  });

  it('says a kit that came home is at no gig', async () => {
    (getKitTrackingDetail as any).mockResolvedValue(detail({ summary: { status: 'In Warehouse', location: 'Garage', gigId: null, gigTitle: null, lastScannedAt: '2026-10-20T10:00:00Z' } }));
    setup();
    const now = await screen.findByTestId('kit-tracking-now');
    expect(now).toHaveTextContent('In Warehouse');
    expect(now).not.toHaveTextContent('at ');
  });

  it('lists where each unit and lot is, and flags one that is not with the kit', async () => {
    setup();
    const pieces = await screen.findByRole('table', { name: 'Where its pieces are' });
    const amp = within(pieces).getByText('Amp (#A-1)').closest('tr')!;
    expect(amp).toHaveTextContent('On Site');
    expect(amp).toHaveTextContent('Stage');
    expect(amp).not.toHaveTextContent('Not with the kit');
    const mixer = within(pieces).getByText('Mixer').closest('tr')!;
    expect(mixer).toHaveTextContent('Checked Out');
    expect(mixer).toHaveTextContent('Dock');
    expect(mixer).toHaveTextContent('Fall Ball');
    expect(mixer).toHaveTextContent('Not with the kit');
  });

  it('lists the kit’s upcoming gigs with where it is for each', async () => {
    setup();
    const list = await screen.findByRole('list', { name: 'Gigs using this kit' });
    expect(within(list).getByText('Spring Gala').closest('li')).toHaveTextContent('On Site @ Stage');
    expect(within(list).getByText('Winter Ball').closest('li')).toHaveTextContent('Not scanned for this gig');
  });

  it('shows the history newest first, and the rest on request', async () => {
    (getKitTrackingDetail as any).mockResolvedValue(detail({ history: history(14) }));
    setup();
    const list = await screen.findByRole('list', { name: 'History' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(10);
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('Whole kit');
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('Sam Lee');
    fireEvent.click(screen.getByRole('button', { name: 'Show all 14' }));
    expect(within(screen.getByRole('list', { name: 'History' })).getAllByRole('listitem')).toHaveLength(14);
  });

  it('leaves out the pieces table for a case, which is tracked as one thing', async () => {
    render(<KitTrackingCard organizationId="org-1" kitId="k1" isContainer assets={assets} />);
    await screen.findByTestId('kit-tracking-now');
    expect(screen.queryByRole('table', { name: 'Where its pieces are' })).not.toBeInTheDocument();
  });

  it('asks about the kit’s own units and lots', async () => {
    setup();
    await screen.findByTestId('kit-tracking-now');
    expect(getKitTrackingDetail).toHaveBeenCalledWith('org-1', 'k1', ['u1', 'u2'], false);
    expect(getKitUpcomingGigs).toHaveBeenCalledWith('k1', 'org-1');
  });

  it('shows the rest of the page when the tracking read fails', async () => {
    (getKitTrackingDetail as any).mockRejectedValue(new Error('x'));
    setup();
    expect(await screen.findByText("Couldn't load tracking.")).toBeInTheDocument();
  });
});
