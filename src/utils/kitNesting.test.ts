import { describe, it, expect } from 'vitest';
import { buildKitLinks, includedKits, includedVia, redundantDirects, MAX_NEST_DEPTH } from './kitNesting';

const links = (...pairs: [string, string][]) => buildKitLinks(pairs.map(([kit_id, child_kit_id]) => ({ kit_id, child_kit_id })));

describe('kitNesting (#494)', () => {
  it('ignores component rows that are equipment, not kits', () => {
    const l = buildKitLinks([{ kit_id: 'a', child_kit_id: null }, { kit_id: 'a', child_kit_id: 'b' }]);
    expect(includedKits('a', l)).toEqual([{ id: 'b', depth: 1, parentId: 'a' }]);
  });

  it('lists the kits a kit pulls in, at any depth, each under its parent, in order', () => {
    const l = links(['a', 'b'], ['b', 'c'], ['c', 'd'], ['a', 'e']);
    expect(includedKits('a', l)).toEqual([
      { id: 'b', depth: 1, parentId: 'a' },
      { id: 'c', depth: 2, parentId: 'b' },
      { id: 'd', depth: 3, parentId: 'c' },
      { id: 'e', depth: 1, parentId: 'a' },
    ]);
    expect(includedKits('d', l)).toEqual([]);
  });

  it('lists a kit reached two ways once', () => {
    const l = links(['a', 'b'], ['a', 'c'], ['b', 'd'], ['c', 'd']);
    expect(includedKits('a', l).filter((k) => k.id === 'd')).toHaveLength(1);
  });

  it('stops on a cycle instead of looping, and never lists the kit itself', () => {
    const l = links(['a', 'b'], ['b', 'c'], ['c', 'a']);
    const ids = includedKits('a', l).map((k) => k.id);
    expect(ids).toEqual(['b', 'c']);
    expect(includedKits('a', links(['a', 'a'])).map((k) => k.id)).toEqual([]);
  });

  it('stops at a fixed depth for very deep nesting', () => {
    const chain: [string, string][] = Array.from({ length: 40 }, (_, i) => [`k${i}`, `k${i + 1}`]);
    const result = includedKits('k0', links(...chain));
    expect(result).toHaveLength(MAX_NEST_DEPTH);
    expect(Math.max(...result.map((k) => k.depth))).toBe(MAX_NEST_DEPTH);
  });

  describe('includedVia', () => {
    it('says which assigned kits pull a kit in, through any depth', () => {
      const l = links(['a', 'b'], ['b', 'c'], ['x', 'c']);
      const via = includedVia(['a', 'x'], l);
      expect(via.get('b')).toEqual(['a']);
      expect([...via.get('c')!].sort()).toEqual(['a', 'x']);
      expect(via.has('a')).toBe(false);
    });
    it('is empty with nothing nested', () => {
      expect(includedVia(['a', 'b'], links()).size).toBe(0);
    });
    it('survives a cycle', () => {
      expect(includedVia(['a'], links(['a', 'b'], ['b', 'a'])).get('b')).toEqual(['a']);
    });
  });

  describe('redundantDirects', () => {
    it('finds assigned kits that a new kit already includes, at any depth', () => {
      const l = links(['new', 'mid'], ['mid', 'a']);
      expect(redundantDirects('new', ['a', 'z'], l)).toEqual(['a']);
    });
    it('is empty when the new kit includes none of them', () => {
      expect(redundantDirects('new', ['a'], links(['new', 'b']))).toEqual([]);
    });
    it('does not count the new kit itself', () => {
      expect(redundantDirects('new', ['new'], links())).toEqual([]);
    });
  });
});
