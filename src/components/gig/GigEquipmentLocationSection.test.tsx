import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithQuery as render } from '../../test/renderWithQuery';
import GigEquipmentLocationSection from './GigEquipmentLocationSection';
import { getGigEquipmentLines, type EquipmentLine } from '../../services/inventoryManagement.service';

vi.mock('../../services/inventoryManagement.service', () => ({ getGigEquipmentLines: vi.fn() }));
vi.mock('../inventory/SetLocationDialog', () => ({
  default: ({ open, title, lines }: any) => (open ? <div role="dialog" aria-label={title}>{lines.map((l: any) => <span key={`${l.kit_id}${l.asset_id}`}>{l.name}</span>)}</div> : null),
}));

const line = (over: Partial<EquipmentLine>): EquipmentLine => ({
  gig_id: 'g1', gig_title: 'Spring Gala', kit_id: 'k1', kit_name: 'FOH Rack', is_container: false, asset_id: 'a1', name: 'Amp', tag_number: 'A-1',
  quantity: 1, lot_of: null, status: 'Checked Out', location: 'Dock', ...over,
});
const lines = [
  line({}),
  line({ asset_id: 'a2', name: 'Mixer', tag_number: null, status: null, location: null }),
  line({ kit_id: 'case', kit_name: 'Road Case', is_container: true, asset_id: null, name: 'Road Case', tag_number: null, status: 'On Site', location: 'Stage' }),
];

const setup = (canEdit = true) => render(<GigEquipmentLocationSection organizationId="org-1" userId="user-1" gigId="g1" gigTitle="Spring Gala" canEdit={canEdit} />);

beforeEach(() => {
  vi.clearAllMocks();
  (getGigEquipmentLines as any).mockResolvedValue(lines);
});

describe('GigEquipmentLocationSection (E2: the gig’s Equipment tab)', () => {
  it('lists each kit with where its pieces are, and "Not tracked" for what was never scanned', async () => {
    setup();
    expect(await screen.findByRole('heading', { name: /^Equipment locations/ })).toBeInTheDocument();
    expect(screen.getByText('FOH Rack')).toBeInTheDocument();
    expect(screen.getByText('Road Case')).toBeInTheDocument();
    expect(screen.getByText(/Checked Out @ Dock/)).toBeInTheDocument();
    expect(screen.getByText(/On Site @ Stage/)).toBeInTheDocument();
    expect(screen.getByText(/Not tracked/)).toBeInTheDocument();
  });

  it('"Set location" on a kit opens the dialog with just that kit’s lines', async () => {
    setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Set location for FOH Rack' }));
    const dialog = await screen.findByRole('dialog', { name: 'Set location: FOH Rack' });
    expect(dialog).toHaveTextContent('Amp');
    expect(dialog).toHaveTextContent('Mixer');
    expect(dialog).not.toHaveTextContent('Road Case');
  });

  it('"Set location for all" opens it with everything at the gig', async () => {
    setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Set location for all' }));
    const dialog = await screen.findByRole('dialog', { name: 'Set location for all equipment at Spring Gala' });
    expect(dialog).toHaveTextContent('Amp');
    expect(dialog).toHaveTextContent('Mixer');
    expect(dialog).toHaveTextContent('Road Case');
  });

  it('is for Admins and Managers only: nothing shows for anyone else', async () => {
    setup(false);
    await waitFor(() => expect(getGigEquipmentLines).not.toHaveBeenCalled());
    expect(screen.queryByRole('heading', { name: /^Equipment locations/ })).not.toBeInTheDocument();
  });

  it('shows nothing for a gig with no equipment', async () => {
    (getGigEquipmentLines as any).mockResolvedValue([]);
    setup();
    await waitFor(() => expect(getGigEquipmentLines).toHaveBeenCalled());
    expect(screen.queryByRole('heading', { name: /^Equipment locations/ })).not.toBeInTheDocument();
  });
});
