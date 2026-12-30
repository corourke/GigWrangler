import { describe, it, expect, vi, beforeEach } from 'vitest';
import {act, screen, fireEvent, waitFor, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import GigPage from './GigPage';
import { renderWithQuery } from '../../test/renderWithQuery';
import { getGig, getGigsForOrganization, updateGig } from '../../services/gig.service';
import { saveGigNavContext } from '../../utils/listViewState';
import { fetchGigCrewRoster } from '../../services/mobile/crewRoster.service';

vi.mock('../AppHeader', () => ({ default: () => <div data-testid="app-header" /> }));
vi.mock('../AttachmentManager', () => ({ default: () => <div data-testid="attachments" /> }));
vi.mock('../ActivityFeed', () => ({ default: () => <div data-testid="activity" /> }));
vi.mock('../ConflictWarning', () => ({ ConflictWarning: () => null }));
vi.mock('./useGigParticipantContacts', () => ({ useGigParticipantContacts: () => ({ data: [] }) }));
// The schedule editor stand-in reports to the page's edit session like the real one,
// with a save state and flush each test controls.
const schedule = vi.hoisted(() => ({
  state: 'idle' as 'idle' | 'saving' | 'saved' | 'error',
  flush: () => Promise.resolve(),
  props: null as any,
}));
vi.mock('./GigScheduleEditor', async () => {
  const { useReportToEditSession } = await import('../../utils/hooks/editSession');
  function ScheduleEditorStandIn(props: any) {
    schedule.props = props;
    useReportToEditSession(schedule.state, () => schedule.flush());
    return <div data-testid="edit-schedule" />;
  }
  return { default: ScheduleEditorStandIn };
});
vi.mock('./print/GigPrintSheet', () => ({
  default: function PrintSheetStandIn({ includeFinancials, onReady, otherCrew }: { includeFinancials: boolean; onReady: () => void; otherCrew?: { name: string }[] }) {
    useEffect(() => { onReady(); }, [onReady]);
    return <div data-testid="print-sheet" data-financials={String(includeFinancials)} data-other-crew={(otherCrew ?? []).map((c) => c.name).join('|')} />;
  },
}));
vi.mock('../inventory/InventoryReports', async () => {
  const { useEffect } = await import('react');
  return {
    PackingList: ({ gig, onLoaded, hidePrintButton, columns, onColumnsChange }: any) => {
      useEffect(() => { onLoaded?.(); }, [onLoaded]);
      return (
        <div data-testid={onLoaded ? 'packing-print' : 'packing-list'} data-gig={gig.id} data-hide-print={String(!!hidePrintButton)}
          data-columns={columns ? [...columns].sort().join(',') : ''}>
          {!onLoaded && onColumnsChange && <button onClick={() => onColumnsChange(new Set(['status']))}>Only status</button>}
        </div>
      );
    },
  };
});
vi.mock('./GigParticipantsSection', () => ({ default: () => <div data-testid="edit-participants" /> }));
vi.mock('./GigStaffSlotsSection', () => ({ default: () => <div data-testid="edit-staffing" /> }));
vi.mock('./GigKitAssignmentsSection', () => ({ default: () => <div data-testid="edit-equipment" /> }));
vi.mock('./GigFinancialsSection', () => ({
  default: ({ editing, gigStartDate }: { editing?: boolean; gigStartDate?: string }) => (
    <div data-testid="financials" data-editing={String(editing)} data-start-date={gigStartDate} />
  ),
}));
vi.mock('../../services/activityLog.service', () => ({ getGigActivity: vi.fn().mockResolvedValue([]) }));
vi.mock('../../services/conflictDetection.service', () => ({ checkAllConflicts: vi.fn().mockResolvedValue({ conflicts: [] }) }));
vi.mock('./NotReturnedSection', () => ({ default: () => null }));
vi.mock('./GigEquipmentLocationSection', () => ({ default: ({ canEdit }: { canEdit: boolean }) => <div data-testid="equipment-locations" data-can-edit={String(canEdit)} /> }));
vi.mock('../../services/mobile/crewRoster.service', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../services/mobile/crewRoster.service')>()), fetchGigCrewRoster: vi.fn(async () => []) }));
vi.mock('./EquipmentNeededTable', () => ({ default: ({ gigId }: { gigId: string }) => <div data-testid="equipment-needed" data-gig={gigId} /> }));

const gig = {
  id: 'g1', title: 'Riverside Summer Series', status: 'Booked', start: '2026-07-12T19:00:00Z', end: '2026-07-13T06:30:00Z',
  timezone: 'America/Los_Angeles', tags: ['Outdoor'], notes: 'Crew parking in Lot C',
  // Owned by the organization the user works as (#175).
  owner_organization_id: 'org-1',
  participants: [
    { id: 'p1', role: 'Venue', organization_id: 'o-venue', organization: { id: 'o-venue', name: 'Riverside Amphitheater', address_line1: '1200 Waterfront Dr', city: 'Portland', state: 'OR' } },
    { id: 'p0', role: 'Sound', organization_id: 'org-1', inactive: false, organization: { id: 'org-1', name: 'Northwest Sound Co' } },
  ],
  schedule_entries: [{ id: 's1', activity_type: 'Load-In', label: null, start_time: '2026-07-12T19:00:00Z', end_time: null, act_participant_id: null, notes: 'Dock B' }],
  staff_slots: [{ id: 'sl1', organization_id: 'org-1', role: 'A1 Audio Engineer', count: 1,
    staff_assignments: [{ id: 'a1', user_id: 'u1', status: 'Confirmed', fee: 450, user: { first_name: 'Jordan', last_name: 'Lee', phone: '555-0121', email: 'j@example.com' } }] }],
};

vi.mock('../../services/gig.service', () => ({
  getGig: vi.fn(() => Promise.resolve(gig)),
  updateGig: vi.fn().mockResolvedValue({}),
  getGigKits: vi.fn().mockResolvedValue([]),
  deleteGig: vi.fn(),
  duplicateGig: vi.fn(),
  countChildGigs: vi.fn().mockResolvedValue(0),
  getGigsForOrganization: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../services/gigParticipant.service', () => ({
  setGigParticipantInactive: vi.fn().mockResolvedValue({ success: true }),
  removeGigParticipant: vi.fn().mockResolvedValue({ success: true }),
}));
import { setGigParticipantInactive, removeGigParticipant } from '../../services/gigParticipant.service';
import { toast } from 'sonner';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() } }));

