import { renderWithQuery as render } from '../../test/renderWithQuery'
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, fireEvent } from '@testing-library/react'

vi.mock('../../services/inventoryManagement.service', () => ({
  getItemsByLocation: vi.fn(),
  getActiveGigsWithTracking: vi.fn(),
  getLocationSuggestions: vi.fn().mockResolvedValue([]),
  createManualTrackingRecord: vi.fn(),
  getItemWhereabouts: vi.fn().mockResolvedValue([]),
}));

vi.mock('../../services/equipmentItem.service', () => ({
  getItems: vi.fn().mockResolvedValue([]),
}));

vi.mock('../ui/popover', () => ({
  Popover: ({ children }: any) => <div>{children}</div>,
  PopoverTrigger: ({ children }: any) => <div>{children}</div>,
  PopoverAnchor: ({ children }: any) => <div>{children}</div>,
  PopoverContent: ({ children }: any) => <div>{children}</div>,
}));

vi.mock('../ui/switch', () => ({
  Switch: ({ checked, onCheckedChange, id }: any) => (
    <input
      id={id}
      type="checkbox"
      checked={checked}
      onChange={(e) => onCheckedChange(e.target.checked)}
      data-testid={id}
    />
  ),
}));

vi.mock('../ui/label', () => ({
  Label: ({ children, htmlFor }: any) => <label htmlFor={htmlFor}>{children}</label>,
}));

// An option can be picked (#186: the Item filter): an item's click goes to its own Select.
vi.mock('../ui/select', async () => {
  const { createContext, useContext } = await import('react');
  const Ctx = createContext<(v: string) => void>(() => {});
  return {
  Select: ({ children, value, onValueChange }: any) => (
    <Ctx.Provider value={onValueChange}>
      <div data-testid="select" data-value={value} onClick={() => onValueChange(value)}>
        {children}
      </div>
    </Ctx.Provider>
  ),
  SelectTrigger: ({ children, 'aria-label': ariaLabel, id }: any) => (
    <button role="combobox" aria-label={ariaLabel} id={id}>
      {children}
    </button>
  ),
  SelectValue: ({ placeholder }: any) => <span>{placeholder}</span>,
  SelectContent: ({ children }: any) => <div data-testid="select-content">{children}</div>,
  SelectItem: function SelectItem({ children, value }: any) {
    const change = useContext(Ctx);
    return (
      <div data-testid={`select-item-${value}`} role="option" onClick={(e) => { e.stopPropagation(); change(value); }}>
        {children}
      </div>
    );
  },
  };
});

import {
  getItemsByLocation,
  getActiveGigsWithTracking,
  createManualTrackingRecord,
  getItemWhereabouts,
} from '../../services/inventoryManagement.service';
import { getItems } from '../../services/equipmentItem.service';
import { LocationExplorer } from './LocationExplorer';

vi.mock('./SetLocationDialog', () => ({
  default: ({ open, title, lines }: any) => (open ? <div role="dialog" aria-label={title}>{lines.map((l: any) => <span key={`${l.kit_id}${l.asset_id}`}>{l.name}</span>)}</div> : null),
}));



const mockGigs = [
  {
    id: 'gig-1',
    title: 'Summer Festival',
    start: '2026-06-01T08:00:00Z',
    end: '2026-06-02T22:00:00Z',
    status: 'Booked',
    kit_assignments: [],
  },
  {
    id: 'gig-2',
    title: 'Corporate Event',
    start: '2026-07-01T08:00:00Z',
    end: '2026-07-01T22:00:00Z',
    status: 'Booked',
    kit_assignments: [],
  },
];

