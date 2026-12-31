import { renderWithQuery as render } from '../../test/renderWithQuery'
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../../services/inventoryManagement.service', () => ({
  getActiveGigsWithTracking: vi.fn(),
  getInventoryConflictFlags: vi.fn(),
  createManualTrackingRecord: vi.fn(),
  getLocationSuggestions: vi.fn(),
  returnAllEquipmentForGig: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock('../ui/collapsible', () => ({
  Collapsible: ({ children, open, onOpenChange }: any) => (
    <div data-testid="collapsible" data-open={open} onClick={() => onOpenChange?.(!open)}>
      {children}
    </div>
  ),
  CollapsibleTrigger: ({ children, asChild }: any) => (
    <div data-testid="collapsible-trigger">{children}</div>
  ),
  CollapsibleContent: ({ children }: any) => (
    <div data-testid="collapsible-content">{children}</div>
  ),
}));

vi.mock('../ui/progress', () => ({
  Progress: ({ value }: any) => (
    <div data-testid="progress-bar" data-value={value} role="progressbar" aria-valuenow={value} />
  ),
}));

vi.mock('../ui/tooltip', () => ({
  Tooltip: ({ children }: any) => <div>{children}</div>,
  TooltipTrigger: ({ children }: any) => <div>{children}</div>,
  TooltipContent: ({ children }: any) => <div>{children}</div>,
  TooltipProvider: ({ children }: any) => <div>{children}</div>,
}));

vi.mock('../ui/dialog', () => ({
  Dialog: ({ children, open }: any) => (open ? <div data-testid="dialog">{children}</div> : null),
  DialogContent: ({ children }: any) => <div data-testid="dialog-content">{children}</div>,
  DialogHeader: ({ children }: any) => <div>{children}</div>,
  DialogTitle: ({ children }: any) => <h2>{children}</h2>,
  DialogFooter: ({ children }: any) => <div>{children}</div>,
}));

vi.mock('../ui/popover', () => ({
  Popover: ({ children }: any) => <div>{children}</div>,
  PopoverTrigger: ({ children }: any) => <div>{children}</div>,
  PopoverAnchor: ({ children }: any) => <div>{children}</div>,
  PopoverContent: ({ children }: any) => <div>{children}</div>,
}));

import {
  getActiveGigsWithTracking,
  getInventoryConflictFlags,
  returnAllEquipmentForGig,
} from '../../services/inventoryManagement.service';
import { toast } from 'sonner';
import { InventorySummaryDashboard } from './InventorySummaryDashboard';

const mockGig = {
  id: 'gig-1',
  title: 'Summer Festival',
  start: '2026-06-01T08:00:00Z',
  end: '2026-06-02T22:00:00Z',
  status: 'Booked',
  kit_assignments: [
    {
      kit_id: 'kit-1',
      kit: {
        id: 'kit-1',
        name: 'Sound Kit A',
        is_container: true,
        tag_number: 'TAG-001',
        assets: [],
      },
      tracking_records: [
        {
          id: 'tr-1',
          gig_id: 'gig-1',
          kit_id: 'kit-1',
          asset_id: null,
          status: 'On Site',
          location: 'Stage Left',
          scanned_at: '2026-06-01T10:00:00Z',
          scanned_by: 'user-1',
          notes: null,
          created_at: '2026-06-01T10:00:00Z',
        },
      ],
    },
    {
      kit_id: 'kit-2',
      kit: {
        id: 'kit-2',
        name: 'Lighting Rig B',
        is_container: false,
        tag_number: null,
        assets: [
          { asset_id: 'asset-1', asset: { id: 'asset-1', name: 'Spotlight', manufacturer_model: null, tag_number: 'SP-01', status: 'Active' } },
          { asset_id: 'asset-2', asset: { id: 'asset-2', name: 'LED Bar', manufacturer_model: null, tag_number: 'LED-01', status: 'Active' } },
        ],
      },
      tracking_records: [
        {
          id: 'tr-2',
          gig_id: 'gig-1',
          kit_id: 'kit-2',
          asset_id: 'asset-1',
          status: 'In Transit',
          location: 'Truck 1',
          scanned_at: '2026-06-01T09:00:00Z',
          scanned_by: 'user-1',
          notes: null,
          created_at: '2026-06-01T09:00:00Z',
        },
      ],
    },
  ],
};