const baseProps = {
  gigId: 'g1',
  organization: { id: 'org-1', name: 'Northwest Sound Co', roles: ['Sound'] } as any,
  user: { id: 'u-me' } as any,
  onBack: vi.fn(), onGigDeleted: vi.fn(), onSwitchOrganization: vi.fn(), onLogout: vi.fn(),
};

describe('GigPage (#12)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    schedule.state = 'idle';
    schedule.flush = () => Promise.resolve();
    vi.mocked(getGig).mockImplementation(() => Promise.resolve(gig as any));
  });

  it('checks conflicts in the gig\'s own timezone (#184)', async () => {
    const { checkAllConflicts } = await import('../../services/conflictDetection.service');
    renderWithQuery(<GigPage {...baseProps} />);
    await waitFor(() => expect(checkAllConflicts).toHaveBeenCalledWith('g1', gig.start, gig.end, 'America/Los_Angeles', 'org-1', false));
  });

  it('shows the overview in the agreed order, read-only', async () => {
    renderWithQuery(<GigPage {...baseProps} userRole="Admin" />);
    await screen.findByText('Riverside Summer Series');
    const names = ['Schedule', 'Venue', 'Notes & attachments', 'Participants', 'Staffing'];
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => names.find((n) => h.textContent?.startsWith(n)));
    expect(headings).toEqual(names);
    expect(screen.getByText('1200 Waterfront Dr')).toBeInTheDocument();
    expect(screen.queryByTestId('edit-staffing')).not.toBeInTheDocument();
  });

  it('renders the notes as Markdown on the overview, without raw HTML (#169)', async () => {
    vi.mocked(getGig).mockResolvedValue({
      ...gig, notes: '**Load in** at noon\n\n- Dock B\n- Lot C\n\n<img src="x" onerror="alert(1)">',
    } as any);
    renderWithQuery(<GigPage {...baseProps} userRole="Admin" />);
    const notes = await screen.findByRole('heading', { name: 'Notes & attachments' });
    const card = notes.closest('[data-slot="card"]') as HTMLElement;
    expect(within(card).getByText('Load in').tagName).toBe('STRONG');
    expect(within(card).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Dock B', 'Lot C']);
    expect(card.querySelector('img')).toBeNull();
    expect(card.textContent).not.toContain('**');
  });

  it('gives Admins one Edit for the whole gig, then Done', async () => {
    renderWithQuery(<GigPage {...baseProps} userRole="Admin" />);
    fireEvent.click(await screen.findByRole('button', { name: /edit/i }));
    expect(await screen.findByRole('textbox', { name: 'Gig title' })).toBeInTheDocument();
    expect(screen.getByTestId('edit-staffing')).toBeInTheDocument();
    expect(screen.getByTestId('edit-participants')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Gig title' })).not.toBeInTheDocument());
  });

  // #175: deleting a gig is Admin-only on the server, so Managers aren't offered it.
  // #175 (Cameron 10-13): Delete Gig stays in the menu; when the delete would be refused it's
  // disabled, and selecting it (mouse, keyboard or touch) shows the reason instead.
  describe('Delete Gig in the More actions menu (#175)', () => {
    const open = async (role: 'Admin' | 'Manager', g: any = gig) => {
      vi.mocked(getGig).mockResolvedValue(g);
      const user = userEvent.setup();
      renderWithQuery(<GigPage {...baseProps} userRole={role} />);
      await user.click(await screen.findByRole('button', { name: 'More actions' }));
      return { user, item: await screen.findByRole('menuitem', { name: /Delete Gig/ }) };
    };

    it("deletes for the owner's Admin when nothing is in the way", async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      const { deleteGig } = await import('../../services/gig.service');
      const { user, item } = await open('Admin');
      expect(item).not.toHaveAttribute('aria-disabled', 'true');
      await user.click(item);
      await waitFor(() => expect(deleteGig).toHaveBeenCalledWith('g1'));
    });

    it("is disabled for the owner's Manager, with the reason shown on selecting it", async () => {
      const { deleteGig } = await import('../../services/gig.service');
      const { user, item } = await open('Manager');
      expect(item).toHaveAttribute('aria-disabled', 'true');
      await user.click(item);
      expect(await screen.findByText("Only an Admin of the gig's owner organization can delete it.")).toBeInTheDocument();
      expect(deleteGig).not.toHaveBeenCalled();
    });

    it('is disabled when another claimed organization is on the gig', async () => {
      const withOther = {
        ...gig,
        participants: [...gig.participants, { id: 'p9', role: 'Act', organization_id: 'o-act', organization: { id: 'o-act', name: 'The Act', claimed: true } }],
      };
      const { user, item } = await open('Admin', withOther);
      expect(item).toHaveAttribute('aria-disabled', 'true');
      await user.click(item);
      expect(await screen.findByText('Delete gig is disabled as there are other claimed organizations participating -- you can Cancel the gig instead.')).toBeInTheDocument();
    });

    it('is disabled when the gig has child gigs', async () => {
      const { countChildGigs } = await import('../../services/gig.service');
      vi.mocked(countChildGigs).mockResolvedValue(2);
      const { user, item } = await open('Admin');
      await waitFor(() => expect(item).toHaveAttribute('aria-disabled', 'true'));
      await user.click(item);
      expect(await screen.findByText(/this gig has child gigs/)).toBeInTheDocument();
    });

    it('no longer offers Cancel Gig (the owner sets the status instead)', async () => {
      await open('Admin');
      expect(screen.queryByRole('menuitem', { name: /Cancel Gig/ })).not.toBeInTheDocument();
    });
  });

  // #175: every gig has an owner organization. Its Admins and Managers alone change the
  // status and duplicate it; an organization Inactive on the gig is read-only on shared details.
  describe('the gig owner (#175)', () => {
    const ownedByVenue = { ...gig, owner_organization_id: 'o-venue' };
    const inactive = {
      ...ownedByVenue,
      participants: gig.participants.map((p) => (p.organization_id === 'org-1' ? { ...p, inactive: true } : p)),
    };

    it('names the owner in the header', async () => {
      vi.mocked(getGig).mockResolvedValue(ownedByVenue as any);
      renderWithQuery(<GigPage {...baseProps} userRole="Admin" />);
      expect(await screen.findByText('Owned by Riverside Amphitheater')).toBeInTheDocument();
    });

    it("doesn't offer Duplicate to an Admin of another participant", async () => {
      vi.mocked(getGig).mockResolvedValue(ownedByVenue as any);
      const user = userEvent.setup();
      renderWithQuery(<GigPage {...baseProps} userRole="Admin" />);
      await user.click(await screen.findByRole('button', { name: 'More actions' }));
      expect(screen.queryByRole('menuitem', { name: /Duplicate Gig/ })).not.toBeInTheDocument();
    });

    it("shows the status read-only to another participant's Admin while editing", async () => {
      vi.mocked(getGig).mockResolvedValue(ownedByVenue as any);
      renderWithQuery(<GigPage {...baseProps} userRole="Admin" initialEditing />);
      await screen.findByRole('textbox', { name: 'Gig title' });
      expect(screen.getByRole('combobox', { name: 'Status' })).toBeDisabled();
      expect(screen.getByRole('textbox', { name: 'Gig title' })).toBeEnabled();
    });

    it("lets the owner's Manager change the status", async () => {
      renderWithQuery(<GigPage {...baseProps} userRole="Manager" initialEditing />);
      await screen.findByRole('textbox', { name: 'Gig title' });
      expect(screen.getByRole('combobox', { name: 'Status' })).toBeEnabled();
    });

    it('tells an Inactive organization so, and makes the shared details read-only', async () => {
      vi.mocked(getGig).mockResolvedValue(inactive as any);
      renderWithQuery(<GigPage {...baseProps} userRole="Manager" initialEditing />);
      // Cameron 10-13: Inactive means being removed.
      expect(await screen.findByText(
        'Northwest Sound Co is Inactive on this gig: it is being removed. Its financial records and notes are kept; everything else is read-only.',
      )).toBeInTheDocument();
      expect(screen.getByRole('textbox', { name: 'Gig title' })).toBeDisabled();
    });

    it('keeps staff and equipment read-only while Inactive, saying why', async () => {
      vi.mocked(getGig).mockResolvedValue(inactive as any);
      renderWithQuery(<GigPage {...baseProps} userRole="Manager" initialEditing />);
      await screen.findByRole('textbox', { name: 'Gig title' });
      const why = 'Staff and equipment are read-only while Northwest Sound Co is Inactive on this gig.';
      expect(screen.queryByTestId('edit-staffing')).not.toBeInTheDocument();
      expect(screen.getByText(why)).toBeInTheDocument();
      fireEvent.mouseDown(screen.getByRole('tab', { name: 'Equipment' }));
      await waitFor(() => expect(screen.queryByTestId('edit-equipment')).not.toBeInTheDocument());
      expect(screen.getAllByText(why).length).toBeGreaterThan(0);
    });

    it('lets the Inactive organization reactivate itself from the banner', async () => {
      vi.mocked(getGig).mockResolvedValue(inactive as any);
      const user = userEvent.setup();
      renderWithQuery(<GigPage {...baseProps} userRole="Manager" />);
      await user.click(await screen.findByRole('button', { name: 'Reactivate' }));
      await waitFor(() => expect(setGigParticipantInactive).toHaveBeenCalledWith('g1', 'org-1', false));
    });

    it("doesn't offer Reactivate to the organization's Staff", async () => {
      vi.mocked(getGig).mockResolvedValue(inactive as any);
      renderWithQuery(<GigPage {...baseProps} userRole="Staff" />);
      expect(await screen.findByText(/Northwest Sound Co is Inactive on this gig/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Reactivate' })).not.toBeInTheDocument();
    });
  });

  // #175: the owner cancels a gig; another participant leaves it, or marks itself Inactive.
  describe('Leave and Mark Inactive in the More actions menu (#175)', () => {
    const ownedByVenue = { ...gig, owner_organization_id: 'o-venue' };
    const open = async (role: 'Admin' | 'Manager' | 'Staff') => {
      const user = userEvent.setup();
      renderWithQuery(<GigPage {...baseProps} userRole={role} />);
      await user.click(await screen.findByRole('button', { name: 'More actions' }));
      return user;
    };
    beforeEach(() => { vi.spyOn(window, 'confirm').mockReturnValue(true); });

    it("doesn't offer Leave or Mark Inactive to the owner", async () => {
      await open('Admin');
      await screen.findByRole('menuitem', { name: /Duplicate Gig/ });
      expect(screen.queryByRole('menuitem', { name: /Leave Gig/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: /Mark Inactive/ })).not.toBeInTheDocument();
    });

    it('lets another participant leave the gig, and goes back', async () => {
      vi.mocked(getGig).mockResolvedValue(ownedByVenue as any);
      const user = await open('Manager');
      await user.click(await screen.findByRole('menuitem', { name: /Leave Gig/ }));
      await waitFor(() => expect(removeGigParticipant).toHaveBeenCalledWith('g1', 'org-1'));
      await waitFor(() => expect(baseProps.onBack).toHaveBeenCalled());
    });

    it('offers to mark Inactive instead when the organization has financial records on the gig', async () => {
      vi.mocked(getGig).mockResolvedValue(ownedByVenue as any);
      vi.mocked(removeGigParticipant).mockRejectedValueOnce(new Error("This organization has financial records on the gig, so it can't be removed. Mark it Inactive instead."));
      const confirmSpy = vi.mocked(window.confirm);
      const user = await open('Manager');
      await user.click(await screen.findByRole('menuitem', { name: /Leave Gig/ }));
      await waitFor(() => expect(setGigParticipantInactive).toHaveBeenCalledWith('g1', 'org-1', true));
      expect(confirmSpy.mock.calls.at(-1)?.[0]).toMatch(/Mark it Inactive instead[\s\S]*Mark Northwest Sound Co Inactive\?/);
      expect(baseProps.onBack).not.toHaveBeenCalled();
    });

    it("doesn't offer Mark Inactive while the organization has staff or equipment on the gig: it says to release them", async () => {
      vi.mocked(getGig).mockResolvedValue(ownedByVenue as any);
      vi.mocked(removeGigParticipant).mockRejectedValueOnce(new Error("This organization has staff or equipment on the gig, so it can't be removed. Release its staff and equipment, then mark it Inactive."));
      const confirmSpy = vi.mocked(window.confirm);
      const user = await open('Manager');
      await user.click(await screen.findByRole('menuitem', { name: /Leave Gig/ }));
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith("This organization has staff or equipment on the gig, so it can't be removed. Release its staff and equipment, then mark it Inactive."));
      expect(confirmSpy).toHaveBeenCalledTimes(1);
      expect(setGigParticipantInactive).not.toHaveBeenCalled();
    });

    it("doesn't offer Mark Inactive when the organization already is", async () => {
      vi.mocked(getGig).mockResolvedValue({
        ...ownedByVenue,
        participants: gig.participants.map((p) => (p.organization_id === 'org-1' ? { ...p, inactive: true } : p)),
      } as any);
      vi.mocked(removeGigParticipant).mockRejectedValueOnce(new Error("This organization has financial records on the gig, so it can't be removed. Mark it Inactive instead."));
      const confirmSpy = vi.mocked(window.confirm);
      const user = await open('Manager');
      await user.click(await screen.findByRole('menuitem', { name: /Leave Gig/ }));
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith("This organization has financial records on the gig, so it can't be removed. Mark it Inactive instead."));
      expect(confirmSpy).toHaveBeenCalledTimes(1);
      expect(setGigParticipantInactive).not.toHaveBeenCalled();
    });

    it('lets another participant mark itself Inactive, saying what that means', async () => {
      vi.mocked(getGig).mockResolvedValue(ownedByVenue as any);
      const user = await open('Admin');
      await user.click(await screen.findByRole('menuitem', { name: /Mark Inactive/ }));
      await waitFor(() => expect(setGigParticipantInactive).toHaveBeenCalledWith('g1', 'org-1', true));
      const asked = vi.mocked(window.confirm).mock.calls.at(-1)?.[0] as string;
      expect(asked).toMatch(/being removed from the gig/);
      expect(asked).toMatch(/financial records and notes are kept/);
      expect(asked).toMatch(/Release its staff and equipment first/);
    });
  });

  describe('page header (#39)', () => {
    it('puts Back in the header slot, named for where it goes', async () => {
      const onBack = vi.fn();
      renderWithQuery(<GigPage {...baseProps} onBack={onBack} userRole="Manager" />);
      await screen.findByText('Riverside Summer Series');
      const back = within(screen.getByTestId('page-header-slot')).getByRole('button', { name: 'Back to Gigs' });
      fireEvent.click(back);
      expect(onBack).toHaveBeenCalledTimes(1);
    });

    it('names Back for the calendar when the gig was opened from it', async () => {
      renderWithQuery(<GigPage {...baseProps} userRole="Manager" backLabel="Calendar" />);
      await screen.findByText('Riverside Summer Series');
      expect(screen.getByRole('button', { name: 'Back to Calendar' })).toBeInTheDocument();
    });

    it('keeps the title row first in edit mode: the Editing label is not above the title', async () => {
      renderWithQuery(<GigPage {...baseProps} userRole="Admin" initialEditing />);
      const title = await screen.findByRole('textbox', { name: 'Gig title' });
      const row = screen.getByTestId('page-header-title-row');
      expect(row).toContainElement(title);
      expect(row).toContainElement(screen.getByText('Editing'));
    });

    it('puts the gig tabs in the header, below the title', async () => {
      renderWithQuery(<GigPage {...baseProps} userRole="Manager" />);
      const heading = await screen.findByRole('heading', { level: 1, name: 'Riverside Summer Series' });
      const tablist = screen.getByRole('tablist', { name: 'Gig sections' });
      expect(heading.compareDocumentPosition(tablist) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });

  it('opens on the tab the URL names, and reports tab changes to the URL', async () => {
    const onTabChange = vi.fn();
    renderWithQuery(<GigPage {...baseProps} userRole="Manager" tab="financials" onTabChange={onTabChange} />);
    expect(await screen.findByTestId('financials')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'History' }));
    expect(onTabChange).toHaveBeenCalledWith('history');
  });

  it('drives the Financials tab from the page edit mode', async () => {
    renderWithQuery(<GigPage {...baseProps} userRole="Manager" initialEditing />);
    await screen.findByRole('textbox', { name: 'Gig title' });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Financials' }));
    expect((await screen.findByTestId('financials')).dataset.editing).toBe('true');
  });

  // Round B: new money rows default to the gig's own day, not the UTC date of its start.
  it("gives the money rows an evening gig's local date", async () => {
    // 7:00 PM on July 12 in Los Angeles is 02:00 UTC on July 13.
    vi.mocked(getGig).mockResolvedValue({ ...gig, start: '2026-07-13T02:00:00.000Z', end: '2026-07-13T06:00:00.000Z', all_day: false } as any);
    renderWithQuery(<GigPage {...baseProps} userRole="Manager" tab="financials" />);
    expect((await screen.findByTestId('financials')).dataset.startDate).toBe('2026-07-12');
  });

  it.each(['Staff', 'Viewer'] as const)('%s: no Edit, no Financials tab, no pay column, even on the edit route', async (role) => {
    renderWithQuery(<GigPage {...baseProps} userRole={role} initialEditing />);
    await screen.findByText('Riverside Summer Series');
    expect(screen.queryByRole('button', { name: /edit/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Done' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Financials' })).not.toBeInTheDocument();
    const staffing = screen.getByRole('heading', { name: /Staffing/ }).closest('div.rounded-xl, [data-slot="card"]') as HTMLElement;
    expect(within(staffing).queryByText('Rate / Fee')).not.toBeInTheDocument();
    expect(within(staffing).queryByText(/\$450/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Staff cost/)).not.toBeInTheDocument();
  });

  it('shows Admins the crew pay and staff cost', async () => {
    renderWithQuery(<GigPage {...baseProps} userRole="Admin" />);
    await screen.findByText('Riverside Summer Series');
    expect(screen.getByText('$450 fee')).toBeInTheDocument();
    expect(screen.getByText(/Staff cost/)).toBeInTheDocument();
  });

  describe('edit mode', () => {
    const openEditor = async () => {
      renderWithQuery(<GigPage {...baseProps} userRole="Admin" initialEditing />);
      return screen.findByRole('textbox', { name: 'Gig title' });
    };
    const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

    it('edits the title, status and tags in the header, then When & schedule, Participants, Staffing, Notes', async () => {
      expect(await openEditor()).toHaveValue('Riverside Summer Series');
      const header = screen.getByRole('textbox', { name: 'Gig title' }).closest('[data-gig-header]') as HTMLElement;
      expect(within(header).getByRole('combobox', { name: 'Status' })).toHaveTextContent('Booked');
      expect(within(header).getByText('Outdoor')).toBeInTheDocument();

      const when = screen.getByRole('heading', { name: 'When & schedule' });
      const notes = screen.getByRole('heading', { name: 'Notes & attachments' });
      expect(before(when, screen.getByTestId('edit-schedule'))).toBe(true);
      expect(before(screen.getByTestId('edit-schedule'), screen.getByTestId('edit-participants'))).toBe(true);
      expect(before(screen.getByTestId('edit-participants'), screen.getByTestId('edit-staffing'))).toBe(true);
      expect(before(screen.getByTestId('edit-staffing'), notes)).toBe(true);
      const notesCard = notes.closest('[data-slot="card"]') as HTMLElement;
      expect(within(notesCard).getByDisplayValue('Crew parking in Lot C')).toBeInTheDocument();
      expect(within(notesCard).getByTestId('attachments')).toBeInTheDocument();
      expect(schedule.props.timeZone).toBe('America/Los_Angeles');
    });

    it('shows one save state for the whole page', async () => {
      schedule.state = 'saving';
      await openEditor();
      // Sections report their state from an effect, so it lands a render after the title box.
      expect(await screen.findByText('Saving…')).toBeInTheDocument();
    });

    it('Done waits for pending saves before leaving edit mode', async () => {
      let finish!: () => void;
      schedule.flush = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
      await openEditor();
      vi.mocked(getGig).mockClear();

      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      await act(async () => { await Promise.resolve(); });
      expect(schedule.flush).toHaveBeenCalled();
      expect(screen.getByRole('textbox', { name: 'Gig title' })).toBeInTheDocument();
      expect(getGig).not.toHaveBeenCalled();

      await act(async () => { finish(); });
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Gig title' })).not.toBeInTheDocument());
      expect(getGig).toHaveBeenCalled();
    });

    it('widens the gig to cover a schedule item outside it, and saves that', async () => {
      await openEditor();
      act(() => { schedule.props.onEntriesChange([{ start_time: '2026-07-12T17:00:00.000Z', end_time: null }]); });
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      await waitFor(() => expect(updateGig).toHaveBeenCalledWith('g1', expect.objectContaining({
        start: '2026-07-12T17:00:00.000Z',
        end: '2026-07-13T06:30:00.000Z',
      })));
    });

    it('leaves an all-day gig alone', async () => {
      vi.mocked(getGig).mockResolvedValue({ ...gig, start: '2026-07-12T12:00:00.000Z', end: '2026-07-12T12:00:00.000Z' } as any);
      await openEditor();
      act(() => { schedule.props.onEntriesChange([{ start_time: '2026-07-12T09:00:00.000Z', end_time: null }]); });
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Gig title' })).not.toBeInTheDocument());
      expect(updateGig).not.toHaveBeenCalled();
    });
  });

  it('shows what the gig needs per item on the Equipment tab (#184)', async () => {
    renderWithQuery(<GigPage {...baseProps} userRole="Manager" tab="equipment" />);
    expect(await screen.findByTestId('equipment-needed')).toHaveAttribute('data-gig', 'g1');
  });

  it('offers Set location for equipment on the Equipment tab to Admins and Managers only (E2)', async () => {
    const { unmount } = renderWithQuery(<GigPage {...baseProps} userRole="Manager" tab="equipment" />);
    expect(await screen.findByTestId('equipment-locations')).toHaveAttribute('data-can-edit', 'true');
    unmount();
    renderWithQuery(<GigPage {...baseProps} userRole="Staff" tab="equipment" />);
    expect(await screen.findByTestId('equipment-locations')).toHaveAttribute('data-can-edit', 'false');
  });

  it('shows the packing list on the Equipment tab, printed from the page Print menu (#39)', async () => {
    renderWithQuery(<GigPage {...baseProps} userRole="Manager" tab="equipment" />);
    const list = await screen.findByTestId('packing-list');
    expect(list.dataset.gig).toBe('g1');
    expect(list.dataset.hidePrint).toBe('true');
  });

  describe('printing', () => {
    beforeEach(() => { window.print = vi.fn(); localStorage.clear(); });

    it('lets Admins print the gig sheet with or without the financials page', async () => {
      const user = userEvent.setup();
      renderWithQuery(<GigPage {...baseProps} userRole="Admin" />);
      await user.click(await screen.findByRole('button', { name: 'Print' }));
      await user.click(await screen.findByRole('menuitem', { name: 'Gig sheet with financials' }));
      await waitFor(() => expect(window.print).toHaveBeenCalledTimes(1));
      expect(screen.getByTestId('print-sheet').dataset.financials).toBe('true');

      await user.click(screen.getByRole('button', { name: 'Print' }));
      await user.click(await screen.findByRole('menuitem', { name: 'Gig sheet' }));
      await waitFor(() => expect(window.print).toHaveBeenCalledTimes(2));
      expect(screen.getByTestId('print-sheet').dataset.financials).toBe('false');
    });

    it.each(['Staff', 'Viewer'] as const)('%s prints the gig sheet without financials', async (role) => {
      const user = userEvent.setup();
      renderWithQuery(<GigPage {...baseProps} userRole={role} />);
      await user.click(await screen.findByRole('button', { name: 'Print' }));
      expect(screen.queryByRole('menuitem', { name: 'Gig sheet with financials' })).not.toBeInTheDocument();
      await user.click(await screen.findByRole('menuitem', { name: 'Gig sheet' }));
      await waitFor(() => expect(window.print).toHaveBeenCalledTimes(1));
      expect(screen.getByTestId('print-sheet').dataset.financials).toBe('false');
    });

    it.each(['Admin', 'Staff'] as const)('%s prints the packing list from the Print menu, once it has loaded (#39)', async (role) => {
      const user = userEvent.setup();
      renderWithQuery(<GigPage {...baseProps} userRole={role} />);
      await user.click(await screen.findByRole('button', { name: 'Print' }));
      await user.click(await screen.findByRole('menuitem', { name: 'Packing list' }));
      const sheet = await screen.findByTestId('packing-print');
      expect(sheet.dataset.gig).toBe('g1');
      expect(sheet.closest('.no-print')).toBeNull();
      await waitFor(() => expect(window.print).toHaveBeenCalledTimes(1));
      expect(screen.queryByTestId('print-sheet')).not.toBeInTheDocument();
    });

    // #245 item 3: the printout has the columns chosen on screen.
    it('prints the packing list with the columns chosen on screen', async () => {
      const user = userEvent.setup();
      renderWithQuery(<GigPage {...baseProps} userRole="Manager" tab="equipment" />);
      expect((await screen.findByTestId('packing-list')).dataset.columns).toBe('location,notes,scanned_at,scanned_by,status');
      await user.click(screen.getByRole('button', { name: 'Only status' }));
      expect(screen.getByTestId('packing-list').dataset.columns).toBe('status');
      await user.click(screen.getByRole('button', { name: 'Print' }));
      await user.click(await screen.findByRole('menuitem', { name: 'Packing list' }));
      expect((await screen.findByTestId('packing-print')).dataset.columns).toBe('status');
    });

    it('starts the packing list with the columns remembered in this browser (#245)', async () => {
      localStorage.setItem('gigwrangler.packingList.columns', JSON.stringify(['notes', 'status']));
      try {
        const user = userEvent.setup();
        renderWithQuery(<GigPage {...baseProps} userRole="Manager" tab="equipment" />);
        expect((await screen.findByTestId('packing-list')).dataset.columns).toBe('notes,status');
        await user.click(screen.getByRole('button', { name: 'Only status' }));
        expect(JSON.parse(localStorage.getItem('gigwrangler.packingList.columns')!)).toEqual(['status']);
        await user.click(screen.getByRole('button', { name: 'Print' }));
        await user.click(await screen.findByRole('menuitem', { name: 'Packing list' }));
        expect((await screen.findByTestId('packing-print')).dataset.columns).toBe('status');
      } finally {
        localStorage.clear();
      }
    });

    it('hides the screen page and shows only the sheet when printing', async () => {
      renderWithQuery(<GigPage {...baseProps} userRole="Admin" />);
      await screen.findByRole('button', { name: 'Print' });
      expect(screen.getByRole('main').closest('.no-print')).not.toBeNull();
    });
  });
});

