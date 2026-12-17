import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import TrackAsEquipmentDialog from './TrackAsEquipmentDialog';

const items = [
  { id: 'i1', manufacturer_model: 'XLR cable 25 ft', category: 'Cables' },
  { id: 'i2', manufacturer_model: 'Wireless mic', category: 'Audio' },
];

function setup(over: Partial<React.ComponentProps<typeof TrackAsEquipmentDialog>> = {}) {
  const onConfirm = vi.fn();
  render(
    <TrackAsEquipmentDialog open onOpenChange={() => {}} lineName="Wireless handheld" lineCategory="Audio" taxLabel="Expense"
      items={items} busy={false} onConfirm={onConfirm} {...over} />,
  );
  return { onConfirm };
}

// #516: "Track as equipment" can put the lot under an item we already have.
describe('TrackAsEquipmentDialog', () => {
  it('starts on "A new item" and tracks it as a new item', () => {
    const { onConfirm } = setup({ lineName: 'Gaffer tape' });
    expect(screen.getByRole('radio', { name: /A new item/ })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Track it' }));
    expect(onConfirm).toHaveBeenCalledWith(null);
  });

  it('puts the lot under the chosen existing item', () => {
    const { onConfirm } = setup({ lineName: 'Gaffer tape' });
    fireEvent.click(screen.getByRole('radio', { name: /An item we already have/ }));
    expect(screen.getByRole('button', { name: 'Track it' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Item'), { target: { value: 'i1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Track it' }));
    expect(onConfirm).toHaveBeenCalledWith(items[0]);
  });

  it('never offers an item of a different kind', () => {
    setup({ lineName: 'DMX cable 25 ft', lineCategory: 'Cables' })
    expect(screen.queryByText(/Looks like an item you already have/)).not.toBeInTheDocument();
  });

  it('offers a close match but never picks it silently', () => {
    const { onConfirm } = setup({ lineName: 'Wireless mic handheld' });
    expect(screen.getByText(/Looks like an item you already have/)).toHaveTextContent('Wireless mic');
    fireEvent.click(screen.getByRole('button', { name: 'Track it' }));
    expect(onConfirm).toHaveBeenCalledWith(null);
  });

  it('"Use this item" switches to that item', () => {
    const { onConfirm } = setup({ lineName: 'Wireless mic handheld' });
    fireEvent.click(screen.getByRole('button', { name: /Use this item/ }));
    expect(screen.getByRole('radio', { name: /An item we already have/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByLabelText('Item')).toHaveValue('i2');
    fireEvent.click(screen.getByRole('button', { name: 'Track it' }));
    expect(onConfirm).toHaveBeenCalledWith(items[1]);
  });

  it('says the tax treatment stays', () => {
    setup({ taxLabel: 'Depreciate' });
    expect(screen.getByText(/Its tax treatment stays Depreciate/)).toBeInTheDocument();
  });

  it('offers no existing item when the organization has none', () => {
    setup({ items: [] });
    fireEvent.click(screen.getByRole('radio', { name: /An item we already have/ }));
    expect(screen.getByText(/no items yet/i)).toBeInTheDocument();
  });
});
