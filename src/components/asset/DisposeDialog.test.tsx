import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithQuery as render } from '../../test/renderWithQuery';
import { format, subYears } from 'date-fns';
import DisposeDialog from './DisposeDialog';
import { disposePieces, writeOffPieces, previewDisposeKitChanges } from '../../services/writeOff.service';
import { toast } from 'sonner';

vi.mock('../../services/writeOff.service', () => ({
  disposePieces: vi.fn().mockResolvedValue('piece-1'),
  writeOffPieces: vi.fn().mockResolvedValue('piece-2'),
  previewDisposeKitChanges: vi.fn().mockResolvedValue([]),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const today = format(new Date(), 'yyyy-MM-dd');
const lot = { id: 'lot-1', manufacturer_model: 'XLR Cable, 25 ft', quantity: 10 };
const open = (over: Partial<React.ComponentProps<typeof DisposeDialog>> = {}) => {
  const onDone = vi.fn();
  render(<DisposeDialog open onOpenChange={vi.fn()} asset={lot} onDone={onDone} {...over} />);
  return onDone;
};

describe('DisposeDialog (dispose of pieces from a lot)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(previewDisposeKitChanges).mockResolvedValue([]);
  });

  it('starts on Disposed with 1 piece, today, and no amount', async () => {
    open();
    expect(await screen.findByRole('radio', { name: 'Disposed' })).toBeChecked();
    expect(screen.getByLabelText('How many')).toHaveValue(1);
    expect(screen.getByLabelText('Date')).toHaveValue(today);
    expect(screen.getByLabelText(/Amount received/)).toHaveValue(null);
  });

  it('keeps the quantity between 1 and what the lot holds', async () => {
    open();
    const qty = await screen.findByLabelText('How many');
    expect(qty).toHaveAttribute('min', '1');
    expect(qty).toHaveAttribute('max', '10');
    fireEvent.change(qty, { target: { value: '11' } });
    expect(screen.getByRole('button', { name: 'Dispose' })).toBeDisabled();
    fireEvent.change(qty, { target: { value: '0' } });
    expect(screen.getByRole('button', { name: 'Dispose' })).toBeDisabled();
  });

  it('limits the date to Jan 1 of last year through today', async () => {
    open();
    const date = await screen.findByLabelText('Date');
    expect(date).toHaveAttribute('max', today);
    expect(date).toHaveAttribute('min', `${subYears(new Date(), 1).getFullYear()}-01-01`);
  });

  it('disposes of the pieces with the date, the one amount and the note', async () => {
    const onDone = open();
    fireEvent.change(await screen.findByLabelText('How many'), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText(/Amount received/), { target: { value: '120.50' } });
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'sold at a swap meet' } });
    fireEvent.click(screen.getByRole('button', { name: 'Dispose' }));
    await waitFor(() => expect(disposePieces).toHaveBeenCalledWith({
      assetId: 'lot-1', quantity: 4, on: today, amount: 120.5, note: 'sold at a swap meet',
    }));
    expect(writeOffPieces).not.toHaveBeenCalled();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Disposed of 4 pieces'));
    expect(onDone).toHaveBeenCalledWith('piece-1');
  });

  it('says which kits will change before the person confirms, and asks again as the number changes', async () => {
    vi.mocked(previewDisposeKitChanges).mockImplementation(async (_id, q) => q >= 10
      ? [{ kitId: 'k1', kitName: 'FOH', oldQuantity: 8, newQuantity: null }]
      : [{ kitId: 'k1', kitName: 'FOH', oldQuantity: 8, newQuantity: 6 }]);
    open();
    fireEvent.change(await screen.findByLabelText('How many'), { target: { value: '4' } });
    expect(await screen.findByText('FOH: 8 to 6')).toBeInTheDocument();
    expect(screen.getByText(/These kits will change/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('How many'), { target: { value: '10' } });
    expect(await screen.findByText('FOH: removed')).toBeInTheDocument();
    expect(previewDisposeKitChanges).toHaveBeenLastCalledWith('lot-1', 10);
  });

  it('shows no kit list when no kit changes', async () => {
    open();
    await screen.findByLabelText('How many');
    await waitFor(() => expect(previewDisposeKitChanges).toHaveBeenCalled());
    expect(screen.queryByText(/These kits will change/)).not.toBeInTheDocument();
  });

  it('Missing works as a write-off: no date, amount or kit list, no kit change asked for', async () => {
    vi.mocked(previewDisposeKitChanges).mockResolvedValue([{ kitId: 'k1', kitName: 'FOH', oldQuantity: 8, newQuantity: 6 }]);
    const onDone = open();
    fireEvent.click(await screen.findByRole('radio', { name: 'Missing' }));
    expect(screen.queryByLabelText('Date')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Amount received/)).not.toBeInTheDocument();
    expect(screen.queryByText(/These kits will change/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('How many'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'lost' } });
    fireEvent.click(screen.getByRole('button', { name: 'Write off' }));
    await waitFor(() => expect(writeOffPieces).toHaveBeenCalledWith({
      assetId: 'lot-1', quantity: 2, gigId: null, kitId: null, note: 'lost',
    }));
    expect(disposePieces).not.toHaveBeenCalled();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Written off 2 pieces as missing'));
    expect(onDone).toHaveBeenCalledWith('piece-2');
  });

  it('shows the database\'s reason when it refuses, and stays open', async () => {
    vi.mocked(disposePieces).mockRejectedValueOnce(new Error('The 2025 tax year is locked (filed), so equipment can\'t be disposed of in it.'));
    const onDone = open();
    fireEvent.click(await screen.findByRole('button', { name: 'Dispose' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('locked')));
    expect(onDone).not.toHaveBeenCalled();
  });

  it('a single unit has nothing to count: the number is fixed at 1', async () => {
    open({ asset: { id: 'u', manufacturer_model: 'DI Box', quantity: 1 } });
    expect(await screen.findByLabelText('How many')).toBeDisabled();
  });
});
