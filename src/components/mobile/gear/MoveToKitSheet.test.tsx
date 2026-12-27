import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import MoveToKitSheet from './MoveToKitSheet';
import { previewMoveKitComponent, moveKitComponent } from '../../../services/kitMove.service';
import { toast } from 'sonner';

vi.mock('../../../services/kitMove.service', () => ({ previewMoveKitComponent: vi.fn(), moveKitComponent: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const kits = [{ id: 'k2', name: 'Monitors' }, { id: 'k3', name: 'Cables' }];
const setup = () => {
  const onMoved = vi.fn(); const onClose = vi.fn();
  render(<MoveToKitSheet open lineId="line-1" lineLabel="2 × XLR Cable" sourceKitId="k1" kits={[{ id: 'k1', name: 'FOH' }, ...kits]} onMoved={onMoved} onClose={onClose} />);
  return { onMoved, onClose };
};

describe('MoveToKitSheet', () => {
  beforeEach(() => vi.clearAllMocks());

  it('lists the other kits (not the one it is in), and previews a plain move', async () => {
    (previewMoveKitComponent as any).mockResolvedValue({ action: 'move' });
    setup();
    expect(screen.queryByRole('option', { name: 'FOH' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'Monitors' }));
    expect(await screen.findByText('Moves 2 × XLR Cable to Monitors')).toBeInTheDocument();
    expect(previewMoveKitComponent).toHaveBeenCalledWith('line-1', 'k2');
  });
  it('previews a merge with the line already there', async () => {
    (previewMoveKitComponent as any).mockResolvedValue({ action: 'merge', existingQuantity: 4, movedQuantity: 2, mergedQuantity: 6, capped: false });
    setup();
    fireEvent.click(screen.getByRole('option', { name: 'Cables' }));
    expect(await screen.findByText('Merges with the line already there: Cables will hold 6')).toBeInTheDocument();
  });
  it('says when a merge is capped at the lot size', async () => {
    (previewMoveKitComponent as any).mockResolvedValue({ action: 'merge', existingQuantity: 9, movedQuantity: 4, mergedQuantity: 10, capped: true });
    setup();
    fireEvent.click(screen.getByRole('option', { name: 'Cables' }));
    expect(await screen.findByText('Merges with the line already there: Cables will hold 10 (all this lot has)')).toBeInTheDocument();
  });
  it('a blocked move says why and cannot be confirmed', async () => {
    (previewMoveKitComponent as any).mockResolvedValue({ action: 'blocked', reason: 'That unit is already in Cables' });
    setup();
    fireEvent.click(screen.getByRole('option', { name: 'Cables' }));
    expect(await screen.findByText("Can't move: That unit is already in Cables")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move' })).toBeDisabled();
  });
  it('confirming moves the line, tells the caller and closes', async () => {
    (previewMoveKitComponent as any).mockResolvedValue({ action: 'move' });
    (moveKitComponent as any).mockResolvedValue({ action: 'move' });
    const { onMoved, onClose } = setup();
    fireEvent.click(screen.getByRole('option', { name: 'Monitors' }));
    await screen.findByText('Moves 2 × XLR Cable to Monitors');
    fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(moveKitComponent).toHaveBeenCalledWith('line-1', 'k2'));
    await waitFor(() => expect(onMoved).toHaveBeenCalledWith('move', 'k2'));
    expect(toast.success).toHaveBeenCalledWith('Moved to Monitors');
    expect(onClose).toHaveBeenCalled();
  });
  it('shows an error and stays open if the move fails', async () => {
    (previewMoveKitComponent as any).mockResolvedValue({ action: 'move' });
    (moveKitComponent as any).mockRejectedValue(new Error('boom'));
    const { onClose } = setup();
    fireEvent.click(screen.getByRole('option', { name: 'Monitors' }));
    await screen.findByText('Moves 2 × XLR Cable to Monitors');
    fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('boom'));
    expect(onClose).not.toHaveBeenCalled();
  });
  it('Move is off until a kit is chosen', () => {
    setup();
    expect(screen.getByRole('button', { name: 'Move' })).toBeDisabled();
  });
});
