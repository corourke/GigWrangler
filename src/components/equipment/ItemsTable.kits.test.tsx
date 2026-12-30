import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import ItemsTable from './ItemsTable';
import { buildKitCoverage } from '../../utils/kitCoverage';

const rec = (id: string, over: Record<string, unknown> = {}) => ({
  id, organization_id: 'org-1', equipment_item_id: 'item-k12', manufacturer_model: 'QSC K12.2', category: 'Audio',
  quantity: 1, serial_number: `S-${id}`, tag_number: `T-${id}`, status: 'Active', replacement_value: 999, ...over,
});
const items = [
  { id: 'item-k12', organization_id: 'org-1', manufacturer_model: 'QSC K12.2', category: 'Audio', type: 'Speaker', records: [rec('u1'), rec('u2')] },
  { id: 'item-xlr', organization_id: 'org-1', manufacturer_model: 'XLR Cable', category: 'Audio', type: 'Cable', records: [rec('lot1', { equipment_item_id: 'item-xlr', quantity: 10, tag_number: null, serial_number: null })] },
] as any;
const pieces = { all: new Map(), active: new Map() };
const coverage = buildKitCoverage([
  { asset_id: 'u1', quantity: 1, kit: { id: 'k1', name: 'FOH Rack' } },
  { asset_id: 'lot1', quantity: 4, kit: { id: 'k1', name: 'FOH Rack' } },
]);

const base = { containerPieces: pieces, tracking: new Map(), onViewItem: vi.fn(), onViewAsset: vi.fn() };

describe('ItemsTable: kit coverage and selection (E1)', () => {
  it('has no Kits column and no checkboxes unless asked', () => {
    render(<ItemsTable {...base} items={items} />);
    expect(screen.queryByRole('columnheader', { name: 'Kits' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('shows where each unit and lot is, and how much of a lot, in a Kits column', () => {
    render(<ItemsTable {...base} items={items} coverage={coverage} />);
    expect(screen.getByRole('columnheader', { name: 'Kits' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show units and lots of QSC K12.2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show units and lots of XLR Cable' }));
    const rows = screen.getAllByRole('row');
    const row = (text: string) => rows.find((r) => within(r).queryByText(text))!;
    expect(within(row('T-u1')).getByText('FOH Rack')).toBeInTheDocument();
    expect(within(row('T-u2')).getByText('Not in a kit')).toBeInTheDocument();
    expect(within(rows.find((r) => within(r).queryByText('Lot of 10'))!).getByText('4 of 10 in kits')).toBeInTheDocument();
  });

  it('with a filter on, opens every item and shows only the records it names', () => {
    render(<ItemsTable {...base} items={items} coverage={coverage} shownRecordIds={new Set(['u2', 'lot1'])} />);
    expect(screen.getByText('T-u2')).toBeInTheDocument();
    expect(screen.queryByText('T-u1')).not.toBeInTheDocument();
    expect(screen.getByText('Lot of 10')).toBeInTheDocument();
  });

  it('selects a record, or all of an item’s shown records at once', () => {
    const onToggle = vi.fn();
    render(<ItemsTable {...base} items={items} coverage={coverage} shownRecordIds={new Set(['u1', 'u2', 'lot1'])} selected={new Set(['u1'])} onToggleRecords={onToggle} />);
    expect(screen.getByRole('checkbox', { name: 'Select T-u1' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Select T-u2' })).not.toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select T-u2' }));
    expect(onToggle).toHaveBeenCalledWith(['u2'], true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all of QSC K12.2' }));
    expect(onToggle).toHaveBeenCalledWith(['u1', 'u2'], true);
  });

  it('the item checkbox clears its records when all of them are already selected', () => {
    const onToggle = vi.fn();
    render(<ItemsTable {...base} items={items} coverage={coverage} shownRecordIds={new Set(['u1', 'u2'])} selected={new Set(['u1', 'u2'])} onToggleRecords={onToggle} />);
    const box = screen.getByRole('checkbox', { name: 'Select all of QSC K12.2' });
    expect(box).toBeChecked();
    fireEvent.click(box);
    expect(onToggle).toHaveBeenCalledWith(['u1', 'u2'], false);
  });
});
