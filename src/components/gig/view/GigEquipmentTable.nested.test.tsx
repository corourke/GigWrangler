import { renderWithQuery as render } from '../../../test/renderWithQuery';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import GigEquipmentTable from './GigEquipmentTable';
import { getGigKits } from '../../../services/gig.service';
import { getKitsFlattenedSummary } from '../../../services/kit.service';
import { getKitNesting } from '../../../services/kitNesting.service';
import { getPackingListReport } from '../../../services/inventoryManagement.service';
import { buildKitLinks } from '../../../utils/kitNesting';

vi.mock('../../../services/gig.service', () => ({ getGigKits: vi.fn() }));
vi.mock('../../../services/kit.service', () => ({ getKitsFlattenedSummary: vi.fn() }));
vi.mock('../../../services/kitNesting.service', () => ({ getKitNesting: vi.fn() }));
vi.mock('../../../services/inventoryManagement.service', () => ({ getPackingListReport: vi.fn() }));

const NAMES = new Map([['rack', 'Stage Rack'], ['power', 'Power Case'], ['cables', 'Cable Bag'], ['foh', 'FOH Pack']]);
const KITS = [
  { id: 'a1', kit_id: 'rack', kit: { id: 'rack', name: 'Stage Rack', tag_number: null } },
  { id: 'a2', kit_id: 'foh', kit: { id: 'foh', name: 'FOH Pack', tag_number: null } },
];

// #494: the kits each assigned kit pulls in, indented under it, read-only.
describe('GigEquipmentTable: nested kits (#494)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.mocked(getGigKits).mockResolvedValue(KITS as any);
    vi.mocked(getKitsFlattenedSummary).mockResolvedValue(new Map());
    vi.mocked(getPackingListReport).mockResolvedValue([]);
    vi.mocked(getKitNesting).mockResolvedValue({
      links: buildKitLinks([{ kit_id: 'rack', child_kit_id: 'power' }, { kit_id: 'power', child_kit_id: 'cables' }]),
      names: NAMES,
    });
  });

  it('lists the kits an assigned kit pulls in, at any depth, directly under it', async () => {
    render(<GigEquipmentTable gigId="g1" organizationId="org-1" showAmounts={false} />);
    const power = await screen.findByTestId('included-kit-power');
    expect(power).toHaveTextContent('Power Case');
    expect(power).toHaveAttribute('data-depth', '1');
    expect(screen.getByTestId('included-kit-cables')).toHaveAttribute('data-depth', '2');
    const rows = screen.getAllByRole('row').map((r) => r.textContent ?? '');
    const at = (text: string) => rows.findIndex((t) => t.includes(text));
    expect(at('Stage Rack')).toBeLessThan(at('Power Case'));
    expect(at('Cable Bag')).toBeLessThan(at('FOH Pack'));
  });

  it('says which kit includes it, for screen readers, and counts only assigned kits in the summary', async () => {
    render(<GigEquipmentTable gigId="g1" organizationId="org-1" showAmounts={false} />);
    expect(await screen.findByTestId('included-kit-cables')).toHaveTextContent('Included in Power Case: Cable Bag');
    expect(screen.getByText('2 kits')).toBeInTheDocument();
  });

  it('shows nothing extra for a kit that holds no kits', async () => {
    vi.mocked(getGigKits).mockResolvedValue([KITS[1]] as any);
    render(<GigEquipmentTable gigId="g1" organizationId="org-1" showAmounts={false} />);
    await screen.findByText('FOH Pack');
    expect(screen.queryByTestId(/included-kit-/)).not.toBeInTheDocument();
  });

  it('still shows the kits when the nesting can\'t be read', async () => {
    vi.mocked(getKitNesting).mockResolvedValue({ links: new Map(), names: new Map() });
    render(<GigEquipmentTable gigId="g1" organizationId="org-1" showAmounts={false} />);
    expect(await screen.findByText('Stage Rack')).toBeInTheDocument();
    expect(screen.queryByTestId(/included-kit-/)).not.toBeInTheDocument();
  });

  it('has no buttons on an included kit', async () => {
    render(<GigEquipmentTable gigId="g1" organizationId="org-1" showAmounts={false} />);
    expect(within(await screen.findByTestId('included-kit-power')).queryByRole('button')).not.toBeInTheDocument();
  });
});
