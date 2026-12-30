import { describe, it, expect } from 'vitest';
import { buildKitCoverage, recordCoverage, matchesKitFilter, coverageLabel, type CoverageItem } from './kitCoverage';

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

// A kit line can also be "N × any" of an item (no record named). Gear on any kit line counts as in a kit.
describe('an item-level "any" line covers pieces of the item', () => {
  const any = (equipment_item_id: string, quantity: number, kitId: string, name = kitId) => ({ equipment_item_id, quantity, kit: { id: kitId, name } });
  const rec = (id: string, quantity: number, created_at: string, extra: Record<string, unknown> = {}) => ({ id, quantity, created_at, ...extra });
  const items = (...i: CoverageItem[]) => i;

  it('an item covered only by an any line is in a kit', () => {
    const cov = buildKitCoverage([any('di', 4, 'k1', 'FOH Rack')], items({ id: 'di', records: [rec('u1', 1, '2026-01-01'), rec('u2', 1, '2026-01-02')] }));
    expect(recordCoverage({ id: 'u1', quantity: 1 }, cov)).toMatchObject({ state: 'all', kits: [{ id: 'k1', name: 'FOH Rack' }] });
    expect(recordCoverage({ id: 'u2', quantity: 1 }, cov)).toMatchObject({ state: 'all' });
  });

  it('covers only as many pieces as the line calls for, oldest record first', () => {
    const cov = buildKitCoverage([any('di', 2, 'k1')], items({ id: 'di', records: [rec('new', 1, '2026-03-01'), rec('old', 1, '2026-01-01'), rec('mid', 1, '2026-02-01')] }));
    expect(recordCoverage({ id: 'old', quantity: 1 }, cov).state).toBe('all');
    expect(recordCoverage({ id: 'mid', quantity: 1 }, cov).state).toBe('all');
    expect(recordCoverage({ id: 'new', quantity: 1 }, cov).state).toBe('none');
  });

  it('splits across a lot: an any line of 4 against a lot of 10 covers 4 of its pieces', () => {
    const cov = buildKitCoverage([any('xlr', 4, 'k1')], items({ id: 'xlr', records: [rec('lot', 10, '2026-01-01')] }));
    expect(recordCoverage({ id: 'lot', quantity: 10 }, cov)).toMatchObject({ placed: 4, of: 10, state: 'partial' });
  });

  it('pieces already placed by a record line are not counted twice: the any line covers what is left', () => {
    const cov = buildKitCoverage(
      [{ asset_id: 'lot', quantity: 6, kit: { id: 'k2', name: 'Stage Box' } }, any('xlr', 3, 'k1', 'FOH Rack')],
      items({ id: 'xlr', records: [rec('lot', 10, '2026-01-01')] }),
    );
    expect(recordCoverage({ id: 'lot', quantity: 10 }, cov)).toMatchObject({ placed: 9, of: 10, state: 'partial' });
  });

  it('adds up the any lines of several kits for one item', () => {
    const cov = buildKitCoverage([any('di', 1, 'k1'), any('di', 1, 'k2')], items({ id: 'di', records: [rec('a', 1, '2026-01-01'), rec('b', 1, '2026-01-02'), rec('c', 1, '2026-01-03')] }));
    expect(['a', 'b', 'c'].map((id) => recordCoverage({ id, quantity: 1 }, cov).state)).toEqual(['all', 'all', 'none']);
  });

  it('leaves out records that are retired, and ones in maintenance still count', () => {
    const cov = buildKitCoverage([any('di', 1, 'k1')], items({ id: 'di', records: [
      rec('gone', 1, '2026-01-01', { status: 'Disposed', retired_on: '2026-02-01' }),
      rec('fixing', 1, '2026-01-02', { status: 'Maintenance' }),
    ] }));
    expect(recordCoverage({ id: 'gone', quantity: 1 }, cov).state).toBe('none');
    expect(recordCoverage({ id: 'fixing', quantity: 1 }, cov).state).toBe('all');
  });

  it('an any line of an item with no records covers nothing and breaks nothing', () => {
    const cov = buildKitCoverage([any('ghost', 2, 'k1')], items({ id: 'di', records: [rec('a', 1, '2026-01-01')] }));
    expect(recordCoverage({ id: 'a', quantity: 1 }, cov).state).toBe('none');
  });

  it('a record held in a nested kit or in a container is in a kit through its line there', () => {
    // Nested: the parent holds the child kit; the unit's own line is on the child. A container's contents are lines on the container.
    const cov = buildKitCoverage([
      { asset_id: 'unit-in-child', quantity: 1, kit: { id: 'child', name: 'Mic Pair' } },
      { asset_id: 'unit-in-case', quantity: 1, kit: { id: 'case', name: 'Road Case' } },
    ]);
    expect(recordCoverage({ id: 'unit-in-child', quantity: 1 }, cov)).toMatchObject({ state: 'all', kits: [{ id: 'child', name: 'Mic Pair' }] });
    expect(recordCoverage({ id: 'unit-in-case', quantity: 1 }, cov)).toMatchObject({ state: 'all', kits: [{ id: 'case', name: 'Road Case' }] });
  });
});