// B12: when the page moves to another gig before the first one has loaded, the late answer for
// the first gig is dropped, not shown over the second.
describe('GigPage: a late answer for another gig', () => {
  it('keeps showing the gig the page is on', async () => {
    let resolveFirst!: (g: any) => void;
    vi.mocked(getGig).mockImplementation((id: string) =>
      id === 'g1' ? new Promise((r) => { resolveFirst = r; }) : Promise.resolve({ ...gig, id: 'g2', title: 'Harbor Lights Gala' } as any));
    const { rerender } = renderWithQuery(<GigPage {...baseProps} gigId="g1" />);
    rerender(<GigPage {...baseProps} gigId="g2" />);
    expect((await screen.findAllByText('Harbor Lights Gala')).length).toBeGreaterThan(0);
    await act(async () => { resolveFirst(gig); });
    expect(screen.queryByText('Riverside Summer Series')).not.toBeInTheDocument();
    expect(screen.getAllByText('Harbor Lights Gala').length).toBeGreaterThan(0);
  });
});

// A10: how the page loads, fails and refreshes after a change. These hold before and after the
// move to react-query.
describe('GigPage: data loading (A10)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getGig).mockImplementation(() => Promise.resolve(gig as any));
  });

  it('shows a load error, and Retry loads the gig', async () => {
    vi.mocked(getGig).mockRejectedValueOnce(new Error('Gig not found'));
    renderWithQuery(<GigPage {...baseProps} />);
    expect(await screen.findByText('Gig not found')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Riverside Summer Series')).toBeInTheDocument();
  });

  it('loads the gig again after the organization reactivates itself', async () => {
    const inactiveGig = { ...gig, participants: gig.participants.map((p) => (p.organization_id === 'org-1' ? { ...p, inactive: true } : p)) };
    vi.mocked(getGig).mockResolvedValue(inactiveGig as any);
    const user = userEvent.setup();
    renderWithQuery(<GigPage {...baseProps} userRole="Manager" />);
    await user.click(await screen.findByRole('button', { name: 'Reactivate' }));
    await waitFor(() => expect(setGigParticipantInactive).toHaveBeenCalledWith('g1', 'org-1', false));
    await waitFor(() => expect(getGig).toHaveBeenCalledTimes(2));
  });

  it('loads the gig again when editing is done', async () => {
    const user = userEvent.setup();
    renderWithQuery(<GigPage {...baseProps} userRole="Admin" initialEditing />);
    await screen.findByRole('textbox', { name: 'Gig title' });
    const before = vi.mocked(getGig).mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(vi.mocked(getGig).mock.calls.length).toBeGreaterThan(before));
  });

  // Plan #466 part 3: Admins and Managers of any organization on the gig see the other organizations' crew.
  describe("other organizations' crew (#466)", () => {
    const rosterRow = (over: Record<string, unknown> = {}) => ({
      assignment_id: 'zz1', slot_id: 's9', organization_id: 'org-9', organization_name: 'Harbor Sound', user_id: 'u9',
      first_name: 'Sam', last_name: 'Rivera', role_name: 'Monitor Engineer', status: 'Confirmed',
      phone: '555-0177', email: 'sam@example.test', arrived_at: null, ...over,
    })
    const staffingCard = () => screen.getByRole('heading', { name: /Staffing/ }).closest('div.rounded-xl, [data-slot="card"]') as HTMLElement

    it('shows them, read-only, on the Staffing card with organization, phone and email', async () => {
      vi.mocked(fetchGigCrewRoster).mockResolvedValue([rosterRow()] as any)
      renderWithQuery(<GigPage {...baseProps} userRole="Manager" />)
      await screen.findByText('Riverside Summer Series')
      const card = staffingCard()
      expect(await within(card).findByText("Other organizations' crew")).toBeInTheDocument()
      expect(within(card).getByText('Sam Rivera')).toBeInTheDocument()
      expect(within(card).getByText('Harbor Sound')).toBeInTheDocument()
      expect(within(card).getByRole('link', { name: '555-0177' })).toHaveAttribute('href', 'tel:555-0177')
      expect(within(card).getByRole('link', { name: 'sam@example.test' })).toHaveAttribute('href', 'mailto:sam@example.test')
      expect((within(card).getByText('Sam Rivera').closest('tr') as HTMLElement).textContent).not.toMatch(/\$/) // no pay for them
      expect(within(card).queryByRole('button', { name: /edit|remove|add/i })).not.toBeInTheDocument()
    })

    it("leaves out this organization's own crew (the table above already lists them)", async () => {
      vi.mocked(fetchGigCrewRoster).mockResolvedValue([rosterRow({ organization_id: 'org-1', organization_name: 'Northwest Sound Co' })] as any)
      renderWithQuery(<GigPage {...baseProps} userRole="Admin" />)
      await screen.findByText('Riverside Summer Series')
      await waitFor(() => expect(fetchGigCrewRoster).toHaveBeenCalledWith('g1'))
      expect(screen.queryByText("Other organizations' crew")).not.toBeInTheDocument()
    })

    it('shows no block when there are none (Staff and Viewers get none from the server)', async () => {
      vi.mocked(fetchGigCrewRoster).mockResolvedValue([])
      renderWithQuery(<GigPage {...baseProps} userRole="Staff" />)
      await screen.findByText('Riverside Summer Series')
      expect(screen.queryByText("Other organizations' crew")).not.toBeInTheDocument()
    })

    it('hands them to the printed gig sheet', async () => {
      window.print = vi.fn()
      vi.mocked(fetchGigCrewRoster).mockResolvedValue([rosterRow()] as any)
      const user = userEvent.setup()
      renderWithQuery(<GigPage {...baseProps} userRole="Manager" />)
      await screen.findByText("Other organizations' crew")
      await user.click(await screen.findByRole('button', { name: 'Print' }))
      await user.click(await screen.findByRole('menuitem', { name: 'Gig sheet' }))
      await waitFor(() => expect(screen.getByTestId('print-sheet').dataset.otherCrew).toBe('Sam Rivera'))
    })
  })
});

