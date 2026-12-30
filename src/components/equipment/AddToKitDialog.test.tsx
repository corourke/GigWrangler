import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithQuery as render } from '../../test/renderWithQuery';
import AddToKitDialog, { type AddToKitRecord } from './AddToKitDialog';
import { getKitOptions, getKitAssetLines, addRecordsToKit, createKit } from '../../services/kit.service';
import { loadMoveWarnings } from '../../services/moveWarnings.service';
import { toast } from 'sonner';

vi.mock('../../services/kit.service', () => ({ getKitOptions: vi.fn(), getKitAssetLines: vi.fn(), addRecordsToKit: vi.fn(), createKit: vi.fn() }));
vi.mock('../../services/moveWarnings.service', () => ({ loadMoveWarnings: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const unit: AddToKitRecord = { id: 'a1', label: 'QSC K12.2 DSL-0101', isLot: false, of: 1, unplaced: 1 };
const lot: AddToKitRecord = { id: 'a2', label: 'XLR Cable, 25 ft (lot of 10)', isLot: true, of: 10, unplaced: 6 };

const setup = (records = [unit, lot]) => {
  const onAdded = vi.fn(); const onClose = vi.fn();
  render(<AddToKitDialog open organizationId="org-1" records={records} onAdded={onAdded} onClose={onClose} />);
  return { onAdded, onClose };
};
const choose = async (name: string) => fireEvent.click(await screen.findByRole('option', { name }));

beforeEach(() => {
  vi.clearAllMocks();
  (getKitOptions as any).mockResolvedValue([{ id: 'k1', name: 'FOH Rack' }, { id: 'k2', name: 'Stage Box' }]);
  (getKitAssetLines as any).mockResolvedValue([]);
  (loadMoveWarnings as any).mockResolvedValue([]);
  (addRecordsToKit as any).mockResolvedValue({ added: 2, merged: 0, skipped: 0 });
  (createKit as any).mockResolvedValue({ id: 'k9', name: 'New Rack' });
});

describe('AddToKitDialog (Equipment: add units and lots to a kit)', () => {
  it('lists the kits to add to, with a way to make a new one', async () => {
    setup();
    expect(await screen.findByRole('dialog', { name: 'Add to kit' })).toBeInTheDocument();
    expect(await screen.findByRole('option', { name: 'FOH Rack' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'New kit…' })).toBeInTheDocument();
  });

  it('a lot starts at the part not yet in a kit; a unit is one', async () => {
    setup();
    expect(await screen.findByLabelText('Quantity of XLR Cable, 25 ft (lot of 10)')).toHaveValue(6);
    expect(screen.queryByLabelText('Quantity of QSC K12.2 DSL-0101')).not.toBeInTheDocument();
  });

  it('a lot already wholly in kits starts at all of it', async () => {
    setup([{ ...lot, unplaced: 0 }]);
    expect(await screen.findByLabelText('Quantity of XLR Cable, 25 ft (lot of 10)')).toHaveValue(10);
  });

  it('Add stays off until a kit is chosen, then adds each line at its quantity', async () => {
    const { onAdded, onClose } = setup();
    const add = await screen.findByRole('button', { name: 'Add' });
    expect(add).toBeDisabled();
    fireEvent.change(await screen.findByLabelText('Quantity of XLR Cable, 25 ft (lot of 10)'), { target: { value: '4' } });
    await choose('FOH Rack');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(addRecordsToKit).toHaveBeenCalledWith('k1', [{ asset_id: 'a1', quantity: 1 }, { asset_id: 'a2', quantity: 4 }]));
    expect(toast.success).toHaveBeenCalledWith('Added to FOH Rack');
    expect(onAdded).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('keeps a lot’s quantity between 1 and the lot', async () => {
    setup([lot]);
    const q = await screen.findByLabelText('Quantity of XLR Cable, 25 ft (lot of 10)');
    fireEvent.change(q, { target: { value: '40' } });
    expect(q).toHaveValue(10);
    fireEvent.change(q, { target: { value: '0' } });
    expect(q).toHaveValue(1);
  });

  it('says what will merge with a line already on the kit', async () => {
    (getKitAssetLines as any).mockResolvedValue([{ id: 'c1', asset_id: 'a2', quantity: 5 }, { id: 'c2', asset_id: 'a1', quantity: 1 }]);
    setup();
    await choose('FOH Rack');
    expect(await screen.findByText('XLR Cable, 25 ft (lot of 10): FOH Rack will hold 10 (all this lot has)')).toBeInTheDocument();
    expect(screen.getByText('QSC K12.2 DSL-0101: already on FOH Rack, left as it is')).toBeInTheDocument();
    expect(getKitAssetLines).toHaveBeenCalledWith('k1', ['a1', 'a2']);
  });

  it('warns, without stopping, when the kit is on upcoming gigs', async () => {
    (loadMoveWarnings as any).mockResolvedValue(['FOH Rack is used on 2 upcoming gigs. Adding to it changes what they pack.']);
    setup();
    await choose('FOH Rack');
    expect(await screen.findByText('FOH Rack is used on 2 upcoming gigs. Adding to it changes what they pack.')).toBeInTheDocument();
    expect(loadMoveWarnings).toHaveBeenCalledWith('org-1', [{ id: 'k1', name: 'FOH Rack' }], 'add');
    expect(screen.getByRole('button', { name: 'Add' })).toBeEnabled();
  });

  it('makes a new kit with the name given, then adds to it', async () => {
    setup();
    await choose('New kit…');
    const add = screen.getByRole('button', { name: 'Add' });
    expect(add).toBeDisabled();
    fireEvent.change(screen.getByLabelText('New kit name'), { target: { value: 'New Rack' } });
    expect(add).toBeEnabled();
    fireEvent.click(add);
    await waitFor(() => expect(createKit).toHaveBeenCalledWith({ organization_id: 'org-1', name: 'New Rack', components: [] }));
    await waitFor(() => expect(addRecordsToKit).toHaveBeenCalledWith('k9', expect.any(Array)));
    expect(toast.success).toHaveBeenCalledWith('Added to New Rack');
  });

  it('shows a failure and stays open', async () => {
    (addRecordsToKit as any).mockRejectedValue(new Error('Boom'));
    const { onClose } = setup();
    await choose('FOH Rack');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Boom'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('says so when the kits can’t be loaded', async () => {
    (getKitOptions as any).mockRejectedValue(new Error('x'));
    setup();
    expect(await screen.findByText("Couldn't load kits. Try again.")).toBeInTheDocument();
  });
});
