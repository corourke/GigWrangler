import { describe, it, expect, vi, beforeEach } from 'vitest';
import { loadKitWarnings, loadRecordWarnings } from './planWarnings.service';
import { getKitsFlattenedSummary } from '../kit.service';
import { getKitNesting } from '../kitNesting.service';
import { buildKitLinks } from '../../utils/kitNesting';

vi.mock('../kit.service', () => ({ getKitsFlattenedSummary: vi.fn() }));
vi.mock('../kitNesting.service', () => ({ getKitNesting: vi.fn() }));

const summary = (ids: string[]) => ({ assetIds: new Set(ids), assetLabels: new Map(ids.map((i) => [i, `Thing ${i}`])), totalValue: 0, totalItems: 0 });

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  (getKitNesting as any).mockResolvedValue({ links: buildKitLinks([]), names: new Map() });
  (getKitsFlattenedSummary as any).mockResolvedValue(new Map([['mic', summary(['x1'])], ['rack', summary(['x1'])]]));
});

describe('loadKitWarnings', () => {
  it('reads the nesting and the kits\' contents, and says what the kit shares with the planned ones', async () => {
    const out = await loadKitWarnings('org-1', { id: 'mic', name: 'Mic Case' }, [{ id: 'rack', name: 'Rack' }]);
    expect(out).toEqual(['Thing x1 is already in Rack on this gig.']);
    expect(getKitNesting).toHaveBeenCalledWith('org-1');
    expect(getKitsFlattenedSummary).toHaveBeenCalledWith(expect.arrayContaining(['mic', 'rack']));
  });
  it('has nothing to compare with on an empty plan: nothing is read', async () => {
    await expect(loadKitWarnings('org-1', { id: 'mic', name: 'Mic Case' }, [])).resolves.toEqual([]);
    expect(getKitsFlattenedSummary).not.toHaveBeenCalled();
  });
  it('is a second look, not a gate: offline or on a failed read it says nothing', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    await expect(loadKitWarnings('org-1', { id: 'mic', name: 'Mic Case' }, [{ id: 'rack', name: 'Rack' }])).resolves.toEqual([]);
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    (getKitsFlattenedSummary as any).mockRejectedValue(new Error('down'));
    await expect(loadKitWarnings('org-1', { id: 'mic', name: 'Mic Case' }, [{ id: 'rack', name: 'Rack' }])).resolves.toEqual([]);
  });
});

describe('loadRecordWarnings', () => {
  it('says when a planned kit already holds the unit or lot', async () => {
    await expect(loadRecordWarnings({ id: 'x1', name: 'XLR Cable' }, [{ id: 'rack', name: 'Rack' }])).resolves.toEqual(['XLR Cable is already in Rack on this gig.']);
  });
  it('says nothing offline or on a failed read', async () => {
    (getKitsFlattenedSummary as any).mockRejectedValue(new Error('down'));
    await expect(loadRecordWarnings({ id: 'x1', name: 'XLR Cable' }, [{ id: 'rack', name: 'Rack' }])).resolves.toEqual([]);
  });
});