// Plan #477 (Cameron 12-08): Next / Previous on the gig page.
describe('GigPage: Next and Previous (#477)', () => {
  const orgGig = (id: string, title: string, start: string) => ({ id, title, start, end: start });
  const orgGigs = [
    orgGig('g0', 'Earlier Gig', '2026-06-01T19:00:00Z'),
    orgGig('g1', 'Riverside Summer Series', '2026-07-12T19:00:00Z'),
    orgGig('g2', 'Later Gig', '2026-08-01T19:00:00Z'),
  ]
  const onOpenGig = vi.fn()
  const open = (props: Record<string, unknown> = {}) =>
    renderWithQuery(<GigPage {...baseProps} userRole="Admin" onOpenGig={onOpenGig} {...props} />)

  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    vi.clearAllMocks()
    schedule.state = 'idle'
    schedule.flush = () => Promise.resolve()
    vi.mocked(getGig).mockImplementation(() => Promise.resolve(gig as any))
    vi.mocked(getGigsForOrganization).mockResolvedValue(orgGigs as any)
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
  })

  it('steps through the list as last seen: where it is, and on to the next gig', async () => {
    saveGigNavContext('u-me', 'org-1', ['g2', 'g1', 'g0'])
    const user = userEvent.setup()
    open()
    expect(await screen.findByText('2 of 3')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Next gig' }))
    expect(onOpenGig).toHaveBeenCalledWith('g0', false)
    await user.click(screen.getByRole('button', { name: 'Previous gig' }))
    expect(onOpenGig).toHaveBeenLastCalledWith('g2', false)
  })

  it('without a list to follow, steps through all the gigs by date, with no position', async () => {
    const user = userEvent.setup()
    open()
    await screen.findByRole('button', { name: 'Next gig' })
    expect(screen.queryByText(/^\d+ of \d+$/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Next gig' }))
    expect(onOpenGig).toHaveBeenCalledWith('g2', false)
    await user.click(screen.getByRole('button', { name: 'Previous gig' }))
    expect(onOpenGig).toHaveBeenLastCalledWith('g0', false)
  })

  it('has no Next at the last gig of the list', async () => {
    saveGigNavContext('u-me', 'org-1', ['g0', 'g2', 'g1'])
    open()
    await screen.findByText('3 of 3')
    expect(screen.getByRole('button', { name: 'Next gig' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Previous gig' })).toBeEnabled()
  })

  it('is hidden when the organization has only this gig', async () => {
    vi.mocked(getGigsForOrganization).mockResolvedValue([orgGigs[1]] as any)
    open()
    await screen.findByText('Riverside Summer Series')
    await waitFor(() => expect(getGigsForOrganization).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: 'Next gig' })).not.toBeInTheDocument()
  })

  it.each(['Staff', 'Viewer'] as const)('%s can step too', async (role) => {
    open({ userRole: role })
    expect(await screen.findByRole('button', { name: 'Next gig' })).toBeInTheDocument()
  })

  it('is not offered when the page has nowhere to send you', async () => {
    renderWithQuery(<GigPage {...baseProps} userRole="Admin" />)
    await screen.findByText('Riverside Summer Series')
    expect(screen.queryByRole('button', { name: 'Next gig' })).not.toBeInTheDocument()
  })

  describe('while editing', () => {
    it('waits for the pending saves, then moves on', async () => {
      const order: string[] = []
      schedule.state = 'saved'
      schedule.flush = async () => { order.push('saved'); }
      onOpenGig.mockImplementation(() => order.push('moved'))
      const user = userEvent.setup()
      open({ initialEditing: true })
      await user.click(await screen.findByRole('button', { name: 'Next gig' }))
      await waitFor(() => expect(onOpenGig).toHaveBeenCalledWith('g2', true))
      expect(order).toEqual(['saved', 'moved'])
    })

    // Bug found in the dev smoke: edit mode entered with the Edit button (the address stays /gigs/<id>)
    // was dropped when stepping. The page says which mode it is in, whatever the address says.
    it('moves on in edit mode when it was entered with the Edit button', async () => {
      const user = userEvent.setup()
      open()
      await screen.findByRole('button', { name: 'Next gig' })
      await user.click(screen.getByRole('button', { name: 'Edit' }))
      await screen.findByRole('button', { name: 'Done' })
      await user.click(screen.getByRole('button', { name: 'Next gig' }))
      await waitFor(() => expect(onOpenGig).toHaveBeenCalledWith('g2', true))
    })

    it('moves on in view mode after Done, even though the address still says edit', async () => {
      const user = userEvent.setup()
      open({ initialEditing: true })
      await screen.findByRole('button', { name: 'Done' })
      await user.click(screen.getByRole('button', { name: 'Done' }))
      await screen.findByRole('button', { name: 'Edit' })
      await user.click(screen.getByRole('button', { name: 'Next gig' }))
      await waitFor(() => expect(onOpenGig).toHaveBeenCalledWith('g2', false))
    })

    it('stays on the gig, with a message, when a save failed', async () => {
      schedule.state = 'error'
      const user = userEvent.setup()
      open({ initialEditing: true })
      await user.click(await screen.findByRole('button', { name: 'Next gig' }))
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't save your changes. Stay on this gig and try again."))
      expect(onOpenGig).not.toHaveBeenCalled()
    })
  })

  describe('warm-up', () => {
    it('loads the gig either side in the background once this one has loaded, with a recorded list', async () => {
      saveGigNavContext('u-me', 'org-1', ['g0', 'g1', 'g2'])
      open()
      await screen.findByText('2 of 3')
      await waitFor(() => {
        expect(getGig).toHaveBeenCalledWith('g0')
        expect(getGig).toHaveBeenCalledWith('g2')
      }, { timeout: 5000 })
      expect(vi.mocked(getGig).mock.calls.map((c) => c[0]).filter((id) => id !== 'g1').sort()).toEqual(['g0', 'g2'])
    })

    it('does not, when stepping by date (no recorded list)', async () => {
      open()
      await screen.findByRole('button', { name: 'Next gig' })
      await new Promise((r) => setTimeout(r, 1500))
      expect(vi.mocked(getGig).mock.calls.every((c) => c[0] === 'g1')).toBe(true)
    })

    it('does not, when offline', async () => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
      saveGigNavContext('u-me', 'org-1', ['g0', 'g1', 'g2'])
      open()
      await screen.findByText('2 of 3')
      await new Promise((r) => setTimeout(r, 1500))
      expect(vi.mocked(getGig).mock.calls.every((c) => c[0] === 'g1')).toBe(true)
    })

    it('does not, on a data-saver connection', async () => {
      Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true })
      saveGigNavContext('u-me', 'org-1', ['g0', 'g1', 'g2'])
      open()
      await screen.findByText('2 of 3')
      await new Promise((r) => setTimeout(r, 1500))
      expect(vi.mocked(getGig).mock.calls.every((c) => c[0] === 'g1')).toBe(true)
      Object.defineProperty(navigator, 'connection', { value: undefined, configurable: true })
    })
  })
})

