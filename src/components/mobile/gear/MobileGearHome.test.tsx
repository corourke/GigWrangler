import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import MobileGearHome from './MobileGearHome';
import { useKitListData } from '../../kit/useKitListData';
import { toast } from 'sonner';

vi.mock('../../kit/useKitListData', () => ({ useKitListData: vi.fn() }));
vi.mock('./QuickAddSheet', () => ({ default: ({ open, canAddCategory }: any) => (open ? <div>QuickAdd stub admin={String(canAddCategory)}</div> : null) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const kit = (id: string, name: string, extra: any = {}) => ({ id, name, category: 'Audio', is_container: false, kit_components: [], ...extra });
const data = (over: any = {}) => ({
  kits: [kit('k1', 'FOH Rack'), kit('k2', 'Monitor Case', { is_container: true, category: 'Stage' })],
  isLoading: false, error: null, reload: vi.fn(), duplicateKit: vi.fn(), ...over,
});
const setup = (over: any = {}, role: any = 'Admin') => {
  const d = data(over);
  (useKitListData as any).mockReturnValue(d);
  const onOpenKit = vi.fn(); const onNewKit = vi.fn();
  render(<MobileGearHome organization={{ id: 'org-1', name: 'Org' } as any} userRole={role} onOpenKit={onOpenKit} onNewKit={onNewKit} />);
  return { d, onOpenKit, onNewKit };
};

describe('MobileGearHome (the Gear tab)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('lists the organization\'s kits and opens one', () => {
    const { onOpenKit } = setup();
    expect(screen.getByText('FOH Rack')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open Monitor Case' }));
    expect(onOpenKit).toHaveBeenCalledWith('k2');
  });
  it('+ New Kit starts a kit', () => {
    const { onNewKit } = setup();
    fireEvent.click(screen.getByRole('button', { name: '+ New Kit' }));
    expect(onNewKit).toHaveBeenCalled();
  });
  it('+ Quick Add Item opens Quick Add; an Admin may add categories, a Manager may not', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: '+ Quick Add Item' }));
    expect(screen.getByText('QuickAdd stub admin=true')).toBeInTheDocument();
  });
  it('a Manager\'s Quick Add cannot add categories', () => {
    setup({}, 'Manager');
    fireEvent.click(screen.getByRole('button', { name: '+ Quick Add Item' }));
    expect(screen.getByText('QuickAdd stub admin=false')).toBeInTheDocument();
  });
  it('Duplicate copies the kit and opens the copy', async () => {
    const { d, onOpenKit } = setup();
    d.duplicateKit.mockResolvedValue({ id: 'copy-1', name: 'FOH Rack (Copy)' });
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate FOH Rack' }));
    await waitFor(() => expect(d.duplicateKit).toHaveBeenCalledWith('k1'));
    await waitFor(() => expect(onOpenKit).toHaveBeenCalledWith('copy-1'));
    expect(toast.success).toHaveBeenCalledWith('Kit duplicated');
  });
  it('shows an error if duplicating fails, and opens nothing', async () => {
    const { d, onOpenKit } = setup();
    d.duplicateKit.mockRejectedValue(new Error('no'));
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate FOH Rack' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('no'));
    expect(onOpenKit).not.toHaveBeenCalled();
  });
  it('searches by name or category as you type', () => {
    setup();
    fireEvent.change(screen.getByLabelText('Search kits'), { target: { value: 'stage' } });
    expect(screen.queryByText('FOH Rack')).not.toBeInTheDocument();
    expect(screen.getByText('Monitor Case')).toBeInTheDocument();
  });
  it('says what to do when there are no kits', () => {
    setup({ kits: [] });
    expect(screen.getByText('No kits yet. Create your first kit.')).toBeInTheDocument();
  });
  it('says so when the search matches nothing', () => {
    setup();
    fireEvent.change(screen.getByLabelText('Search kits'), { target: { value: 'zzz' } });
    expect(screen.getByText('No kits match “zzz”.')).toBeInTheDocument();
  });
  it('shows loading, then a Retry if the list could not load', () => {
    const { d } = setup({ kits: [], isLoading: true });
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    expect(d.reload).not.toHaveBeenCalled();
  });
  it('an error says so and Retry reloads', () => {
    const { d } = setup({ kits: [], error: 'Failed to load kits' });
    expect(screen.getByText("Couldn't load kits. Try again.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(d.reload).toHaveBeenCalled();
  });
});
