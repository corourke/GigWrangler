import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithQuery } from '../../../test/renderWithQuery';
import MobileKitEditor from './MobileKitEditor';
import { useKitScreenData, useKitPickerData } from '../../kit/useKitScreenData';
import { getKitUpcomingGigs, duplicateKitForGig } from '../../../services/kitGigs.service';
import { kitHasTrackingOnGig } from '../../../services/gigLooseKit.service';
import { getKitOptions, duplicateKit } from '../../../services/kit.service';
import { toast } from 'sonner';

vi.mock('../../kit/useKitScreenData', () => ({ useKitScreenData: vi.fn(), useKitPickerData: vi.fn() }));
vi.mock('../../../services/kitGigs.service', () => ({ getKitUpcomingGigs: vi.fn(), duplicateKitForGig: vi.fn() }));
vi.mock('../../../services/gigLooseKit.service', () => ({ kitHasTrackingOnGig: vi.fn() }));
vi.mock('../../../services/kit.service', () => ({ getKitOptions: vi.fn(), duplicateKit: vi.fn() }));
vi.mock('./QuickAddSheet', () => ({
  default: ({ open, canAddCategory, onAdded }: any) => (open ? (
    <div>QuickAdd stub admin={String(canAddCategory)}<button onClick={() => onAdded({ itemId: 'i7', assetId: 'new-lot', reusedItem: false }, { name: 'Gaffer tape', category: 'Staging', quantity: 3 })}>finish</button></div>
  ) : null),
}));
vi.mock('./MoveToKitSheet', () => ({ default: ({ open, lineId, lineLabel }: any) => (open ? <div>MoveSheet stub {lineId} {lineLabel}</div> : null) }));
vi.mock('./KitLinePickerSheet', () => ({ default: ({ open, onAdd, footerAction }: any) => (open ? <div>PickerSheet stub{footerAction && <button onClick={footerAction.onClick}>{footerAction.label}</button>}<button onClick={() => onAdd([{ type: 'item', id: 'i9', name: 'Spare mic', subtitle: '', item: { id: 'i9', manufacturer_model: 'Spare mic', category: 'Audio', records: [] }, owned: 1, available: 1, excludedReason: null }])}>pick</button></div> : null) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const org = { id: 'org-1', name: 'Org' } as any;
const gigs = [
  { gigId: 'g1', assignmentId: 'a1', title: 'Spring Gala', start: '2026-12-30T18:00:00Z', end: '2026-12-30T23:00:00Z' },
  { gigId: 'g2', assignmentId: 'a2', title: 'Fall Ball', start: '2027-01-02T18:00:00Z', end: '2027-01-02T23:00:00Z' },
];
const kitRow = {
  id: 'k1', organization_id: 'org-1', name: 'FOH Rack', category: 'Audio', is_container: false, tag_number: null, description: '', tags: [], rental_value: null,
  kit_components: [
    { id: 'c1', quantity: 2, asset_id: null, equipment_item_id: 'i1', child_kit_id: null, item: { id: 'i1', manufacturer_model: 'XLR Cable', category: 'Audio' } },
    { id: 'c2', quantity: 3, asset_id: 'a5', equipment_item_id: null, child_kit_id: null, asset: { id: 'a5', manufacturer_model: 'Gaffer tape', quantity: 5, status: 'Active' } },
  ],
};
let saveKit: any; let reload: any;
const screenData = (over: any = {}) => ({
  kit: kitRow, kitLoadedAt: 1, isLoading: false, error: null, reload, items: new Map(), containerPieces: { all: new Map(), active: new Map() },
  childKitSummaries: new Map(), afterKitChange: vi.fn(), refreshItems: vi.fn(), saveKit, ...over,
});
const setup = (kitId: string | null = 'k1', over: any = {}, role: any = 'Admin') => {
  (useKitScreenData as any).mockReturnValue(screenData(over));
  (useKitPickerData as any).mockReturnValue({ data: { assets: [], kits: [], summaries: new Map(), cyclicKitIds: new Set() }, isLoading: false });
  const onBack = vi.fn(); const onOpenKit = vi.fn();
  renderWithQuery(<MobileKitEditor organization={org} userRole={role} kitId={kitId} onBack={onBack} onOpenKit={onOpenKit} />);
  return { onBack, onOpenKit };
};

describe('MobileKitEditor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    saveKit = vi.fn().mockResolvedValue({ id: 'k1' });
    reload = vi.fn();
    (getKitUpcomingGigs as any).mockResolvedValue([]);
    (kitHasTrackingOnGig as any).mockResolvedValue(false);
    (getKitOptions as any).mockResolvedValue([]);
  });

  it('shows the kit\'s name, category and lines', async () => {
    setup();
    expect(await screen.findByDisplayValue('FOH Rack')).toBeInTheDocument();
    expect(screen.getByText('XLR Cable')).toBeInTheDocument();
    expect(screen.getByLabelText('Quantity of XLR Cable')).toHaveValue(2);
  });

  it('offers Items or Container with the desktop\'s captions, and saves the choice', async () => {
    setup();
    await screen.findByDisplayValue('FOH Rack');
    expect(screen.getByText('Each line is confirmed when packed')).toBeInTheDocument();
    expect(screen.getByText('Checked off as one, by its tag')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Items/ })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: /Container/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveKit).toHaveBeenCalled());
    expect(saveKit.mock.calls[0][0].kitData).toMatchObject({ is_container: true });
  });

  describe('the live-kit banner', () => {
    it('asks about this organization\'s upcoming gigs, and says nothing when there are none', async () => {
      setup();
      await screen.findByDisplayValue('FOH Rack');
      await waitFor(() => expect(getKitUpcomingGigs).toHaveBeenCalledWith('k1', 'org-1'));
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });
    it('shows the count, and asks before saving a change to a kit in use', async () => {
      (getKitUpcomingGigs as any).mockResolvedValue(gigs);
      setup();
      expect(await screen.findByText('Used on 2 upcoming gigs. Edits update all of them.')).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'FOH Rack v2' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText('Save changes? This kit is used on 2 upcoming gigs.')).toBeInTheDocument();
      expect(saveKit).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
      await waitFor(() => expect(saveKit).toHaveBeenCalled());
    });
    it('Cancel in that question saves nothing', async () => {
      (getKitUpcomingGigs as any).mockResolvedValue(gigs);
      setup();
      await screen.findByText(/Used on 2 upcoming gigs/);
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
      expect(saveKit).not.toHaveBeenCalled();
    });
    it('Duplicate for <gig>: copies the kit for that gig and opens the copy', async () => {
      (getKitUpcomingGigs as any).mockResolvedValue(gigs);
      (duplicateKitForGig as any).mockResolvedValue({ id: 'copy-1', name: 'FOH Rack (Spring Gala)' });
      const { onOpenKit } = setup();
      fireEvent.click(await screen.findByRole('button', { name: 'Duplicate for Spring Gala' }));
      await waitFor(() => expect(duplicateKitForGig).toHaveBeenCalledWith({ kitId: 'k1', kitName: 'FOH Rack', gigId: 'g1', gigTitle: 'Spring Gala', organizationId: 'org-1' }));
      await waitFor(() => expect(onOpenKit).toHaveBeenCalledWith('copy-1'));
    });
    it('warns, and never blocks, when the gig has packing progress for the kit', async () => {
      (getKitUpcomingGigs as any).mockResolvedValue(gigs);
      (kitHasTrackingOnGig as any).mockResolvedValue(true);
      (duplicateKitForGig as any).mockResolvedValue({ id: 'copy-1', name: 'x' });
      const { onOpenKit } = setup();
      fireEvent.click(await screen.findByRole('button', { name: 'Duplicate for Spring Gala' }));
      expect(await screen.findByText('This gig already has packing progress for this kit. The copy starts with none.')).toBeInTheDocument();
      expect(kitHasTrackingOnGig).toHaveBeenCalledWith('k1', 'g1');
      expect(duplicateKitForGig).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
      await waitFor(() => expect(onOpenKit).toHaveBeenCalledWith('copy-1'));
    });
    it('Cancel at the packing warning leaves everything as it was', async () => {
      (getKitUpcomingGigs as any).mockResolvedValue(gigs);
      (kitHasTrackingOnGig as any).mockResolvedValue(true);
      setup();
      fireEvent.click(await screen.findByRole('button', { name: 'Duplicate for Spring Gala' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
      expect(duplicateKitForGig).not.toHaveBeenCalled();
    });
    it('shows an error if the copy could not be made', async () => {
      (getKitUpcomingGigs as any).mockResolvedValue(gigs);
      (duplicateKitForGig as any).mockRejectedValue(new Error('nope'));
      const { onOpenKit } = setup();
      fireEvent.click(await screen.findByRole('button', { name: 'Duplicate for Spring Gala' }));
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('nope'));
      expect(onOpenKit).not.toHaveBeenCalled();
    });
  });

  it('removes a line, and saves only what changed with the lines it loaded', async () => {
    setup();
    await screen.findByDisplayValue('FOH Rack');
    fireEvent.click(screen.getByRole('button', { name: 'Remove XLR Cable' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveKit).toHaveBeenCalled());
    const [{ kitData, loadedComponentIds }] = saveKit.mock.calls[0];
    expect(kitData.name).toBeUndefined();
    expect(kitData.components.map((c: any) => c.asset_id ?? c.equipment_item_id)).toEqual(['a5']);
    expect(loadedComponentIds).toEqual(['c1', 'c2']);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Kit saved'));
  });

  it('adds lines from the picker', async () => {
    setup();
    await screen.findByDisplayValue('FOH Rack');
    fireEvent.click(screen.getByRole('button', { name: 'Add items' }));
    fireEvent.click(await screen.findByText('pick'));
    expect(await screen.findByText('Spare mic')).toBeInTheDocument();
  });

  // "N of any" lines: an item (not one of its units or lots) with a quantity, saved as an equipment_item_id line.
  describe('"N of any" lines', () => {
    it('an item picked from the picker is an "any" line, with its quantity changed, saved by its item', async () => {
      setup(null, { kit: null });
      fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Mic Case' } });
      fireEvent.click(screen.getByRole('button', { name: 'Add items' }));
      fireEvent.click(await screen.findByText('pick'));
      const qty = await screen.findByLabelText('Quantity of Spare mic');
      expect(qty).toHaveValue(1);
      fireEvent.change(qty, { target: { value: '3' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(saveKit).toHaveBeenCalled());
      expect(saveKit.mock.calls[0][0].kitData.components).toEqual([expect.objectContaining({ equipment_item_id: 'i9', asset_id: undefined, child_kit_id: undefined, quantity: 3 })]);
    });

    it('an existing "any" line\'s quantity can be changed, and is saved with its id and item', async () => {
      setup()
      await screen.findByDisplayValue('FOH Rack');
      fireEvent.change(screen.getByLabelText('Quantity of XLR Cable'), { target: { value: '5' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(saveKit).toHaveBeenCalled());
      expect(saveKit.mock.calls[0][0].kitData.components).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: 'c1', equipment_item_id: 'i1', quantity: 5 }),
      ]));
    });

    it('a picked "any" line can be removed again before saving', async () => {
      setup(null, { kit: null });
      fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Mic Case' } });
      fireEvent.click(screen.getByRole('button', { name: 'Add items' }));
      fireEvent.click(await screen.findByText('pick'));
      fireEvent.click(await screen.findByRole('button', { name: 'Remove Spare mic' }));
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText('Add at least one item or kit')).toBeInTheDocument();
      expect(saveKit).not.toHaveBeenCalled();
    });
  });

  it('opens the Move to kit sheet for a line', async () => {
    setup();
    await screen.findByDisplayValue('FOH Rack');
    fireEvent.click(screen.getByRole('button', { name: 'Move XLR Cable to another kit' }));
    expect(await screen.findByText(/MoveSheet stub c1 2 × XLR Cable/)).toBeInTheDocument();
  });

  it('a new kit asks for a name and a line, makes no gig query, and creates the kit', async () => {
    setup(null, { kit: null });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Kit name is required')).toBeInTheDocument();
    expect(saveKit).not.toHaveBeenCalled();
    expect(getKitUpcomingGigs).not.toHaveBeenCalled();
  });

  it('a new kit with a name and a line is created for the organization', async () => {
    const { onBack } = setup(null, { kit: null });
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Mic Case' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add items' }));
    fireEvent.click(await screen.findByText('pick'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveKit).toHaveBeenCalled());
    const [{ kitData, loadedComponentIds }] = saveKit.mock.calls[0];
    expect(kitData).toMatchObject({ organization_id: 'org-1', name: 'Mic Case', is_container: false });
    expect(kitData.components).toEqual([expect.objectContaining({ equipment_item_id: 'i9', quantity: 1 })]);
    expect(loadedComponentIds).toEqual([]);
    await waitFor(() => expect(onBack).toHaveBeenCalled());
  });

  it('shows the service\'s message if the save fails, and stays', async () => {
    saveKit.mockRejectedValue(new Error('Circular reference'));
    const { onBack } = setup();
    await screen.findByDisplayValue('FOH Rack');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Circular reference'));
    expect(onBack).not.toHaveBeenCalled();
  });

  it('says when the kit could not load, with Retry', async () => {
    setup('k1', { kit: null, error: 'Failed to load kit' });
    expect(screen.getByText("Couldn't load this kit. Try again.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(reload).toHaveBeenCalled();
  });

  it('shows loading while the kit loads', () => {
    setup('k1', { kit: null, isLoading: true });
    expect(screen.getByText('Loading…')).toBeInTheDocument();
  });

  it('an empty kit says what to do', async () => {
    setup('k1', { kit: { ...kitRow, kit_components: [] } });
    expect(await screen.findByText('This kit has nothing in it yet.')).toBeInTheDocument();
  });

  describe('the "…" menu in the header: Duplicate kit', () => {
    it('asks first, then copies the saved kit and opens the copy', async () => {
      (duplicateKit as any).mockResolvedValue({ id: 'copy-1', name: 'FOH Rack (Copy)' });
      const { onOpenKit } = setup();
      await screen.findByDisplayValue('FOH Rack');
      const ue = userEvent.setup();
      await ue.click(screen.getByRole('button', { name: 'Kit actions' }));
      await ue.click(await screen.findByRole('menuitem', { name: 'Duplicate kit' }));
      expect(await screen.findByText('Duplicate FOH Rack? A copy is made and opened.')).toBeInTheDocument();
      expect(duplicateKit).not.toHaveBeenCalled();
      await ue.click(screen.getByRole('button', { name: 'Duplicate' }));
      await waitFor(() => expect(duplicateKit).toHaveBeenCalledWith('k1'));
      await waitFor(() => expect(onOpenKit).toHaveBeenCalledWith('copy-1'));
      expect(toast.success).toHaveBeenCalledWith('Kit duplicated');
    });
    it('Cancel copies nothing', async () => {
      setup();
      await screen.findByDisplayValue('FOH Rack');
      const ue = userEvent.setup();
      await ue.click(screen.getByRole('button', { name: 'Kit actions' }));
      await ue.click(await screen.findByRole('menuitem', { name: 'Duplicate kit' }));
      await ue.click(await screen.findByRole('button', { name: 'Cancel' }));
      expect(duplicateKit).not.toHaveBeenCalled();
    });
    it('shows the reason if the copy fails, and stays', async () => {
      (duplicateKit as any).mockRejectedValue(new Error('nope'));
      const { onOpenKit } = setup();
      await screen.findByDisplayValue('FOH Rack');
      const ue = userEvent.setup();
      await ue.click(screen.getByRole('button', { name: 'Kit actions' }));
      await ue.click(await screen.findByRole('menuitem', { name: 'Duplicate kit' }));
      await ue.click(await screen.findByRole('button', { name: 'Duplicate' }));
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('nope'));
      expect(onOpenKit).not.toHaveBeenCalled();
    });
    it('is not there for a new kit (nothing to copy yet)', () => {
      setup(null, { kit: null });
      expect(screen.queryByRole('button', { name: 'Kit actions' })).not.toBeInTheDocument();
    });
    it('with unsaved changes it asks to save first (the copy would not have them)', async () => {
      setup();
      await screen.findByDisplayValue('FOH Rack');
      fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'FOH Rack 2' } });
      const ue = userEvent.setup();
      await ue.click(screen.getByRole('button', { name: 'Kit actions' }));
      const item = await screen.findByRole('menuitem', { name: /Duplicate kit/ });
      expect(item).toHaveAttribute('aria-disabled', 'true');
      expect(screen.getByText('Save your changes first')).toBeInTheDocument();
    });
  });

  describe('Move to kit with unsaved changes', () => {
    it('is off, with the reason, so the change that follows can\'t drop them', async () => {
      setup();
      await screen.findByDisplayValue('FOH Rack');
      expect(screen.getByRole('button', { name: 'Move XLR Cable to another kit' })).toBeEnabled();
      fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'FOH Rack 2' } });
      const move = screen.getByRole('button', { name: 'Move XLR Cable to another kit' });
      expect(move).toBeDisabled();
      expect(move).toHaveAttribute('title', 'Save your changes first');
    });
  });

  describe('Quick Add in the Add to kit picker', () => {
    const openPicker = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add items' }));
      return screen.findByText('PickerSheet stub');
    };
    it('adds the new lot to the kit as a line, at the quantity typed, and it is saved', async () => {
      setup(null, { kit: null });
      fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Tape Kit' } });
      await openPicker();
      fireEvent.click(screen.getByRole('button', { name: "Can't find it? Quick Add" }));
      fireEvent.click(await screen.findByText('finish'));
      expect(await screen.findByText('Gaffer tape')).toBeInTheDocument();
      expect(screen.getByLabelText('Quantity of Gaffer tape')).toHaveValue(3);
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(saveKit).toHaveBeenCalled());
      expect(saveKit.mock.calls[0][0].kitData.components).toEqual([expect.objectContaining({ asset_id: 'new-lot', quantity: 3 })]);
    });
    it('an Admin can add categories there; a Manager can\'t', async () => {
      setup(null, { kit: null }, 'Manager');
      await openPicker();
      fireEvent.click(screen.getByRole('button', { name: "Can't find it? Quick Add" }));
      expect(await screen.findByText('QuickAdd stub admin=false')).toBeInTheDocument();
    });
    it('an Admin sees category adding on', async () => {
      setup(null, { kit: null }, 'Admin');
      await openPicker();
      fireEvent.click(screen.getByRole('button', { name: "Can't find it? Quick Add" }));
      expect(await screen.findByText('QuickAdd stub admin=true')).toBeInTheDocument();
    });
  });
});
