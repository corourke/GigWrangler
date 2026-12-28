import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithQuery as render } from '../../test/renderWithQuery';
import MoveLineDialog from './MoveLineDialog';
import { getKitOptions } from '../../services/kit.service';
import { previewMoveKitComponent, moveKitComponent } from '../../services/kitMove.service';
import { loadMoveWarnings } from '../../services/moveWarnings.service';
import { toast } from 'sonner';

vi.mock('../../services/kit.service', () => ({ getKitOptions: vi.fn() }));
vi.mock('../../services/kitMove.service', () => ({ previewMoveKitComponent: vi.fn(), moveKitComponent: vi.fn() }));
vi.mock('../../services/moveWarnings.service', () => ({ loadMoveWarnings: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const setup = () => {
  const onMoved = vi.fn(); const onClose = vi.fn();
  render(<MoveLineDialog open lineId="line-1" lineLabel="2 × XLR Cable" organizationId="org-1" sourceKitId="k1" sourceKitName="FOH" onMoved={onMoved} onClose={onClose} />);
  return { onMoved, onClose };
};
const choose = async (name: string) => fireEvent.click(await screen.findByRole('option', { name }));

beforeEach(() => {
  vi.clearAllMocks();
  (getKitOptions as any).mockResolvedValue([{ id: 'k1', name: 'FOH' }, { id: 'k2', name: 'Monitors' }, { id: 'k3', name: 'Cables' }]);
  (loadMoveWarnings as any).mockResolvedValue([]);
  (previewMoveKitComponent as any).mockResolvedValue({ action: 'move' });
});

describe('MoveLineDialog (desktop kit editor: Move to another kit)', () => {
  it('is a dialog that lists the other kits, not the one the line is in', async () => {
    setup();
    expect(await screen.findByRole('dialog', { name: 'Move to kit' })).toBeInTheDocument();
    expect(await screen.findByRole('option', { name: 'Monitors' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'FOH' })).not.toBeInTheDocument();
  });
  it('searches the kits as you type', async () => {
    setup();
    await screen.findByRole('option', { name: 'Monitors' });
    fireEvent.change(screen.getByLabelText('Search kits'), { target: { value: 'cab' } });
    expect(screen.queryByRole('option', { name: 'Monitors' })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Cables' })).toBeInTheDocument();
  });
  it('previews a plain move', async () => {
    setup();
    await choose('Monitors');
    expect(await screen.findByText('Moves 2 × XLR Cable to Monitors')).toBeInTheDocument();
    expect(previewMoveKitComponent).toHaveBeenCalledWith('line-1', 'k2');
  });
  it('previews a merge, and says when it is capped at the lot', async () => {
    (previewMoveKitComponent as any).mockResolvedValue({ action: 'merge', existingQuantity: 9, movedQuantity: 4, mergedQuantity: 10, capped: true });
    setup();
    await choose('Cables');
    expect(await screen.findByText('Merges with the line already there: Cables will hold 10 (all this lot has)')).toBeInTheDocument();
  });
  it('a blocked move says why and cannot be confirmed', async () => {
    (previewMoveKitComponent as any).mockResolvedValue({ action: 'blocked', reason: 'That unit is already in Cables' });
    setup();
    await choose('Cables');
    expect(await screen.findByText("Can't move: That unit is already in Cables")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move' })).toBeDisabled();
  });
  it('shows the live-kit heads-up for the kit it leaves and the kit it goes to, and never blocks', async () => {
    (loadMoveWarnings as any).mockResolvedValue(['FOH is used on 2 upcoming gigs. Moving this changes what they pack.', 'Gig 2 already has packing progress for FOH.']);
    setup();
    await choose('Monitors');
    expect(await screen.findByText('FOH is used on 2 upcoming gigs. Moving this changes what they pack.')).toBeInTheDocument();
    expect(screen.getByText('Gig 2 already has packing progress for FOH.')).toBeInTheDocument();
    expect(loadMoveWarnings).toHaveBeenCalledWith('org-1', [{ id: 'k1', name: 'FOH' }, { id: 'k2', name: 'Monitors' }]);
    await screen.findByText('Moves 2 × XLR Cable to Monitors');
    expect(screen.getByRole('button', { name: 'Move' })).toBeEnabled();
  });
  it('Move is off until a kit is chosen', async () => {
    setup();
    await screen.findByRole('option', { name: 'Monitors' });
    expect(screen.getByRole('button', { name: 'Move' })).toBeDisabled();
  });
  it('confirming moves the line, says so, tells the screen and closes', async () => {
    (moveKitComponent as any).mockResolvedValue({ action: 'move' });
    const { onMoved, onClose } = setup();
    await choose('Monitors');
    await screen.findByText('Moves 2 × XLR Cable to Monitors');
    fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(moveKitComponent).toHaveBeenCalledWith('line-1', 'k2'));
    await waitFor(() => expect(onMoved).toHaveBeenCalledWith('move', 'k2'));
    expect(toast.success).toHaveBeenCalledWith('Moved to Monitors');
    expect(onClose).toHaveBeenCalled();
  });
  it('shows the reason and stays if the move fails', async () => {
    (moveKitComponent as any).mockRejectedValue(new Error('boom'));
    const { onClose } = setup();
    await choose('Monitors');
    await screen.findByText('Moves 2 × XLR Cable to Monitors');
    fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('boom'));
    expect(onClose).not.toHaveBeenCalled();
  });
  it('says so if the kits could not load', async () => {
    (getKitOptions as any).mockRejectedValue(new Error('down'));
    setup();
    expect(await screen.findByText("Couldn't load kits. Try again.")).toBeInTheDocument();
  });
});