// One logical (non-container) kit with a scanned asset, and one container
// kit scanned as a whole — the two shapes LocationExplorer must group and
// render differently (asset indented under its kit vs. a single collapsed line).
const mockItems = [
  {
    kit_id: 'kit-1',
    kit_name: 'Sound Kit A',
    is_container: false,
    asset_id: 'asset-1',
    asset_name: 'Main Speaker',
    tag_number: 'SP-001',
    status: 'On Site',
    location: 'Stage Left',
    gig_id: 'gig-1',
    gig_title: 'Summer Festival',
    scanned_at: '2026-06-01T10:00:00Z',
    scanned_by_name: 'John Doe',
  },
  {
    kit_id: 'kit-2',
    kit_name: 'Lighting Rig B',
    is_container: true,
    asset_id: null,
    asset_name: null,
    tag_number: null,
    status: 'In Transit',
    location: 'Truck 1',
    gig_id: 'gig-1',
    gig_title: 'Summer Festival',
    scanned_at: '2026-06-01T09:00:00Z',
    scanned_by_name: null,
  },
];

const mockPropsAdmin = { organizationId: 'org-1', userId: 'user-1', userRole: 'Admin' as const };

describe('LocationExplorer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (getActiveGigsWithTracking as any).mockResolvedValue(mockGigs);
    (getItemsByLocation as any).mockResolvedValue([]);
  });

  it('renders filter controls', async () => {
    render(<LocationExplorer organizationId="org-1" />);

    expect(screen.getByPlaceholderText('Filter by location...')).toBeInTheDocument();
    expect(screen.getByText('Status Filter')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Filter by gig' })).toBeInTheDocument();
  });

  it('renders status toggles for core statuses', () => {
    render(<LocationExplorer organizationId="org-1" />);

    expect(screen.getByText('On Site')).toBeInTheDocument();
    expect(screen.getByText('In Transit')).toBeInTheDocument();
    expect(screen.getByText('Checked Out')).toBeInTheDocument();
    expect(screen.getByText('In Warehouse')).toBeInTheDocument();
  });

  // Pieces left at a gig on Unload are still out: Locations offers the status, and asks for it by default, so it agrees with Out on gigs.
  it('offers Not Returned as a status, on by default', async () => {
    render(<LocationExplorer organizationId="org-1" />);
    expect(screen.getByText('Not Returned')).toBeInTheDocument();
    await waitFor(() => expect(getItemsByLocation).toHaveBeenCalled());
    const statuses = (getItemsByLocation as any).mock.calls.at(-1)[1].status as string[];
    expect(statuses).toEqual(expect.arrayContaining(['Checked Out', 'In Transit', 'On Site', 'In Warehouse', 'Not Returned']));
  });

  it('lists a piece left at its gig as Not Returned, with the default filters', async () => {
    (getItemsByLocation as any).mockImplementation(async (_org: string, f: any) =>
      (f.status as string[]).includes('Not Returned')
        ? [{ kit_id: 'k1', kit_name: 'Rack', is_container: false, asset_id: 'a1', asset_name: 'Left Amp', tag_number: null, status: 'Not Returned',
            location: null, gig_id: 'gig-1', gig_title: 'Summer Festival', scanned_at: '2026-06-01T09:00:00Z', scanned_by_name: null, quantity: 2 }]
        : []);
    render(<LocationExplorer organizationId="org-1" />);
    expect(await screen.findByText('Left Amp')).toBeInTheDocument();
  });

  it('renders gig options from active gigs', async () => {
    render(<LocationExplorer organizationId="org-1" />);

    await waitFor(() => {
      expect(screen.getByTestId('select-item-gig-1')).toBeInTheDocument();
      expect(screen.getByTestId('select-item-gig-2')).toBeInTheDocument();
    });

    expect(screen.getByText('Summer Festival')).toBeInTheDocument();
    expect(screen.getByText('Corporate Event')).toBeInTheDocument();
  });

  // E3: the gig list is the one Out on gigs uses, so a gig that is cancelled or long past can be picked while equipment is out on it.
  it('offers a cancelled gig with equipment out in the gig filter, marked as cancelled', async () => {
    (getActiveGigsWithTracking as any).mockResolvedValue([
      ...mockGigs,
      { id: 'gig-old', title: 'Old Fair', start: '2026-03-01T08:00:00Z', end: '2026-03-02T22:00:00Z', status: 'Cancelled', in_window: false, out_count: 3, kit_assignments: [] },
    ]);
    render(<LocationExplorer organizationId="org-1" />);
    await waitFor(() => expect(screen.getByTestId('select-item-gig-old')).toBeInTheDocument());
    expect(screen.getByTestId('select-item-gig-old')).toHaveTextContent('Old Fair (Cancelled)');
    expect(screen.getByTestId('select-item-gig-1')).toHaveTextContent('Summer Festival');
    expect(screen.getByTestId('select-item-gig-1')).not.toHaveTextContent('(Cancelled)');
  });

  it('says it is the place-first view', () => {
    render(<LocationExplorer organizationId="org-1" />);
    expect(screen.getByText('Where equipment is, by place')).toBeInTheDocument();
  });

  it('shows empty state when no filters are applied', async () => {
    render(<LocationExplorer organizationId="org-1" />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-spinner')).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('On Site'));
    fireEvent.click(screen.getByText('In Transit'));
    fireEvent.click(screen.getByText('Checked Out'));
    fireEvent.click(screen.getByText('In Warehouse'));
    fireEvent.click(screen.getByText('Not Returned'));

    await waitFor(() => {
      expect(screen.getByText(/Apply filters above/i)).toBeInTheDocument();
    }, { timeout: 3000 });
  });

  it('does not render the results table when no filters are selected', () => {
    render(<LocationExplorer organizationId="org-1" />);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('calls getItemsByLocation with location filter when location is entered', async () => {
    (getItemsByLocation as any).mockResolvedValue(mockItems);

    render(<LocationExplorer organizationId="org-1" />);

    const locationInput = screen.getByPlaceholderText('Filter by location...');
    fireEvent.change(locationInput, { target: { value: 'Stage Left' } });

    await waitFor(() => {
      expect(getItemsByLocation).toHaveBeenCalledWith(
        'org-1',
        expect.objectContaining({ location: 'Stage Left' })
      );
    });
  });

  it('renders results table with correct column headers after filtering', async () => {
    (getItemsByLocation as any).mockResolvedValue(mockItems);

    render(<LocationExplorer organizationId="org-1" />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-spinner')).not.toBeInTheDocument();
    });

    const locationInput = screen.getByPlaceholderText('Filter by location...');
    fireEvent.change(locationInput, { target: { value: 'Stage Left' } });

    await waitFor(() => {
      expect(screen.getAllByRole('table').length).toBeGreaterThan(0);
    }, { timeout: 3000 });

    const table = screen.getAllByRole('table')[0];
    const headers = table.querySelectorAll('th');
    const headerTexts = Array.from(headers).map((h) => h.textContent);
    expect(headerTexts).toContain('Item');
    expect(headerTexts).toContain('Tag #');
    expect(headerTexts).not.toContain('Status');
    expect(headerTexts).not.toContain('Location');
    expect(headerTexts).toContain('Gig');
    expect(headerTexts).toContain('Last Scanned');
  });

  it('groups items by status and location', async () => {
    (getItemsByLocation as any).mockResolvedValue(mockItems);

    render(<LocationExplorer organizationId="org-1" />);

    await waitFor(() => {
      expect(screen.queryByTestId('loading-spinner')).not.toBeInTheDocument();
    });

    const locationInput = screen.getByPlaceholderText('Filter by location...');
    fireEvent.change(locationInput, { target: { value: 'Stage Left' } });

    await waitFor(() => {
      expect(screen.getAllByText('On Site').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Stage Left').length).toBeGreaterThan(0);
      expect(screen.getAllByText('In Transit').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Truck 1').length).toBeGreaterThan(0);
    }, { timeout: 3000 });
  });

  // #186 step 4: a line in maintenance says where; a flagged one says so.
  it('marks a line in maintenance, with its location, and a flagged one', async () => {
    (getItemsByLocation as any).mockResolvedValue([
      { ...mockItems[0], maintenance: 'in', maintenance_location: 'Repair Bench' },
      { ...mockItems[0], asset_id: 'asset-2', asset_name: 'Sub', tag_number: 'SB-1', maintenance: 'flagged' },
    ]);
    render(<LocationExplorer organizationId="org-1" />);
    fireEvent.change(screen.getByPlaceholderText('Filter by location...'), { target: { value: 'Stage Left' } });
    expect(await screen.findByText('In maintenance · Repair Bench', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByText('Flagged to maintenance')).toBeInTheDocument();
  });

  it('renders a non-container kit as a header row with its scanned asset indented beneath', async () => {
    (getItemsByLocation as any).mockResolvedValue(mockItems);

    render(<LocationExplorer organizationId="org-1" />);
    fireEvent.change(screen.getByPlaceholderText('Filter by location...'), { target: { value: 'Stage Left' } });

    await waitFor(() => {
      expect(screen.getByText('Sound Kit A')).toBeInTheDocument();
    }, { timeout: 3000 });

    expect(screen.getByText('Main Speaker')).toBeInTheDocument();
    expect(screen.getByText('SP-001')).toBeInTheDocument();
    expect(screen.getByText('Items')).toBeInTheDocument();
  });

  it('renders a container kit collapsed by default, with no way to see individual contents when none were separately scanned', async () => {
    (getItemsByLocation as any).mockResolvedValue(mockItems);

    render(<LocationExplorer organizationId="org-1" />);
    fireEvent.change(screen.getByPlaceholderText('Filter by location...'), { target: { value: 'Truck 1' } });

    await waitFor(() => {
      expect(screen.getByText('Lighting Rig B')).toBeInTheDocument();
    }, { timeout: 3000 });

    expect(screen.getByText('Container')).toBeInTheDocument();
    // No expand toggle — this container's only tracking row is its own kit-level row.
    expect(screen.queryByLabelText('Expand container contents')).not.toBeInTheDocument();
  });

  it('expands a container to reveal individually-scanned contents, and collapses again', async () => {
    const itemsWithContainerChild = [
      ...mockItems,
      {
        kit_id: 'kit-2',
        kit_name: 'Lighting Rig B',
        is_container: true,
        asset_id: 'asset-2',
        asset_name: 'LED Par',
        tag_number: 'LED-1',
        status: 'In Transit',
        location: 'Truck 1',
        gig_id: 'gig-1',
        gig_title: 'Summer Festival',
        scanned_at: '2026-06-01T09:05:00Z',
        scanned_by_name: null,
      },
    ];
    (getItemsByLocation as any).mockResolvedValue(itemsWithContainerChild);

    render(<LocationExplorer organizationId="org-1" />);
    fireEvent.change(screen.getByPlaceholderText('Filter by location...'), { target: { value: 'Truck 1' } });

    await waitFor(() => {
      expect(screen.getByLabelText('Expand container contents')).toBeInTheDocument();
    }, { timeout: 3000 });

    expect(screen.queryByText('LED Par')).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Expand container contents'));
    expect(screen.getByText('LED Par')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Collapse container contents'));
    expect(screen.queryByText('LED Par')).not.toBeInTheDocument();
  });

  it('lists every item of a container whose contents sit apart from the case, under a "Contents" heading (#255)', async () => {
    // A case-only record moved the case elsewhere; its contents' own newest rows are here,
    // so this place has no row for the case itself. No item may be promoted to stand in for it.
    const contentsOnly = ['LED Par', 'LED Wash'].map((name, i) => ({
      kit_id: 'kit-2',
      kit_name: 'Lighting Rig B',
      is_container: true,
      asset_id: `asset-c${i}`,
      asset_name: name,
      tag_number: null,
      status: 'In Warehouse',
      location: 'Warehouse',
      gig_id: 'gig-2',
      gig_title: 'Corporate Event',
      scanned_at: '2026-07-02T09:00:00Z',
      scanned_by_name: null,
    }));
    (getItemsByLocation as any).mockResolvedValue(contentsOnly);

    render(<LocationExplorer organizationId="org-1" />);
    fireEvent.change(screen.getByPlaceholderText('Filter by location...'), { target: { value: 'Warehouse' } });

    await waitFor(() => {
      expect(screen.getByText('Lighting Rig B')).toBeInTheDocument();
    }, { timeout: 3000 });

    expect(screen.getByText('Contents')).toBeInTheDocument();
    expect(screen.queryByText('Container')).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Expand container contents'));
    expect(screen.getByText('LED Par')).toBeInTheDocument();
    expect(screen.getByText('LED Wash')).toBeInTheDocument();
  });

  // #186 (Cameron, 10-11): an Item filter, pieces in the headers, "2 of 10", and the card.
  describe('pieces and the Item filter (#186)', () => {
    const dmx = { id: 'item-dmx', manufacturer_model: 'DMX Cable', records: [{ id: 'lot', quantity: 10, status: 'Active' }] };
    const lotLine = { ...mockItems[0], asset_id: 'lot', asset_name: 'DMX Cable', tag_number: null, quantity: 2, lot_of: 10, equipment_item_id: 'item-dmx' };
    const unitLine = { ...mockItems[0], quantity: 1, lot_of: null };

    it('counts pieces in each location header, and a lot line reads "2 of 10"', async () => {
      (getItemsByLocation as any).mockResolvedValue([lotLine, unitLine]);
      render(<LocationExplorer organizationId="org-1" />);
      expect(await screen.findByText('3 pieces')).toBeInTheDocument();
      expect(screen.getByText('2 of 10')).toBeInTheDocument();
    });

    it('says "1 piece" for a single piece', async () => {
      (getItemsByLocation as any).mockResolvedValue([unitLine]);
      render(<LocationExplorer organizationId="org-1" />);
      expect(await screen.findByText('1 piece')).toBeInTheDocument();
    });

    it('opens the override on a lot line to move N of its pieces there (#160)', async () => {
      (getItemsByLocation as any).mockResolvedValue([lotLine]);
      render(<LocationExplorer {...mockPropsAdmin} />);
      await screen.findByText('2 of 10');
      const row = screen.getByText('2 of 10').closest('tr')!;
      fireEvent.click(row.querySelector('button[aria-label="Override tracking"]')!);
      expect(await screen.findByLabelText('How many to move')).toHaveValue(2);
      expect(screen.getByText('of the 2 at Summer Festival (Stage Left)')).toBeInTheDocument();
    });

    it('filters by item, and says where all of it is', async () => {
      (getItems as any).mockResolvedValue([dmx]);
      (getItemsByLocation as any).mockResolvedValue([lotLine]);
      (getItemWhereabouts as any).mockResolvedValue([
        { gig_id: 'gig-1', gig_title: 'Summer Festival', location: 'Stage Left', quantity: 2 },
        { gig_id: null, gig_title: null, location: 'Bay 2', quantity: 3 },
        { gig_id: null, gig_title: null, location: null, quantity: 5 },
      ]);
      render(<LocationExplorer organizationId="org-1" />);
      fireEvent.click(await screen.findByTestId('select-item-item-dmx'));
      await waitFor(() => expect(getItemsByLocation).toHaveBeenLastCalledWith('org-1', expect.objectContaining({ itemId: 'item-dmx' })));
      await waitFor(() => expect(getItemWhereabouts).toHaveBeenCalledWith('org-1', dmx.records));
      expect(await screen.findByTestId('where-is-it')).toHaveTextContent(
        'DMX Cable: 2 at Summer Festival (Stage Left) · 3 at Bay 2 · 5 not checked out');
    });
  });

  it('shows empty table message when filters return no results', async () => {
    (getItemsByLocation as any).mockResolvedValue([]);

    render(<LocationExplorer organizationId="org-1" />);

    const locationInput = screen.getByPlaceholderText('Filter by location...');
    fireEvent.change(locationInput, { target: { value: 'Unknown Location' } });

    await waitFor(() => {
      expect(screen.getByText(/no items found/i)).toBeInTheDocument();
    }, { timeout: 3000 });
  });

  it('hides the edit action for a viewer without override permission', async () => {
    (getItemsByLocation as any).mockResolvedValue(mockItems);

    render(<LocationExplorer organizationId="org-1" userId="user-1" userRole="Staff" />);
    fireEvent.change(screen.getByPlaceholderText('Filter by location...'), { target: { value: 'Stage Left' } });

    await waitFor(() => {
      expect(screen.getByText('Sound Kit A')).toBeInTheDocument();
    }, { timeout: 3000 });

    expect(screen.queryByRole('button', { name: '' })).not.toBeInTheDocument();
  });

  it('opens the override dialog for an admin, targeting the clicked row\'s kit/asset/gig', async () => {
    (getItemsByLocation as any).mockResolvedValue(mockItems);
    (createManualTrackingRecord as any).mockResolvedValue([{}]);

    render(<LocationExplorer {...mockPropsAdmin} />);
    fireEvent.change(screen.getByPlaceholderText('Filter by location...'), { target: { value: 'Stage Left' } });

    await waitFor(() => {
      expect(screen.getByText('Sound Kit A')).toBeInTheDocument();
    }, { timeout: 3000 });

    const editButtons = screen.getAllByRole('button').filter((b) => b.querySelector('svg'));
    fireEvent.click(editButtons[editButtons.length - 1]);

    expect(await screen.findByText('Manual Tracking Override')).toBeInTheDocument();
    // Confirms the dialog was opened for this specific row (kit + asset), not some other target.
    expect(screen.getByText('Sound Kit A — Main Speaker')).toBeInTheDocument();
  });

  it('still offers the item\'s own gig in the override dialog even when it fell out of the "active gigs" list', async () => {
    // getActiveGigsWithTracking (used for the top Gig filter) returns none —
    // the item's row still carries its own gig_id/gig_title, and that must
    // still show up as a selectable option in the override dialog.
    (getActiveGigsWithTracking as any).mockResolvedValue([]);
    (getItemsByLocation as any).mockResolvedValue(mockItems);

    render(<LocationExplorer {...mockPropsAdmin} />);
    fireEvent.change(screen.getByPlaceholderText('Filter by location...'), { target: { value: 'Stage Left' } });

    await waitFor(() => {
      expect(screen.getByText('Sound Kit A')).toBeInTheDocument();
    }, { timeout: 3000 });

    const editButtons = screen.getAllByRole('button').filter((b) => b.querySelector('svg'));
    fireEvent.click(editButtons[editButtons.length - 1]);

    await screen.findByText('Manual Tracking Override');
    expect(screen.getByTestId('select-item-gig-1')).toHaveTextContent('Summer Festival');
  });
});

// E2: set the status and location of several lines at once (Admin and Manager).
describe('LocationExplorer: set location for selected lines', () => {
  const another = { ...mockItems[0], asset_id: 'asset-2', asset_name: 'Monitor', tag_number: 'MN-001' };
  const search = async (props: any = mockPropsAdmin) => {
    (getActiveGigsWithTracking as any).mockResolvedValue(mockGigs);
    (getItemsByLocation as any).mockResolvedValue([mockItems[0], another, mockItems[1]]);
    render(<LocationExplorer {...props} />);
    fireEvent.change(screen.getByPlaceholderText('Filter by location...'), { target: { value: 'x' } });
    await screen.findByText('Main Speaker');
  };

  it('has a checkbox on each unit or lot line and on a case, and none for people who cannot override', async () => {
    await search();
    expect(screen.getByRole('checkbox', { name: 'Select Main Speaker' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Select Monitor' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Select Lighting Rig B' })).toBeInTheDocument();
  });

  it('has no checkboxes for a Staff member', async () => {
    await search({ organizationId: 'org-1', userId: 'user-1', userRole: 'Staff' });
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('ticking lines offers "Set location… (N)", and the dialog opens with just those lines', async () => {
    await search();
    expect(screen.queryByRole('button', { name: /^Set location…/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Main Speaker' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Lighting Rig B' }));
    fireEvent.click(screen.getByRole('button', { name: 'Set location… (2)' }));
    const dialog = await screen.findByRole('dialog', { name: 'Set location for 2 selected lines' });
    expect(dialog).toHaveTextContent('Main Speaker');
    expect(dialog).toHaveTextContent('Lighting Rig B');
    expect(dialog).not.toHaveTextContent('Monitor');
  });

  it('Clear drops the selection', async () => {
    await search();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Main Speaker' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(screen.queryByRole('button', { name: /^Set location…/ })).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Select Main Speaker' })).not.toBeChecked();
  });
});