describe('InventorySummaryDashboard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (getActiveGigsWithTracking as any).mockResolvedValue([mockGig]);
    (getInventoryConflictFlags as any).mockResolvedValue(new Set<string>());
  });

  it('gives each gig a Track button that opens its scanning panel (#39)', async () => {
    const onTrack = vi.fn();
    render(<InventorySummaryDashboard organizationId="org-1" userId="user-1" userRole="Admin" onTrack={onTrack} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Track Summer Festival' }));
    expect(onTrack).toHaveBeenCalledWith(mockGig.id);
  });

  it('a gig line with no row yet says Not scanned, not Not tracked', async () => {
    const noRows = { ...mockGig, kit_assignments: [{ ...mockGig.kit_assignments[0], tracking_records: [] }] };
    (getActiveGigsWithTracking as any).mockResolvedValue([noRows]);
    render(<InventorySummaryDashboard organizationId="org-1" userId="user-1" userRole="Admin" />);
    await waitFor(() => expect(screen.getByText('Summer Festival')).toBeInTheDocument());
    expect(screen.getAllByText('Not scanned').length).toBeGreaterThan(0);
    expect(screen.queryByText('Not tracked')).not.toBeInTheDocument();
  });

  it('renders gig title after loading', async () => {
    render(
      <InventorySummaryDashboard
        organizationId="org-1"
        userId="user-1"
        userRole="Admin"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Summer Festival')).toBeInTheDocument();
    });
  });

  it('renders progress bar for gig', async () => {
    render(
      <InventorySummaryDashboard
        organizationId="org-1"
        userId="user-1"
        userRole="Admin"
      />
    );

    await waitFor(() => {
      expect(screen.getByRole('progressbar')).toBeInTheDocument();
    });
  });

  it('renders conflict badge when kit is double-booked', async () => {
    (getInventoryConflictFlags as any).mockResolvedValue(new Set(['kit-1']));

    render(
      <InventorySummaryDashboard
        organizationId="org-1"
        userId="user-1"
        userRole="Admin"
      />
    );

    await waitFor(() => {
      expect(screen.getAllByText('Kit Conflict').length).toBeGreaterThan(0);
    });
  });

  it('shows kit rows when gig row is expanded', async () => {
    render(
      <InventorySummaryDashboard
        organizationId="org-1"
        userId="user-1"
        userRole="Admin"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Summer Festival')).toBeInTheDocument();
    });

    expect(screen.getByText('Sound Kit A')).toBeInTheDocument();
    expect(screen.getByText('Lighting Rig B')).toBeInTheDocument();
  });

  it('shows Override button for Admin users', async () => {
    render(
      <InventorySummaryDashboard
        organizationId="org-1"
        userId="user-1"
        userRole="Admin"
      />
    );

    await waitFor(() => {
      expect(screen.getAllByText('Override').length).toBeGreaterThan(0);
    });
  });

  it('shows Override button for Manager users', async () => {
    render(
      <InventorySummaryDashboard
        organizationId="org-1"
        userId="user-1"
        userRole="Manager"
      />
    );

    await waitFor(() => {
      expect(screen.getAllByText('Override').length).toBeGreaterThan(0);
    });
  });

  it('hides Override button for Staff users', async () => {
    render(
      <InventorySummaryDashboard
        organizationId="org-1"
        userId="user-1"
        userRole="Staff"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Summer Festival')).toBeInTheDocument();
    });

    expect(screen.queryByText('Override')).not.toBeInTheDocument();
  });

  it('hides Override button for Viewer users', async () => {
    render(
      <InventorySummaryDashboard
        organizationId="org-1"
        userId="user-1"
        userRole="Viewer"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Summer Festival')).toBeInTheDocument();
    });

    expect(screen.queryByText('Override')).not.toBeInTheDocument();
  });

  it('opens ManualTrackingOverrideDialog when Override is clicked', async () => {
    const user = userEvent.setup();

    render(
      <InventorySummaryDashboard
        organizationId="org-1"
        userId="user-1"
        userRole="Admin"
      />
    );

    await waitFor(() => {
      expect(screen.getAllByText('Override').length).toBeGreaterThan(0);
    });

    await user.click(screen.getAllByText('Override')[0]);

    await waitFor(() => {
      expect(screen.getByTestId('dialog')).toBeInTheDocument();
    });
  });

  it('renders empty state when no active gigs', async () => {
    (getActiveGigsWithTracking as any).mockResolvedValue([]);

    render(
      <InventorySummaryDashboard
        organizationId="org-1"
        userId="user-1"
        userRole="Admin"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('No equipment is out on any gig.')).toBeInTheDocument();
    });
  });

  // E3: Out on gigs is gig-first: every gig with equipment still out, cancelled ones too.
  describe('equipment still out, by gig (E3)', () => {
    const outGig = (over: Record<string, unknown> = {}) => ({
      ...mockGig, id: 'gig-old', title: 'Old Fair', start: '2026-03-01T08:00:00Z', end: '2026-03-02T22:00:00Z', status: 'Cancelled',
      in_window: false, out_count: 5, not_returned_count: 0, kit_assignments: [], ...over,
    });
    const windowGig = { ...mockGig, in_window: true, out_count: 0 };

    beforeEach(() => {
      (returnAllEquipmentForGig as any).mockResolvedValue(5);
    });

    it('is headed "Equipment still out, by gig"', async () => {
      render(<InventorySummaryDashboard organizationId="org-1" userId="user-1" userRole="Admin" />);
      expect(await screen.findByRole('heading', { name: 'Equipment still out, by gig' })).toBeInTheDocument();
    });

    it('puts gigs outside the usual window with equipment still out in their own section, open, above the others', async () => {
      (getActiveGigsWithTracking as any).mockResolvedValue([windowGig, outGig()]);
      render(<InventorySummaryDashboard organizationId="org-1" userId="user-1" userRole="Admin" />);
      const section = await screen.findByRole('region', { name: 'Past or cancelled gigs with equipment out' });
      expect(section).toHaveTextContent('Old Fair');
      const all = screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'));
      expect(all[0]).toBe('Past or cancelled gigs with equipment out');
      expect(screen.getByText('Summer Festival')).toBeInTheDocument();
    });

    it('has no such section when every gig is in the usual window', async () => {
      (getActiveGigsWithTracking as any).mockResolvedValue([windowGig]);
      render(<InventorySummaryDashboard organizationId="org-1" userId="user-1" userRole="Admin" />);
      await screen.findByText('Summer Festival');
      expect(screen.queryByRole('region', { name: 'Past or cancelled gigs with equipment out' })).not.toBeInTheDocument();
    });

    it('marks a cancelled gig, says how much is still out, and says it needs to come back', async () => {
      (getActiveGigsWithTracking as any).mockResolvedValue([outGig()]);
      render(<InventorySummaryDashboard organizationId="org-1" userId="user-1" userRole="Admin" />);
      expect(await screen.findByText('Cancelled')).toBeInTheDocument();
      expect(screen.getByText('5 pieces still out')).toBeInTheDocument();
      expect(screen.getByText('This gig was cancelled. Equipment still out needs to come back.')).toBeInTheDocument();
    });

    it('says "1 piece still out" for one', async () => {
      (getActiveGigsWithTracking as any).mockResolvedValue([outGig({ out_count: 1 })]);
      render(<InventorySummaryDashboard organizationId="org-1" userId="user-1" userRole="Admin" />);
      expect(await screen.findByText('1 piece still out')).toBeInTheDocument();
    });

    it('labels a finished gig that is not cancelled with its own status, without the cancelled note', async () => {
      (getActiveGigsWithTracking as any).mockResolvedValue([outGig({ status: 'Completed' })]);
      render(<InventorySummaryDashboard organizationId="org-1" userId="user-1" userRole="Admin" />);
      expect(await screen.findByText('Completed')).toBeInTheDocument();
      expect(screen.queryByText('This gig was cancelled. Equipment still out needs to come back.')).not.toBeInTheDocument();
    });

    it('still has Track for a cancelled gig', async () => {
      const onTrack = vi.fn();
      (getActiveGigsWithTracking as any).mockResolvedValue([outGig()]);
      render(<InventorySummaryDashboard organizationId="org-1" userId="user-1" userRole="Admin" onTrack={onTrack} />);
      await userEvent.click(await screen.findByRole('button', { name: 'Track Old Fair' }));
      expect(onTrack).toHaveBeenCalledWith('gig-old');
    });

    it('Mark all returned asks first, then returns everything out at the gig and refreshes', async () => {
      (getActiveGigsWithTracking as any).mockResolvedValue([outGig()]);
      render(<InventorySummaryDashboard organizationId="org-1" userId="user-1" userRole="Admin" />);
      await userEvent.click(await screen.findByRole('button', { name: 'Mark all returned for Old Fair' }));
      expect(await screen.findByText('Mark 5 pieces returned to Warehouse?')).toBeInTheDocument();
      expect(returnAllEquipmentForGig).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole('button', { name: 'Mark returned' }));
      await waitFor(() => expect(returnAllEquipmentForGig).toHaveBeenCalledWith({ organizationId: 'org-1', gigId: 'gig-old', createdBy: 'user-1' }));
      expect(toast.success).toHaveBeenCalledWith('Marked 5 pieces returned');
    });

    it('says how many left at the gig as Not Returned are not included, and counts them as still out', async () => {
      (getActiveGigsWithTracking as any).mockResolvedValue([outGig({ out_count: 7, not_returned_count: 2 })]);
      render(<InventorySummaryDashboard organizationId="org-1" userId="user-1" userRole="Admin" />);
      expect(await screen.findByText('7 pieces still out')).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Mark all returned for Old Fair' }));
      expect(await screen.findByText('Mark 5 pieces returned to Warehouse?')).toBeInTheDocument();
      expect(screen.getByText('2 left at the gig as Not Returned are not included. They stay in the gig’s Not returned section.')).toBeInTheDocument();
    });

    it('has no Mark all returned when everything out was left at the gig on purpose', async () => {
      (getActiveGigsWithTracking as any).mockResolvedValue([outGig({ out_count: 2, not_returned_count: 2 })]);
      render(<InventorySummaryDashboard organizationId="org-1" userId="user-1" userRole="Admin" />);
      expect(await screen.findByText('2 pieces still out')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Mark all returned/ })).not.toBeInTheDocument();
    });

    it('Cancel leaves everything as it is', async () => {
      (getActiveGigsWithTracking as any).mockResolvedValue([outGig()]);
      render(<InventorySummaryDashboard organizationId="org-1" userId="user-1" userRole="Manager" />);
      await userEvent.click(await screen.findByRole('button', { name: 'Mark all returned for Old Fair' }));
      await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
      expect(returnAllEquipmentForGig).not.toHaveBeenCalled();
    });

    it('shows a failure', async () => {
      (returnAllEquipmentForGig as any).mockRejectedValue(new Error('Boom'));
      (getActiveGigsWithTracking as any).mockResolvedValue([outGig()]);
      render(<InventorySummaryDashboard organizationId="org-1" userId="user-1" userRole="Admin" />);
      await userEvent.click(await screen.findByRole('button', { name: 'Mark all returned for Old Fair' }));
      await userEvent.click(await screen.findByRole('button', { name: 'Mark returned' }));
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Boom'));
    });

    it('is for Admins and Managers only, and only where something is out', async () => {
      (getActiveGigsWithTracking as any).mockResolvedValue([outGig(), { ...outGig({ id: 'gig-clear', title: 'Clear Gig', out_count: 0, status: 'Booked', in_window: true }) }]);
      const { unmount } = render(<InventorySummaryDashboard organizationId="org-1" userId="user-1" userRole="Staff" />);
      await screen.findByText('Old Fair');
      expect(screen.queryByRole('button', { name: /Mark all returned/ })).not.toBeInTheDocument();
      unmount();
      render(<InventorySummaryDashboard organizationId="org-1" userId="user-1" userRole="Admin" />);
      await screen.findByText('Old Fair');
      expect(screen.getByRole('button', { name: 'Mark all returned for Old Fair' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Mark all returned for Clear Gig' })).not.toBeInTheDocument();
    });
  });
});
