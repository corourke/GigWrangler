import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, fireEvent, within } from '@testing-library/react';
import GigKitAssignmentsSection from './GigKitAssignmentsSection';
import { renderWithQuery } from '../../test/renderWithQuery';
import { getGigKits, updateGigKitAssignments } from '../../services/gig.service';
import { getKitNesting } from '../../services/kitNesting.service';
import { buildKitLinks } from '../../utils/kitNesting';

const org = 'org-1';
const kit = (id: string, name: string) => ({ id, name, tag_number: null, category: 'Sound', rental_value: null, organization_id: org });
const KITS = [kit('rack', 'Stage Rack'), kit('power', 'Power Case'), kit('cables', 'Cable Bag'), kit('foh', 'FOH Pack'), kit('rig', 'Full Rig')];
const assignment = (id: string, k: ReturnType<typeof kit>) => ({ id, kit_id: k.id, kit: k, notes: '', assigned_at: '2026-01-01T10:00:00' });
const NAMES = new Map(KITS.map((k) => [k.id, k.name]));
// Stage Rack holds Power Case, which holds Cable Bag. Full Rig holds FOH Pack.
const LINKS = buildKitLinks([
  { kit_id: 'rack', child_kit_id: 'power' }, { kit_id: 'power', child_kit_id: 'cables' }, { kit_id: 'rig', child_kit_id: 'foh' },
]);

vi.mock('../../services/gig.service', () => ({ getGigKits: vi.fn(), updateGigKitAssignments: vi.fn() }));
vi.mock('../../services/kit.service', () => ({
  getKits: vi.fn(async () => KITS),
  getKitsFlattenedSummary: vi.fn(async () => new Map()),
}));
vi.mock('../../services/kitNesting.service', () => ({ getKitNesting: vi.fn() }));
vi.mock('../../services/conflictDetection.service', () => ({ checkEquipmentConflicts: vi.fn(async () => ({ conflicts: [], warnings: [] })) }));
vi.mock('./EquipmentNeededTable', () => ({ default: () => null }));
vi.mock('../../utils/supabase/client', () => ({ createClient: vi.fn(() => ({ auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: 'u' } } }, error: null }) } })) }));
// Radix Select doesn't open in jsdom; a native <select> shows each item's state.
vi.mock('../ui/select', () => ({
  Select: ({ onValueChange, disabled, children }: any) => (
    <select aria-label="Assign kit" value="" disabled={disabled} onChange={(e) => onValueChange(e.target.value)}>{children}</select>
  ),
  SelectTrigger: ({ children }: any) => <>{children}</>,
  SelectValue: ({ placeholder }: any) => <option value="">{placeholder}</option>,
  SelectContent: ({ children }: any) => <>{children}</>,
  SelectItem: ({ value, children, disabled }: any) => <option value={value} disabled={disabled}>{children}</option>,
}));

const open = () => renderWithQuery(<GigKitAssignmentsSection gigId="g1" currentOrganizationId={org} />);
const option = (name: RegExp) => screen.getByRole('option', { name: new RegExp('^' + name.source) });

