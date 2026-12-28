import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import EditListSheet from './EditListSheet';
import { gigPlanService } from '../../../services/mobile/gigPlan.service';
import { offlineSyncService } from '../../../services/mobile/offlineSync.service';
import { orgIndexService } from '../../../services/mobile/orgIndex.service';
import { loadKitWarnings, loadRecordWarnings } from '../../../services/mobile/planWarnings.service';

vi.mock('../../../services/mobile/gigPlan.service', () => ({
  gigPlanService: { addPlannedKit: vi.fn(), removePlannedKit: vi.fn(), setLooseLine: vi.fn(), removeLooseLine: vi.fn() },
}));
vi.mock('../../../services/mobile/offlineSync.service', () => ({
  OUTBOX_SYNCED_EVENT: 'gigwrangler:outbox-synced',
  offlineSyncService: { changeCounts: vi.fn() },
}));
vi.mock('../../../services/mobile/orgIndex.service', () => ({ orgIndexService: { refresh: vi.fn() } }));
vi.mock('../../../services/mobile/planWarnings.service', () => ({ loadKitWarnings: vi.fn(), loadRecordWarnings: vi.fn() }));
vi.mock('../gear/QuickAddSheet', () => ({
  default: ({ open, onAdded }: any) => (open ? (
    <div>QuickAdd stub<button onClick={() => onAdded({ itemId: 'i9', assetId: 'new-lot', reusedItem: false }, { name: 'Gaffer tape', category: 'Staging', quantity: 3 })}>finish</button></div>
  ) : null),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const packingList = (extra: any = {}) => ({
  gig_id: 'gig-1',
  top_level_kit_ids: ['rack', 'hidden'],
  tracking: [],
  kits: [
    { kit_id: 'rack', added_at_pack_out: false, kit: { id: 'rack', name: 'Rack', loose_for_gig_id: null } },
    { kit_id: 'popup', added_at_pack_out: true, kit: { id: 'popup', name: 'Added on the day', loose_for_gig_id: null } },
    { kit_id: 'hidden', added_at_pack_out: false, kit: {
      id: 'hidden', name: 'Loose Items', loose_for_gig_id: 'gig-1',
      direct_assets: [{ asset_id: 'lot-1', quantity: 4, line_id: 'line-1', asset: { id: 'lot-1', manufacturer_model: 'XLR Cable', tag_number: null, quantity: 10 } }],
      any_lines: [{ item_id: 'di', item_name: 'DI Box', quantity: 2, line_id: 'line-2' }],
    } },
  ],
  ...extra,
});
const index = {
  org_id: 'org-1', fetched_at: 0,
  kits: [{ id: 'rack', name: 'Rack', tag_number: null, is_container: false }, { id: 'mic', name: 'Mic Case', tag_number: 'MC-1', is_container: true }],
  records: [
    { id: 'lot-1', tag_number: null, serial_number: null, quantity: 10, status: 'Active', equipment_item_id: 'xlr', item_name: 'XLR Cable' },
    { id: 'stand-1', tag_number: 'ST-1', serial_number: null, quantity: 1, status: 'Active', equipment_item_id: 'stand', item_name: 'Speaker Stand' },
    { id: 'di-1', tag_number: null, serial_number: null, quantity: 1, status: 'Active', equipment_item_id: 'di', item_name: 'DI Box' },
    { id: 'di-2', tag_number: null, serial_number: null, quantity: 1, status: 'Maintenance', equipment_item_id: 'di', item_name: 'DI Box' },
  ],
};

let guard: any; let check: any; let onChanged: any; let onClose: any;
const setup = (list: any = packingList(), props: any = {}) => {
  render(
    <EditListSheet open onClose={onClose} gigId="gig-1" organizationId="org-1" userId="user-1" canAddCategory
      packingList={list} orgIndex={index as any} checkAddition={check} guardAddition={guard} onChanged={onChanged} {...props} />,
  );
};

beforeEach(() => {
  vi.clearAllMocks();
  guard = vi.fn(async (_messages: string[], proceed: () => Promise<void>) => { await proceed(); });
  check = vi.fn().mockResolvedValue([]);
  onChanged = vi.fn().mockResolvedValue(undefined);
  onClose = vi.fn();
  (offlineSyncService.changeCounts as any).mockResolvedValue({ waiting: 0, failed: 0 });
  (loadKitWarnings as any).mockResolvedValue([]);
  (loadRecordWarnings as any).mockResolvedValue([]);
  (gigPlanService.addPlannedKit as any).mockResolvedValue(true);
  (gigPlanService.removePlannedKit as any).mockResolvedValue(true);
  (gigPlanService.setLooseLine as any).mockResolvedValue('line-new');
  (gigPlanService.removeLooseLine as any).mockResolvedValue(undefined);
  (orgIndexService.refresh as any).mockResolvedValue(index);
});

describe('EditListSheet: what is on the list', () => {
  it('shows the planned kits (not the ones added on the day, nor the loose-items kit) and the loose lines', async () => {
    setup();
    expect(screen.getByText('Planned kits')).toBeInTheDocument();
    expect(screen.getByText('Rack')).toBeInTheDocument();
    expect(screen.queryByText('Added on the day')).not.toBeInTheDocument();
    expect(screen.getByText('Loose items')).toBeInTheDocument();
    expect(screen.getByText('XLR Cable')).toBeInTheDocument();
    expect(screen.getByText('DI Box')).toBeInTheDocument();
    expect(screen.getByLabelText('Quantity of XLR Cable')).toHaveValue(4);
  });
  it('says what is missing', () => {
    setup(packingList({ kits: [], top_level_kit_ids: [] }));
    expect(screen.getByText('No kits planned yet.')).toBeInTheDocument();
    expect(screen.getByText('No loose items yet.')).toBeInTheDocument();
  });
  it('shows how many changes are waiting to send and how many couldn\'t sync', async () => {
    (offlineSyncService.changeCounts as any).mockResolvedValue({ waiting: 2, failed: 1 });
    setup();
    expect(await screen.findByText('2 changes waiting to send')).toBeInTheDocument();
    expect(screen.getByText("1 change couldn't sync")).toBeInTheDocument();
    expect(offlineSyncService.changeCounts).toHaveBeenCalledWith('gig:gig-1');
  });
  it('says nothing about the queue when it is empty', async () => {
    setup();
    await waitFor(() => expect(offlineSyncService.changeCounts).toHaveBeenCalled());
    expect(screen.queryByText(/waiting to send/)).not.toBeInTheDocument();
  });
});

describe('EditListSheet: planned kits', () => {
  it('removes a kit with no packing progress at once', async () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Rack' }));
    await waitFor(() => expect(gigPlanService.removePlannedKit).toHaveBeenCalledWith({ gigId: 'gig-1', organizationId: 'org-1', kitId: 'rack', clearTracking: false }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });
  it('warns, never blocks, when the kit has packing progress, and clears its check marks if confirmed', async () => {
    setup(packingList({ tracking: [{ gig_id: 'gig-1', kit_id: 'rack', asset_id: 'a1', status: 'Checked Out' }] }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Rack' }));
    expect(await screen.findByText('This kit has packing progress. Removing it clears its check marks.')).toBeInTheDocument();
    expect(gigPlanService.removePlannedKit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(gigPlanService.removePlannedKit).toHaveBeenCalledWith({ gigId: 'gig-1', organizationId: 'org-1', kitId: 'rack', clearTracking: true }));
  });
  it('Cancel at that warning removes nothing', async () => {
    setup(packingList({ tracking: [{ gig_id: 'gig-1', kit_id: 'rack', asset_id: 'a1' }] }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Rack' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(gigPlanService.removePlannedKit).not.toHaveBeenCalled();
  });
  it('adds a kit from the organization\'s kits, after the same second look as anything added at pack-out', async () => {
    check.mockResolvedValue(['Mic Case is on another gig at the same time.']);
    (loadKitWarnings as any).mockResolvedValue(['Mic Case is already inside Rack on this gig.']);
    setup();
    fireEvent.click(screen.getByRole('button', { name: '+ Add kit' }));
    fireEvent.click(await screen.findByRole('option', { name: /Mic Case/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add 1' }));
    await waitFor(() => expect(gigPlanService.addPlannedKit).toHaveBeenCalledWith({
      gigId: 'gig-1', organizationId: 'org-1', userId: 'user-1', kit: { id: 'mic', name: 'Mic Case', tag_number: 'MC-1', is_container: true } }));
    expect(check).toHaveBeenCalledWith({ kitIds: ['mic'] });
    expect(guard).toHaveBeenCalledWith(['Mic Case is on another gig at the same time.', 'Mic Case is already inside Rack on this gig.'], expect.any(Function));
    expect(loadKitWarnings).toHaveBeenCalledWith('org-1', expect.objectContaining({ id: 'mic' }), [{ id: 'rack', name: 'Rack' }]);
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });
  it('a kit already on the gig can\'t be picked again', async () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: '+ Add kit' }));
    const row = await screen.findByRole('option', { name: /Rack/ });
    expect(row).toHaveAttribute('aria-disabled', 'true');
    expect(within(row).getByText('Already on this gig')).toBeInTheDocument();
  });
});

describe('EditListSheet: loose items', () => {
  it('adds a unit or lot from the organization\'s equipment, one of it to start with, after the second look', async () => {
    check.mockResolvedValue(['Speaker Stand is also on Fall Ball.']);
    (loadRecordWarnings as any).mockResolvedValue([]);
    setup();
    fireEvent.click(screen.getByRole('button', { name: '+ Add item' }));
    fireEvent.click(await screen.findByRole('option', { name: /Speaker Stand/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add 1' }));
    await waitFor(() => expect(gigPlanService.setLooseLine).toHaveBeenCalledWith(expect.objectContaining({
      gigId: 'gig-1', organizationId: 'org-1', quantity: 1, record: expect.objectContaining({ id: 'stand-1', manufacturer_model: 'Speaker Stand', tag_number: 'ST-1' }) })));
    expect(check).toHaveBeenCalledWith({ records: [expect.objectContaining({ asset_id: 'stand-1', quantity: 1 })] });
    expect(guard).toHaveBeenCalledWith(['Speaker Stand is also on Fall Ball.'], expect.any(Function));
  });
  it('what is already a loose line can\'t be picked again', async () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: '+ Add item' }));
    const row = await screen.findByRole('option', { name: /XLR Cable/ });
    expect(row).toHaveAttribute('aria-disabled', 'true');
  });
  it('changes a line\'s quantity (kept to the lot\'s size) when the field is left, keeping the line\'s id', async () => {
    setup();
    const input = screen.getByLabelText('Quantity of XLR Cable');
    fireEvent.change(input, { target: { value: '25' } });
    fireEvent.blur(input);
    await waitFor(() => expect(gigPlanService.setLooseLine).toHaveBeenCalledWith(expect.objectContaining({ lineId: 'line-1', quantity: 10, record: expect.objectContaining({ id: 'lot-1' }) })));
  });
  it('changes an "any" line\'s quantity by its item', async () => {
    setup();
    const input = screen.getByLabelText('Quantity of DI Box');
    fireEvent.change(input, { target: { value: '3' } });
    fireEvent.blur(input);
    await waitFor(() => expect(gigPlanService.setLooseLine).toHaveBeenCalledWith(expect.objectContaining({ lineId: 'line-2', quantity: 3, item: expect.objectContaining({ id: 'di' }) })));
  });
  it('a quantity that is not a whole number of at least 1 changes nothing', async () => {
    setup();
    const input = screen.getByLabelText('Quantity of XLR Cable');
    fireEvent.change(input, { target: { value: '0' } });
    fireEvent.blur(input);
    expect(gigPlanService.setLooseLine).not.toHaveBeenCalled();
    expect(input).toHaveValue(4);
  });
  it('removes a line', async () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Remove XLR Cable from loose items' }));
    await waitFor(() => expect(gigPlanService.removeLooseLine).toHaveBeenCalledWith({ gigId: 'gig-1', organizationId: 'org-1', lineId: 'line-1' }));
  });
  describe('"N of any" lines', () => {
    const openAnyMode = async () => {
      fireEvent.click(screen.getByRole('button', { name: '+ Add item' }));
      fireEvent.click(await screen.findByRole('radio', { name: 'Any of an item' }));
    };
    it('the picker has two modes, units and lots (to start) and any of an item', async () => {
      setup();
      fireEvent.click(screen.getByRole('button', { name: '+ Add item' }));
      expect(await screen.findByRole('radio', { name: 'Units and lots' })).toBeChecked();
      expect(screen.getByRole('radio', { name: 'Any of an item' })).not.toBeChecked();
      expect(screen.getByRole('option', { name: /Speaker Stand/ })).toBeInTheDocument();
    });
    it('"Any of an item" lists each item once, with how many of it are available', async () => {
      setup();
      await openAnyMode();
      expect(await screen.findByRole('option', { name: /XLR Cable/ })).toHaveTextContent('10 available');
      expect(screen.getByRole('option', { name: /DI Box/ })).toHaveTextContent('1 available');
      expect(screen.getAllByRole('option').filter((o) => /DI Box/.test(o.textContent ?? ''))).toHaveLength(1);
    });
    it('an item that is already an "any" line can\'t be picked again', async () => {
      setup();
      await openAnyMode();
      const row = await screen.findByRole('option', { name: /DI Box/ });
      expect(row).toHaveAttribute('aria-disabled', 'true');
      expect(within(row).getByText('Already in loose items')).toBeInTheDocument();
    });
    it('adds the item as an "any" line of 1 (the quantity is set in the list), with no overlap check', async () => {
      setup();
      await openAnyMode();
      fireEvent.click(await screen.findByRole('option', { name: /Speaker Stand/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Add 1' }));
      await waitFor(() => expect(gigPlanService.setLooseLine).toHaveBeenCalledWith(expect.objectContaining({
        gigId: 'gig-1', organizationId: 'org-1', quantity: 1, item: { id: 'stand', manufacturer_model: 'Speaker Stand' } })));
      expect((gigPlanService.setLooseLine as any).mock.calls[0][0]).not.toHaveProperty('record');
      expect(check).not.toHaveBeenCalled();
      expect(guard).toHaveBeenCalledWith([], expect.any(Function));
    });
    it('searches the items as you type', async () => {
      setup();
      await openAnyMode();
      fireEvent.change(await screen.findByLabelText('Search equipment and kits'), { target: { value: 'stand' } });
      expect(screen.queryByRole('option', { name: /XLR Cable/ })).not.toBeInTheDocument();
      expect(screen.getByRole('option', { name: /Speaker Stand/ })).toBeInTheDocument();
    });
    it('reopening the picker starts in units and lots again', async () => {
      setup();
      await openAnyMode();
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      fireEvent.click(screen.getByRole('button', { name: '+ Add item' }));
      expect(await screen.findByRole('radio', { name: 'Units and lots' })).toBeChecked();
    });
  });

  it('Quick Add inside the picker: the new lot is added as a loose line', async () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Can\'t find it? Quick Add' }));
    fireEvent.click(await screen.findByText('finish'));
    await waitFor(() => expect(gigPlanService.setLooseLine).toHaveBeenCalledWith(expect.objectContaining({
      gigId: 'gig-1', quantity: 3, record: expect.objectContaining({ id: 'new-lot', manufacturer_model: 'Gaffer tape', quantity: 3 }) })));
    expect(orgIndexService.refresh).toHaveBeenCalledWith('org-1');
  });
  it('tells a Manager\'s Quick Add it cannot add categories', async () => {
    setup(packingList(), { canAddCategory: false });
    fireEvent.click(screen.getByRole('button', { name: 'Can\'t find it? Quick Add' }));
    expect(await screen.findByText('QuickAdd stub')).toBeInTheDocument();
  });
});
