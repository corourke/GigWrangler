import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithQuery as render } from '../../test/renderWithQuery';
import SetLocationDialog from './SetLocationDialog';
import { setEquipmentLines, type EquipmentLine } from '../../services/inventoryManagement.service';
import { toast } from 'sonner';

vi.mock('../../services/inventoryManagement.service', () => ({ setEquipmentLines: vi.fn() }));
vi.mock('./LocationCombobox', () => ({
  LocationCombobox: ({ value, onChange }: any) => <input aria-label="Location" value={value} onChange={(e) => onChange(e.target.value)} />,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const line = (over: Partial<EquipmentLine> = {}): EquipmentLine => ({
  gig_id: 'g1', gig_title: 'Spring Gala', kit_id: 'k1', kit_name: 'FOH Rack', is_container: false, asset_id: 'a1', name: 'Amp', tag_number: 'A-1',
  quantity: 1, lot_of: null, status: 'Checked Out', location: 'Dock', ...over,
});
const lines = [line(), line({ asset_id: 'lot', name: 'XLR Cable', tag_number: null, quantity: 4, lot_of: 10, status: null, location: null })];

const setup = (props: Partial<React.ComponentProps<typeof SetLocationDialog>> = {}) => {
  const onClose = vi.fn(); const onDone = vi.fn();
  render(<SetLocationDialog open title="Set location: FOH Rack" organizationId="org-1" userId="user-1" lines={lines} onClose={onClose} onDone={onDone} {...props} />);
  return { onClose, onDone };
};

beforeEach(() => {
  vi.clearAllMocks();
  (setEquipmentLines as any).mockResolvedValue(5);
});

describe('SetLocationDialog (E2: set where equipment is)', () => {
  it('says what it is for and how many lines and pieces it will change', () => {
    setup();
    expect(screen.getByRole('dialog', { name: 'Set location: FOH Rack' })).toBeInTheDocument();
    expect(screen.getByText('2 lines · 5 pieces')).toBeInTheDocument();
    expect(screen.getByText(/Only the pieces listed change/)).toBeInTheDocument();
  });

  it('lists each line with its pieces (a lot as "4 of 10") and where it is now', () => {
    setup();
    const list = screen.getByRole('list', { name: 'What will change' });
    expect(list).toHaveTextContent('Amp (#A-1) · FOH Rack: Checked Out @ Dock');
    expect(list).toHaveTextContent('4 of 10 XLR Cable · FOH Rack: Not scanned');
  });

  it('shows what each line becomes once a status and location are chosen, using the real status names', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'In Warehouse' }));
    fireEvent.change(screen.getByLabelText('Location'), { target: { value: 'Garage' } });
    const list = screen.getByRole('list', { name: 'What will change' });
    expect(list).toHaveTextContent('Checked Out @ Dock → In Warehouse @ Garage');
    expect(list).toHaveTextContent('Not scanned → In Warehouse @ Garage');
    expect(screen.queryByRole('button', { name: 'Returned' })).not.toBeInTheDocument();
  });

  it('offers all four statuses', () => {
    setup();
    for (const name of ['Checked Out', 'In Transit', 'On Site', 'In Warehouse']) {
      expect(screen.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'false');
    }
  });

  it('needs a status before it will set anything', () => {
    setup();
    expect(screen.getByRole('button', { name: 'Set location' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'On Site' }));
    expect(screen.getByRole('button', { name: 'Set location' })).toBeEnabled();
  });

  it('writes the lines it lists, nothing else, then says so and closes', async () => {
    const { onClose, onDone } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'On Site' }));
    fireEvent.change(screen.getByLabelText('Location'), { target: { value: 'Stage' } });
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'Moved by hand' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set location' }));
    await waitFor(() => expect(setEquipmentLines).toHaveBeenCalledWith({
      organizationId: 'org-1', lines, status: 'On Site', location: 'Stage', notes: 'Moved by hand', createdBy: 'user-1',
    }));
    expect(toast.success).toHaveBeenCalledWith('Set location for 5 pieces');
    expect(onDone).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('says "1 piece" for one', async () => {
    (setEquipmentLines as any).mockResolvedValue(1);
    setup({ lines: [line()] });
    fireEvent.click(screen.getByRole('button', { name: 'On Site' }));
    fireEvent.click(screen.getByRole('button', { name: 'Set location' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Set location for 1 piece'));
  });

  it('shows a failure and stays open', async () => {
    (setEquipmentLines as any).mockRejectedValue(new Error('Boom'));
    const { onClose, onDone } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'On Site' }));
    fireEvent.click(screen.getByRole('button', { name: 'Set location' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Boom'));
    expect(onClose).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('Cancel changes nothing', () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
    expect(setEquipmentLines).not.toHaveBeenCalled();
  });

  it('names the gig on each line when the lines come from more than one gig', () => {
    setup({ lines: [line(), line({ gig_id: 'g2', gig_title: 'Fall Ball', asset_id: 'a2', name: 'Mic', tag_number: null })] });
    const list = screen.getByRole('list', { name: 'What will change' });
    expect(list).toHaveTextContent('Amp (#A-1) · FOH Rack · Spring Gala');
    expect(list).toHaveTextContent('Mic · FOH Rack · Fall Ball');
  });
});
