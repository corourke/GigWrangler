import { describe, it, expect } from 'vitest';
import { buildKitCoverage, recordCoverage, matchesKitFilter, coverageLabel } from './kitCoverage';

const line = (asset_id: string, quantity: number, kitId: string, name = kitId) => ({ asset_id, quantity, kit: { id: kitId, name } });

describe('buildKitCoverage', () => {
  it('adds up a record’s lines across kits and lists each kit once', () => {
    const cov = buildKitCoverage([line('a', 4, 'k1', 'FOH Rack'), line('a', 2, 'k2', 'Stage Box'), line('a', 1, 'k1', 'FOH Rack'), line('b', 1, 'k1', 'FOH Rack')]);
    expect(cov.get('a')).toEqual({ placed: 7, kits: [{ id: 'k1', name: 'FOH Rack' }, { id: 'k2', name: 'Stage Box' }] });
    expect(cov.get('b')?.placed).toBe(1);
    expect(cov.get('c')).toBeUndefined();
  });
});

describe('recordCoverage', () => {
  const cov = buildKitCoverage([line('unit-in', 1, 'k1', 'FOH Rack'), line('lot-part', 4, 'k1', 'FOH Rack'), line('lot-all', 10, 'k1', 'FOH Rack'), line('lot-over', 14, 'k1', 'FOH Rack')]);

  it('a unit is in a kit or not', () => {
    expect(recordCoverage({ id: 'unit-in', quantity: 1 }, cov)).toMatchObject({ placed: 1, of: 1, unplaced: 0, state: 'all' });
    expect(recordCoverage({ id: 'unit-out', quantity: 1 }, cov)).toMatchObject({ placed: 0, of: 1, unplaced: 1, state: 'none', kits: [] });
  });

  it('a lot can be partly placed; what is left is the unplaced remainder', () => {
    expect(recordCoverage({ id: 'lot-part', quantity: 10 }, cov)).toMatchObject({ placed: 4, of: 10, unplaced: 6, state: 'partial' });
    expect(recordCoverage({ id: 'lot-all', quantity: 10 }, cov)).toMatchObject({ placed: 10, unplaced: 0, state: 'all' });
  });

  it('never counts more than the lot has', () => {
    expect(recordCoverage({ id: 'lot-over', quantity: 10 }, cov)).toMatchObject({ placed: 10, unplaced: 0, state: 'all' });
  });
});

describe('matchesKitFilter', () => {
  const none = { placed: 0, of: 1, unplaced: 1, state: 'none' as const, kits: [] };
  const partial = { placed: 4, of: 10, unplaced: 6, state: 'partial' as const, kits: [{ id: 'k', name: 'K' }] };
  const all = { placed: 1, of: 1, unplaced: 0, state: 'all' as const, kits: [{ id: 'k', name: 'K' }] };

  it('"not in a kit" includes a lot that is only partly placed', () => {
    expect([none, partial, all].map((c) => matchesKitFilter(c, 'not-in-kit'))).toEqual([true, true, false]);
  });
  it('"in a kit" is anything with a piece in a kit', () => {
    expect([none, partial, all].map((c) => matchesKitFilter(c, 'in-kit'))).toEqual([false, true, true]);
  });
  it('"all" matches every record', () => {
    expect([none, partial, all].map((c) => matchesKitFilter(c, 'all'))).toEqual([true, true, true]);
  });
});

describe('coverageLabel', () => {
  it('says where a record is', () => {
    expect(coverageLabel({ placed: 0, of: 1, unplaced: 1, state: 'none', kits: [] })).toBe('Not in a kit');
    expect(coverageLabel({ placed: 1, of: 1, unplaced: 0, state: 'all', kits: [{ id: 'k', name: 'FOH Rack' }] })).toBe('FOH Rack');
    expect(coverageLabel({ placed: 2, of: 2, unplaced: 0, state: 'all', kits: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] })).toBe('2 kits');
    expect(coverageLabel({ placed: 4, of: 10, unplaced: 6, state: 'partial', kits: [{ id: 'k', name: 'K' }] })).toBe('4 of 10 in kits');
  });
});
