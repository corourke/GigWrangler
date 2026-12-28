import { describe, it, expect } from 'vitest';
import { kitAdditionWarnings, recordAdditionWarnings } from './gigPlanWarnings';
import { buildKitLinks } from './kitNesting';

const summary = (ids: string[], labels: Record<string, string> = {}) => ({ assetIds: new Set(ids), assetLabels: new Map(Object.entries(labels)) });
const none = buildKitLinks([]);

describe('kitAdditionWarnings (adding a kit to a gig\'s plan; warn only)', () => {
  const rack = { id: 'rack', name: 'Rack' };
  const micCase = { id: 'mic-case', name: 'Mic Case' };

  it('says nothing when the kit is alone', () => {
    expect(kitAdditionWarnings({ kit: micCase, planned: [rack], links: none, summaries: new Map([['mic-case', summary(['m1'])], ['rack', summary(['r1'])]]) })).toEqual([]);
  });
  it('warns when the kit is already inside a planned kit', () => {
    const links = buildKitLinks([{ kit_id: 'rack', child_kit_id: 'mic-case' }]);
    expect(kitAdditionWarnings({ kit: micCase, planned: [rack], links, summaries: new Map() })).toEqual(['Mic Case is already inside Rack on this gig.']);
  });
  it('warns when it is already inside a planned kit at any depth', () => {
    const links = buildKitLinks([{ kit_id: 'rack', child_kit_id: 'shelf' }, { kit_id: 'shelf', child_kit_id: 'mic-case' }]);
    expect(kitAdditionWarnings({ kit: micCase, planned: [rack], links, summaries: new Map() })).toEqual(['Mic Case is already inside Rack on this gig.']);
  });
  it('warns when the kit includes a planned kit', () => {
    const links = buildKitLinks([{ kit_id: 'rack', child_kit_id: 'mic-case' }]);
    expect(kitAdditionWarnings({ kit: rack, planned: [micCase], links, summaries: new Map() })).toEqual(['Rack includes Mic Case, which is also on this gig.']);
  });
  it('names the specific unit or lot the kit shares with a planned kit', () => {
    const summaries = new Map([
      ['mic-case', summary(['m1', 'x1'], { x1: 'XLR Cable, 25 ft' })],
      ['rack', summary(['r1', 'x1'], { x1: 'XLR Cable, 25 ft' })],
    ]);
    expect(kitAdditionWarnings({ kit: micCase, planned: [rack], links: none, summaries })).toEqual(['XLR Cable, 25 ft is already in Rack on this gig.']);
  });
  it('does not repeat the shared equipment of kits already reported as nested', () => {
    const links = buildKitLinks([{ kit_id: 'rack', child_kit_id: 'mic-case' }]);
    const summaries = new Map([['mic-case', summary(['m1'], { m1: 'SM58' })], ['rack', summary(['m1', 'r1'], { m1: 'SM58' })]]);
    expect(kitAdditionWarnings({ kit: micCase, planned: [rack], links, summaries })).toEqual(['Mic Case is already inside Rack on this gig.']);
  });
  it('a kit already planned is not compared with itself', () => {
    expect(kitAdditionWarnings({ kit: rack, planned: [rack], links: none, summaries: new Map([['rack', summary(['r1'])]]) })).toEqual([]);
  });
  it('says each thing once, even when several planned kits hold it', () => {
    const summaries = new Map([
      ['mic-case', summary(['x1'], { x1: 'XLR' })], ['rack', summary(['x1'], { x1: 'XLR' })], ['pa', summary(['x1'], { x1: 'XLR' })],
    ]);
    const out = kitAdditionWarnings({ kit: micCase, planned: [rack, { id: 'pa', name: 'PA' }], links: none, summaries });
    expect(out).toEqual(['XLR is already in Rack on this gig.', 'XLR is already in PA on this gig.']);
  });
});

describe('recordAdditionWarnings (adding a unit or lot to a gig\'s loose items; warn only)', () => {
  it('warns when a planned kit already holds that unit or lot', () => {
    const summaries = new Map([['rack', summary(['x1'])], ['pa', summary(['p1'])]]);
    expect(recordAdditionWarnings({ record: { id: 'x1', name: 'XLR Cable' }, planned: [{ id: 'rack', name: 'Rack' }, { id: 'pa', name: 'PA' }], summaries }))
      .toEqual(['XLR Cable is already in Rack on this gig.']);
  });
  it('says nothing when none does', () => {
    expect(recordAdditionWarnings({ record: { id: 'x1', name: 'XLR Cable' }, planned: [{ id: 'rack', name: 'Rack' }], summaries: new Map([['rack', summary(['r1'])]]) })).toEqual([]);
  });
});
