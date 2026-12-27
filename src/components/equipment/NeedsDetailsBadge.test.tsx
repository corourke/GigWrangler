import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import NeedsDetailsBadge from './NeedsDetailsBadge';
import { hasQuickAdded } from '../../utils/quickAdded';
import ItemsTable from './ItemsTable';

vi.mock('../inventory/TrackingStatusBadge', () => ({ TrackingStatusBadge: () => null }));

describe('hasQuickAdded', () => {
  it('is true when any record was added from the phone and not yet costed', () => {
    expect(hasQuickAdded([{ quick_added: false }, { quick_added: true }])).toBe(true);
    expect(hasQuickAdded([{ quick_added: false }, {}])).toBe(false);
    expect(hasQuickAdded([])).toBe(false);
    expect(hasQuickAdded(undefined)).toBe(false);
  });
});

describe('NeedsDetailsBadge', () => {
  it('says "Needs details", with what to do as its tooltip', () => {
    render(<NeedsDetailsBadge />);
    expect(screen.getByText('Needs details')).toHaveAttribute('title', 'Added from the phone. Enter its cost to clear this.');
  });
});

const record = (id: string, extra: any = {}) => ({ id, quantity: 3, status: 'Active', tag_number: null, serial_number: null, replacement_value: null, ...extra });
const item = (id: string, name: string, records: any[]) => ({ id, manufacturer_model: name, category: 'Staging', type: null, records }) as any;
const noPieces = { all: new Map(), active: new Map() };

describe('the Equipment items table flags quick-added equipment', () => {
  const renderTable = (items: any[]) => render(
    <ItemsTable items={items} containerPieces={noPieces} tracking={new Map()} onViewItem={vi.fn()} onViewAsset={vi.fn()} />,
  );
  it('marks an item that has a quick-added lot, and only that item', () => {
    renderTable([item('i1', 'Gaffer tape', [record('a1', { quick_added: true })]), item('i2', 'XLR Cable', [record('a2', { quick_added: false })])]);
    expect(screen.getAllByText('Needs details')).toHaveLength(1);
  });
  it('marks the quick-added lot itself when the item is opened', () => {
    renderTable([item('i1', 'Gaffer tape', [record('a1', { quick_added: true }), record('a3', { quick_added: false })])]);
    fireEvent.click(screen.getByRole('button', { name: 'Show units and lots of Gaffer tape' }));
    expect(screen.getAllByText('Needs details')).toHaveLength(2);
  });
});
