import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import QuickAddSheet from './QuickAddSheet';
import { quickAddEquipmentItem } from '../../../services/gigLooseKit.service';
import { getEquipmentCategories, addCategory } from '../../../services/purchaseCategory.service';
import { toast } from 'sonner';

vi.mock('../../../services/gigLooseKit.service', () => ({ quickAddEquipmentItem: vi.fn() }));
vi.mock('../../../services/purchaseCategory.service', () => ({ getEquipmentCategories: vi.fn(), addCategory: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
let offline = false;
vi.mock('../useIsOffline', () => ({ useIsOffline: () => offline }));

const setup = (props: Partial<React.ComponentProps<typeof QuickAddSheet>> = {}) => {
  const onClose = vi.fn();
  const onAdded = vi.fn();
  render(<QuickAddSheet open organizationId="org-1" canAddCategory onClose={onClose} onAdded={onAdded} {...props} />);
  return { onClose, onAdded };
};
const fill = async (name: string, category: string, qty?: string) => {
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: name } });
  fireEvent.click(await screen.findByRole('option', { name: category }));
  if (qty) fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: qty } });
};

describe('QuickAddSheet', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    offline = false;
    (getEquipmentCategories as any).mockResolvedValue(['Audio', 'Lighting', 'Staging']);
  });

  it('has three fields: Name, Category (from the organization\'s categories, none chosen) and Quantity, which starts at 1', async () => {
    setup();
    expect(screen.getByLabelText('Name')).toHaveValue('');
    expect(screen.getByLabelText('Quantity')).toHaveValue(1);
    expect(await screen.findByRole('option', { name: 'Audio' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
  });

  it('has no subtitle under its title', async () => {
    setup();
    await screen.findByRole('option', { name: 'Audio' });
    expect(screen.getByText('Quick Add')).toBeInTheDocument();
    expect(screen.queryByText(/cost on a computer/i)).not.toBeInTheDocument();
  });

  it('adds the item and says so, then closes', async () => {
    (quickAddEquipmentItem as any).mockResolvedValue({ itemId: 'i', assetId: 'a', reusedItem: false });
    const { onClose, onAdded } = setup();
    await fill('Gaffer tape', 'Staging', '3');
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(quickAddEquipmentItem).toHaveBeenCalledWith({ organizationId: 'org-1', name: 'Gaffer tape', category: 'Staging', quantity: 3 }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Added to your equipment'));
    expect(onAdded).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('says "Added to your existing item" when the name and category matched one', async () => {
    (quickAddEquipmentItem as any).mockResolvedValue({ itemId: 'i', assetId: 'a', reusedItem: true });
    setup();
    await fill('Gaffer tape', 'Staging');
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Added to your existing item'));
  });

  it('shows the database\'s refusal and stays open', async () => {
    (quickAddEquipmentItem as any).mockRejectedValue(new Error('Permission denied'));
    const { onClose } = setup();
    await fill('Gaffer tape', 'Staging');
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Permission denied'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('needs a whole quantity of at least 1', async () => {
    setup();
    await fill('Gaffer tape', 'Staging', '0');
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
  });

  it('offline: Add is disabled with the reason', async () => {
    offline = true;
    setup();
    await fill('Gaffer tape', 'Staging');
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
    expect(screen.getByText('Quick Add needs a connection.')).toBeInTheDocument();
  });

  it('"Add new category…" makes the category and chooses it, for an Admin', async () => {
    (addCategory as any).mockResolvedValue({ id: 'c', name: 'Cases' });
    setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Add new category…' }));
    fireEvent.change(screen.getByLabelText('New category'), { target: { value: ' Cases ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save category' }));
    await waitFor(() => expect(addCategory).toHaveBeenCalledWith('equipment', 'org-1', { name: 'Cases', sort_order: 3 }));
    expect(await screen.findByRole('option', { name: 'Cases' })).toHaveAttribute('aria-selected', 'true');
  });

  it('hides "Add new category…" from a Manager, who cannot write categories', async () => {
    setup({ canAddCategory: false });
    await screen.findByRole('option', { name: 'Audio' });
    expect(screen.queryByRole('button', { name: 'Add new category…' })).not.toBeInTheDocument();
  });

  it('filters the categories as you type in the search box', async () => {
    setup();
    await screen.findByRole('option', { name: 'Audio' });
    fireEvent.change(screen.getByLabelText('Search categories'), { target: { value: 'light' } });
    expect(screen.queryByRole('option', { name: 'Audio' })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Lighting' })).toBeInTheDocument();
  });
});
