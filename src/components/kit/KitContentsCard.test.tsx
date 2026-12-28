import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { KitContentsCard } from './KitContentsCard';
import type { KitComponentRow } from './kitTypes';

const lookups: any = { items: new Map(), containerPieces: { all: new Map(), active: new Map() }, childKitSummaries: new Map() };
const saved: KitComponentRow = { clientKey: 'c1', id: 'c1', equipment_item_id: 'i1', quantity: 2, item: { id: 'i1', manufacturer_model: 'XLR Cable' } };
const added: KitComponentRow = { clientKey: 'new-1', asset_id: 'a1', quantity: 1, asset: { id: 'a1', manufacturer_model: 'DI Box', quantity: 1 } as any };

const setup = (rows: KitComponentRow[] = [saved, added], props: Partial<React.ComponentProps<typeof KitContentsCard>> = {}) => {
  const onRemove = vi.fn(); const onMove = vi.fn();
  render(<KitContentsCard kitComponents={rows} lookups={lookups} onAddComponents={vi.fn()} onUpdateQuantity={vi.fn()} onRemove={onRemove} onMove={onMove} canMove {...props} />);
  return { onRemove, onMove };
};
const openMenu = async (name: string) => {
  const ue = userEvent.setup();
  await ue.click(screen.getByRole('button', { name: `Actions for ${name}` }));
  return ue;
};

describe('KitContentsCard: the Actions column is a "…" menu per line', () => {
  it('keeps the column header and has one menu button per line (no bare remove X)', () => {
    setup();
    expect(screen.getByRole('columnheader', { name: 'Actions' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Actions for XLR Cable' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Actions for DI Box' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Remove .* from kit$/ })).not.toBeInTheDocument();
  });

  it('the menu has "Move to another kit…" and "Remove from kit"', async () => {
    setup();
    await openMenu('XLR Cable');
    expect(await screen.findByRole('menuitem', { name: 'Move to another kit…' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Remove from kit' })).toBeInTheDocument();
  });

  it('Remove from kit takes that line out of the draft (as the old X did)', async () => {
    const { onRemove } = setup();
    const ue = await openMenu('DI Box');
    await ue.click(await screen.findByRole('menuitem', { name: 'Remove from kit' }));
    expect(onRemove).toHaveBeenCalledWith('new-1');
  });

  it('Move to another kit… asks the screen to move that saved line', async () => {
    const { onMove } = setup();
    const ue = await openMenu('XLR Cable');
    await ue.click(await screen.findByRole('menuitem', { name: 'Move to another kit…' }));
    expect(onMove).toHaveBeenCalledWith(expect.objectContaining({ id: 'c1' }));
  });

  it('a line just added to the draft has no Move (it is not in the kit yet)', async () => {
    setup();
    await openMenu('DI Box');
    expect(await screen.findByRole('menuitem', { name: 'Remove from kit' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Move to another kit…' })).not.toBeInTheDocument();
  });

  it('a new kit has no Move at all', async () => {
    setup([saved], { canMove: false });
    await openMenu('XLR Cable');
    await screen.findByRole('menuitem', { name: 'Remove from kit' });
    expect(screen.queryByRole('menuitem', { name: 'Move to another kit…' })).not.toBeInTheDocument();
  });

  it('with unsaved changes Move is off and says why; Remove still works', async () => {
    const { onMove, onRemove } = setup([saved], { moveBlockedReason: 'Save your changes first' });
    const ue = await openMenu('XLR Cable');
    const move = await screen.findByRole('menuitem', { name: /Move to another kit…/ });
    expect(move).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Save your changes first')).toBeInTheDocument();
    await ue.click(move);
    expect(onMove).not.toHaveBeenCalled();
    await ue.click(screen.getByRole('menuitem', { name: 'Remove from kit' }));
    expect(onRemove).toHaveBeenCalledWith('c1');
  });

  it('works from the keyboard: Enter opens the menu, arrows move, Enter chooses', async () => {
    const { onRemove } = setup([added]);
    const ue = userEvent.setup();
    screen.getByRole('button', { name: 'Actions for DI Box' }).focus();
    await ue.keyboard('{Enter}');
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: 'Remove from kit' })).toBeInTheDocument();
    await ue.keyboard('{ArrowDown}');
    await ue.keyboard('{Enter}');
    expect(onRemove).toHaveBeenCalledWith('new-1');
  });
});
