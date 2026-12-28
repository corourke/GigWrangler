import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithQuery } from '../../../test/renderWithQuery';
import MobileKitEditor from './MobileKitEditor';
import { getKit, getKits, getKitsFlattenedSummary, getKitsThatWouldCycle, createKit, updateKit, getKitOptions, duplicateKit } from '../../../services/kit.service';
import { getAssets } from '../../../services/asset.service';
import { getItems, getContainerPieces } from '../../../services/equipmentItem.service';
import { getKitUpcomingGigs } from '../../../services/kitGigs.service';

// The real kit data hook and its seeding effect: only the services and the two sheets are stubbed.
vi.mock('../../../services/kit.service', () => ({
  getKit: vi.fn(), getKits: vi.fn(), getKitsFlattenedSummary: vi.fn(), getKitsThatWouldCycle: vi.fn(),
  createKit: vi.fn(), updateKit: vi.fn(), getKitOptions: vi.fn(), duplicateKit: vi.fn(),
}));
vi.mock('../../../services/asset.service', () => ({ getAssets: vi.fn() }));
vi.mock('../../../services/equipmentItem.service', () => ({ getItems: vi.fn(), getContainerPieces: vi.fn() }));
vi.mock('../../../services/kitGigs.service', () => ({ getKitUpcomingGigs: vi.fn(), duplicateKitForGig: vi.fn() }));
vi.mock('../../../services/gigLooseKit.service', () => ({ kitHasTrackingOnGig: vi.fn() }));
vi.mock('./QuickAddSheet', () => ({
  default: ({ open, onAdded }: any) => (open ? (
    <button onClick={() => onAdded({ itemId: 'i7', assetId: 'new-lot', reusedItem: false }, { name: 'Gaffer tape', category: 'Staging', quantity: 3 })}>finish</button>
  ) : null),
}));
vi.mock('./MoveToKitSheet', () => ({ default: () => null }));
vi.mock('./KitLinePickerSheet', () => ({
  default: ({ open, footerAction }: any) => (open ? <div>PickerSheet stub{footerAction && <button onClick={footerAction.onClick}>{footerAction.label}</button>}</div> : null),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const org = { id: 'org-1', name: 'Org' } as any;
const kitRow = () => ({
  id: 'k1', organization_id: 'org-1', name: 'FOH Rack', category: 'Audio', is_container: false, tag_number: null,
  kit_components: [
    { id: 'c1', quantity: 2, asset_id: null, equipment_item_id: 'i1', child_kit_id: null, item: { id: 'i1', manufacturer_model: 'XLR Cable', category: 'Audio' } },
  ],
});

beforeEach(() => {
  vi.mocked(getKit).mockReset().mockImplementation(async () => kitRow() as any);
  vi.mocked(getKits).mockReset().mockResolvedValue([]);
  vi.mocked(getKitsFlattenedSummary).mockReset().mockResolvedValue(new Map());
  vi.mocked(getKitsThatWouldCycle).mockReset().mockResolvedValue(new Set());
  vi.mocked(createKit).mockReset();
  vi.mocked(updateKit).mockReset();
  vi.mocked(getKitOptions).mockReset().mockResolvedValue([]);
  vi.mocked(duplicateKit).mockReset();
  vi.mocked(getAssets).mockReset().mockResolvedValue([]);
  vi.mocked(getItems).mockReset().mockResolvedValue([]);
  vi.mocked(getContainerPieces).mockReset().mockResolvedValue({ all: new Map(), active: new Map() } as any);
  vi.mocked(getKitUpcomingGigs).mockReset().mockResolvedValue([]);
});

describe('Quick Add on a saved kit keeps the unsaved edits', () => {
  it('keeps the new line, the other edits and the dirty state when the item list refreshes', async () => {
    renderWithQuery(<MobileKitEditor organization={org} userRole="Admin" kitId="k1" onBack={vi.fn()} onOpenKit={vi.fn()} />);
    expect(await screen.findByText('XLR Cable')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'FOH Rack 2' } });
    fireEvent.change(screen.getByLabelText('Quantity of XLR Cable'), { target: { value: '5' } });

    fireEvent.click(screen.getByRole('button', { name: 'Add items' }));
    fireEvent.click(await screen.findByRole('button', { name: "Can't find it? Quick Add" }));
    fireEvent.click(await screen.findByText('finish'));
    expect(await screen.findByText('Gaffer tape')).toBeInTheDocument();

    // Let any refetch the Quick Add started finish, then look again.
    await waitFor(() => expect(getItems).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 50));

    expect(screen.getByText('Gaffer tape')).toBeInTheDocument();
    expect(screen.getByLabelText('Quantity of Gaffer tape')).toHaveValue(3);
    expect(screen.getByLabelText('Name')).toHaveValue('FOH Rack 2');
    expect(screen.getByLabelText('Quantity of XLR Cable')).toHaveValue(5);
    expect(getKit).toHaveBeenCalledTimes(1);
  });
});