describe('GigKitAssignmentsSection: nested kits (#494)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getGigKits).mockResolvedValue([assignment('a1', KITS[0])] as any);
    vi.mocked(updateGigKitAssignments).mockResolvedValue({ success: true, ids: ['a1', 'a2'] } as any);
    vi.mocked(getKitNesting).mockResolvedValue({ links: LINKS, names: NAMES });
  });

  describe('the add-kit picker', () => {
    it('greys out a kit assigned directly, "Already assigned"', async () => {
      open();
      await screen.findByText('Select kit to assign...');
      const o = option(/Stage Rack/);
      expect(o).toBeDisabled();
      expect(o).toHaveTextContent('Already assigned');
    });

    it('greys out kits another assigned kit includes, at any depth, "Included in {kit}"', async () => {
      open();
      await screen.findByText('Select kit to assign...');
      expect(option(/Power Case/)).toBeDisabled();
      expect(option(/Power Case/)).toHaveTextContent('Included in Stage Rack');
      expect(option(/Cable Bag/)).toBeDisabled();
      expect(option(/Cable Bag/)).toHaveTextContent('Included in Stage Rack');
    });

    it('leaves other kits enabled and unlabelled', async () => {
      open();
      await screen.findByText('Select kit to assign...');
      expect(option(/FOH Pack/)).toBeEnabled();
      expect(option(/FOH Pack/)).not.toHaveTextContent(/Included|Already/);
    });

    it('names the first parent and counts the others when several include a kit', async () => {
      vi.mocked(getGigKits).mockResolvedValue([assignment('a1', KITS[0]), assignment('a2', KITS[4])] as any);
      vi.mocked(getKitNesting).mockResolvedValue({ links: buildKitLinks([
        { kit_id: 'rack', child_kit_id: 'power' }, { kit_id: 'rig', child_kit_id: 'power' },
      ]), names: NAMES });
      open();
      await screen.findByText('Select kit to assign...');
      expect(option(/Power Case/)).toHaveTextContent('Included in Full Rig and 1 other');
    });

    it('works as before when the nesting can\'t be read: assigned kits are still greyed out', async () => {
      vi.mocked(getKitNesting).mockResolvedValue({ links: new Map(), names: new Map() });
      open();
      await screen.findByText('Select kit to assign...');
      expect(option(/Stage Rack/)).toBeDisabled();
      expect(option(/Power Case/)).toBeEnabled();
    });
  });

  describe('the card', () => {
    it('lists the kits an assigned kit pulls in, indented under it, read-only', async () => {
      open();
      const power = await screen.findByTestId('included-kit-power');
      expect(power).toHaveTextContent('Power Case');
      expect(power).toHaveAttribute('data-depth', '1');
      expect(screen.getByTestId('included-kit-cables')).toHaveAttribute('data-depth', '2');
      expect(within(power).queryByRole('button')).not.toBeInTheDocument();
      // directly under its parent, before the next assigned kit
      const rows = screen.getAllByRole('row').map((r) => r.textContent);
      expect(rows.findIndex((t) => t?.includes('Stage Rack'))).toBeLessThan(rows.findIndex((t) => t?.includes('Power Case')));
    });

    it('lists nothing for a kit that holds no kits', async () => {
      vi.mocked(getGigKits).mockResolvedValue([assignment('a1', KITS[3])] as any);
      open();
      await screen.findByText('Select kit to assign...');
      expect(screen.queryByTestId(/included-kit-/)).not.toBeInTheDocument();
    });

    it('survives a cycle in the data', async () => {
      vi.mocked(getKitNesting).mockResolvedValue({ links: buildKitLinks([{ kit_id: 'rack', child_kit_id: 'power' }, { kit_id: 'power', child_kit_id: 'rack' }]), names: NAMES });
      open();
      expect(await screen.findByTestId('included-kit-power')).toBeInTheDocument();
      expect(screen.queryByTestId('included-kit-rack')).not.toBeInTheDocument();
    });
  });

  describe('adding a kit that holds one already assigned directly', () => {
    beforeEach(() => {
      vi.mocked(getGigKits).mockResolvedValue([assignment('a1', KITS[3])] as any);
    });
    const choose = async () => {
      open();
      await screen.findByText('Select kit to assign...');
      fireEvent.change(screen.getByLabelText('Assign kit'), { target: { value: 'rig' } });
    };

    it('asks first, naming both kits, and adds nothing yet', async () => {
      await choose();
      const dialog = await screen.findByRole('alertdialog');
      expect(dialog).toHaveTextContent('Full Rig already includes FOH Pack, which is also assigned directly. Remove the direct assignment?');
      expect(updateGigKitAssignments).not.toHaveBeenCalled();
    });

    it('"Remove FOH Pack" adds the new kit and drops the direct one in one save', async () => {
      await choose();
      fireEvent.click(await screen.findByRole('button', { name: 'Remove FOH Pack' }));
      await waitFor(() => expect(updateGigKitAssignments).toHaveBeenCalledTimes(1), { timeout: 4000 });
      const sent = vi.mocked(updateGigKitAssignments).mock.calls[0][2];
      expect(sent.map((a: any) => a.kit_id)).toEqual(['rig']);
      expect(vi.mocked(updateGigKitAssignments).mock.calls[0][3]).toEqual(['a1']);
    });

    it('"Keep both" adds the new kit and keeps the direct one', async () => {
      await choose();
      fireEvent.click(await screen.findByRole('button', { name: 'Keep both' }));
      await waitFor(() => expect(updateGigKitAssignments).toHaveBeenCalledTimes(1), { timeout: 4000 });
      expect(vi.mocked(updateGigKitAssignments).mock.calls[0][2].map((a: any) => a.kit_id).sort()).toEqual(['foh', 'rig']);
    });

    it('closing the question adds nothing', async () => {
      await choose();
      await screen.findByRole('alertdialog');
      fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      await new Promise((r) => setTimeout(r, 1300));
      expect(updateGigKitAssignments).not.toHaveBeenCalled();
    });

    it('a kit that includes nothing assigned is added with no question', async () => {
      vi.mocked(getGigKits).mockResolvedValue([assignment('a1', KITS[0])] as any);
      open();
      await screen.findByText('Select kit to assign...');
      fireEvent.change(screen.getByLabelText('Assign kit'), { target: { value: 'foh' } });
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      await waitFor(() => expect(updateGigKitAssignments).toHaveBeenCalledTimes(1), { timeout: 4000 });
    });
  });
});
