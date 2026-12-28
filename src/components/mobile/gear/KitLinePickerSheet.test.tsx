import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import KitLinePickerSheet from './KitLinePickerSheet';
import type { PickerCandidate } from '../../kit/kitTypes';

const item = (n: number, extra: Partial<any> = {}): PickerCandidate => ({
  type: 'item', id: `i${n}`, name: `Item ${String(n).padStart(3, '0')}`, subtitle: 'Audio', item: { id: `i${n}`, manufacturer_model: `Item ${n}`, category: 'Audio', records: [] },
  owned: 4, available: 3, excludedReason: null, ...extra,
} as PickerCandidate);
const many = (n: number) => Array.from({ length: n }, (_, i) => item(i + 1));

const setup = (candidates: PickerCandidate[], props: Partial<React.ComponentProps<typeof KitLinePickerSheet>> = {}) => {
  const onAdd = vi.fn(); const onClose = vi.fn(); const onSearchChange = vi.fn();
  render(<KitLinePickerSheet open candidates={candidates} search="" onSearchChange={onSearchChange} isLoading={false} onAdd={onAdd} onClose={onClose} {...props} />);
  return { onAdd, onClose, onSearchChange };
};

describe('KitLinePickerSheet (100+ items)', () => {
  it('shows 50 rows at a time, with "Show more" for the next 50', () => {
    setup(many(130));
    expect(screen.getAllByRole('option')).toHaveLength(50);
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(screen.getAllByRole('option')).toHaveLength(100);
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(screen.getAllByRole('option')).toHaveLength(130);
    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument();
  });
  it('has no Show more for a short list', () => {
    setup(many(10));
    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument();
  });
  it('reports what is typed in the labelled search box', () => {
    const { onSearchChange } = setup(many(3));
    fireEvent.change(screen.getByLabelText('Search equipment and kits'), { target: { value: 'xlr' } });
    expect(onSearchChange).toHaveBeenCalledWith('xlr');
  });
  it('selects several rows and adds them with "Add N"', () => {
    const { onAdd } = setup(many(5));
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
    fireEvent.click(screen.getByRole('option', { name: /Item 002/ }));
    fireEvent.click(screen.getByRole('option', { name: /Item 004/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add 2' }));
    expect(onAdd).toHaveBeenCalledWith([expect.objectContaining({ id: 'i2' }), expect.objectContaining({ id: 'i4' })]);
  });
  it('shows availability on an item row', () => {
    setup(many(1));
    expect(screen.getByText('3 available')).toBeInTheDocument();
  });
  it('a row that cannot be added is disabled and says why', () => {
    setup([item(1, { excludedReason: 'Already in this kit' })]);
    expect(screen.getByRole('option', { name: /Item 001/ })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Already in this kit')).toBeInTheDocument();
  });
  it('a kit that would loop is disabled with the same reason the desktop gives', () => {
    setup([{ type: 'kit', id: 'k1', name: 'Rack', subtitle: '', componentCount: 2, wouldCycle: true, excludedReason: null }]);
    expect(screen.getByRole('option', { name: /Rack/ })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Would create a circular reference — this kit is already nested inside Rack')).toBeInTheDocument();
  });
  it('with modes, shows them as a choice and reports a change', () => {
    const onModeChange = vi.fn();
    render(<KitLinePickerSheet open candidates={many(2)} search="" onSearchChange={vi.fn()} isLoading={false} onAdd={vi.fn()} onClose={vi.fn()}
      modes={[{ value: 'units', label: 'Units and lots' }, { value: 'any', label: 'Any of an item' }]} mode="units" onModeChange={onModeChange} />);
    expect(screen.getByRole('radio', { name: 'Units and lots' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Any of an item' }));
    expect(onModeChange).toHaveBeenCalledWith('any');
  });
  it('shows an extra action under the list when given one, and runs it', () => {
    const onClick = vi.fn();
    render(<KitLinePickerSheet open candidates={many(1)} search="" onSearchChange={vi.fn()} isLoading={false} onAdd={vi.fn()} onClose={vi.fn()}
      footerAction={{ label: "Can't find it? Quick Add", onClick }} />);
    fireEvent.click(screen.getByRole('button', { name: "Can't find it? Quick Add" }));
    expect(onClick).toHaveBeenCalled();
  });
  it('has no extra action unless given one', () => {
    setup(many(1));
    expect(screen.queryByRole('button', { name: /Quick Add/ })).not.toBeInTheDocument();
  });
  it('without modes there is no choice shown', () => {
    setup(many(1));
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });
  it('says so when nothing matches, and while loading', () => {
    const { rerender } = render(<KitLinePickerSheet open candidates={[]} search="zzz" onSearchChange={vi.fn()} isLoading={false} onAdd={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText('Nothing matches “zzz”.')).toBeInTheDocument();
    rerender(<KitLinePickerSheet open candidates={[]} search="" onSearchChange={vi.fn()} isLoading onAdd={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText('Loading…')).toBeInTheDocument();
  });
});
