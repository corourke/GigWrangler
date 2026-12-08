import { describe, it, expect } from 'vitest';
import { gigNeighbours, type NavGig } from './gigNeighbours';

const g = (id: string, start: string, title = `Gig ${id}`): NavGig => ({ id, title, start });
const A = g('a', '2026-01-01T10:00:00Z');
const B = g('b', '2026-02-01T10:00:00Z');
const C = g('c', '2026-03-01T10:00:00Z');
const D = g('d', '2026-04-01T10:00:00Z');

// Plan #477 (Cameron 12-08): Next / Previous step through the list as last seen, or by date.
describe('gigNeighbours: stepping through the recorded list (#477)', () => {
  it('goes to the gigs either side of this one in the list order, and says where it is', () => {
    expect(gigNeighbours(['a', 'b', 'c', 'd'], [A, B, C, D], 'b')).toEqual({
      mode: 'list',
      prev: { id: 'a', title: 'Gig a' },
      next: { id: 'c', title: 'Gig c' },
      position: { index: 2, total: 4 },
    });
  });

  it('follows the list order, not the dates', () => {
    const r = gigNeighbours(['d', 'a', 'c', 'b'], [A, B, C, D], 'a');
    expect(r?.prev?.id).toBe('d');
    expect(r?.next?.id).toBe('c');
  });

  it('has no Previous at the first gig and no Next at the last', () => {
    expect(gigNeighbours(['a', 'b', 'c'], [A, B, C], 'a')).toMatchObject({ prev: null, next: { id: 'b' }, position: { index: 1, total: 3 } });
    expect(gigNeighbours(['a', 'b', 'c'], [A, B, C], 'c')).toMatchObject({ prev: { id: 'b' }, next: null, position: { index: 3, total: 3 } });
  });

  it('skips gigs that are no longer in the organization (deleted since)', () => {
    const r = gigNeighbours(['a', 'x', 'b', 'c'], [A, B, C], 'b');
    expect(r).toMatchObject({ mode: 'list', prev: { id: 'a' }, next: { id: 'c' }, position: { index: 2, total: 3 } });
  });

  it('hides both for a list of one', () => {
    expect(gigNeighbours(['a'], [A, B, C], 'a')).toBeNull();
  });
});

describe('gigNeighbours: no list to follow, so date order (#477)', () => {
  it('steps through all the gigs by start, earliest first: Previous is earlier, Next is later', () => {
    const r = gigNeighbours(null, [D, B, A, C], 'b');
    expect(r).toEqual({ mode: 'date', prev: { id: 'a', title: 'Gig a' }, next: { id: 'c', title: 'Gig c' } });
  });

  it('shows no position in this mode', () => {
    expect(gigNeighbours(null, [A, B, C], 'b')?.position).toBeUndefined();
  });

  it('has no Previous at the earliest gig and no Next at the latest', () => {
    expect(gigNeighbours(null, [A, B, C], 'a')).toMatchObject({ prev: null, next: { id: 'b' } });
    expect(gigNeighbours(null, [A, B, C], 'c')).toMatchObject({ prev: { id: 'b' }, next: null });
  });

  it('breaks ties by title, then id', () => {
    const t1 = g('2', '2026-05-01T10:00:00Z', 'Same time');
    const t2 = g('1', '2026-05-01T10:00:00Z', 'Same time');
    const t3 = g('3', '2026-05-01T10:00:00Z', 'Earlier title');
    const r = gigNeighbours(null, [t1, t2, t3], '2');
    expect(r).toMatchObject({ prev: { id: '1' }, next: null });
    expect(gigNeighbours(null, [t1, t2, t3], '3')).toMatchObject({ prev: null, next: { id: '1' } });
  });

  it('is used when this gig is not in the recorded list', () => {
    const r = gigNeighbours(['b', 'c'], [A, B, C, D], 'd');
    expect(r).toMatchObject({ mode: 'date', prev: { id: 'c' }, next: null });
  });

  it('is used when the recorded list has shrunk to nothing to step through', () => {
    // Only 'a' is left of the recorded list; this gig is not in it.
    expect(gigNeighbours(['a', 'x'], [A, B, C], 'b')).toMatchObject({ mode: 'date' });
  });

  it('is nothing when the gig is not among the organization\'s gigs, or is the only one', () => {
    expect(gigNeighbours(null, [A, B], 'zzz')).toBeNull();
    expect(gigNeighbours(null, [A], 'a')).toBeNull();
    expect(gigNeighbours(null, [], 'a')).toBeNull();
  });
});
