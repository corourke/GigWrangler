import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  readListViewState,
  saveListViewState,
  clearListViewStateExcept,
  clearAllListViewState,
  readGigNavContext,
  saveGigNavContext,
  clearGigNavContext,
} from './listViewState';

beforeEach(() => sessionStorage.clear());

// Plan #477 (Cameron 12-08): what the gig list remembers while the person is in the app.
describe('listViewState (#477)', () => {
  it('has nothing until something is saved', () => {
    expect(readListViewState('u1', 'o1')).toEqual({});
  });

  it('saves and reads the tab, scroll, search and calendar position', () => {
    saveListViewState('u1', 'o1', { timeframe: 'past', scrollTop: 420, search: 'festival', calendarDate: '2026-12-08T10:00:00.000Z', calendarView: 'week' });
    expect(readListViewState('u1', 'o1')).toEqual({ timeframe: 'past', scrollTop: 420, search: 'festival', calendarDate: '2026-12-08T10:00:00.000Z', calendarView: 'week' });
  });

  it('merges a later save into what was there', () => {
    saveListViewState('u1', 'o1', { timeframe: 'past', scrollTop: 100 });
    saveListViewState('u1', 'o1', { scrollTop: 250 });
    expect(readListViewState('u1', 'o1')).toEqual({ timeframe: 'past', scrollTop: 250 });
  });

  it('is kept per user and per organization', () => {
    saveListViewState('u1', 'o1', { timeframe: 'past' });
    expect(readListViewState('u2', 'o1')).toEqual({});
    expect(readListViewState('u1', 'o2')).toEqual({});
  });

  it('is kept for the session only: sessionStorage, never the longer-lived browser storage', () => {
    saveListViewState('u1', 'o1', { timeframe: 'past' });
    const keysOf = (s: Storage) => Array.from({ length: s.length }, (_, i) => s.key(i) ?? '');
    expect(keysOf(sessionStorage).some((k) => k.startsWith('gw.gigListView.'))).toBe(true);
    expect(keysOf(localStorage).some((k) => k.includes('gigListView'))).toBe(false);
  });

  it('ignores values it does not recognise', () => {
    sessionStorage.setItem('gw.gigListView.u1.o1', JSON.stringify({ timeframe: 'someday', scrollTop: -5, search: 42, calendarDate: 'not a date', calendarView: 'decade' }));
    expect(readListViewState('u1', 'o1')).toEqual({});
  });

  it('ignores damaged storage', () => {
    sessionStorage.setItem('gw.gigListView.u1.o1', '{broken');
    expect(readListViewState('u1', 'o1')).toEqual({});
  });

  it('drops the state of every other user and organization, keeping this one', () => {
    saveListViewState('u1', 'o1', { timeframe: 'past' });
    saveListViewState('u1', 'o2', { timeframe: 'past' });
    saveListViewState('u2', 'o1', { timeframe: 'past' });
    clearListViewStateExcept('u1', 'o1');
    expect(readListViewState('u1', 'o1')).toEqual({ timeframe: 'past' });
    expect(readListViewState('u1', 'o2')).toEqual({});
    expect(readListViewState('u2', 'o1')).toEqual({});
  });

  it('clears everything at sign-out, and nothing else in the session', () => {
    saveListViewState('u1', 'o1', { timeframe: 'past' });
    sessionStorage.setItem('something.else', 'keep');
    clearAllListViewState();
    expect(readListViewState('u1', 'o1')).toEqual({});
    expect(sessionStorage.getItem('something.else')).toBe('keep');
  });

  it('works without storage (blocked or full)', () => {
    const spy = vi.spyOn(sessionStorage, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect(() => saveListViewState('u1', 'o1', { timeframe: 'past' })).not.toThrow();
    spy.mockRestore();
    const get = vi.spyOn(sessionStorage, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(readListViewState('u1', 'o1')).toEqual({});
    get.mockRestore();
  });
});

// Plan #477: the order of the list a gig was opened from, so the gig page can step through it.
describe('the recorded gig order (#477)', () => {
  it('has none until a list records one', () => {
    expect(readGigNavContext('u1', 'o1')).toBeNull();
  });

  it('records the ids in order and reads them back', () => {
    saveGigNavContext('u1', 'o1', ['c', 'a', 'b']);
    expect(readGigNavContext('u1', 'o1')).toEqual(['c', 'a', 'b']);
  });

  it('is kept per user and organization, in sessionStorage only', () => {
    saveGigNavContext('u1', 'o1', ['a', 'b']);
    expect(readGigNavContext('u2', 'o1')).toBeNull();
    expect(readGigNavContext('u1', 'o2')).toBeNull();
    const keysOf = (s: Storage) => Array.from({ length: s.length }, (_, i) => s.key(i) ?? '');
    expect(keysOf(localStorage).some((k) => k.includes('gigNav'))).toBe(false);
  });

  it('is cleared when opening a gig some other way (the calendar)', () => {
    saveGigNavContext('u1', 'o1', ['a', 'b']);
    clearGigNavContext('u1', 'o1');
    expect(readGigNavContext('u1', 'o1')).toBeNull();
  });

  it('reads damaged or unrecognised values as none', () => {
    sessionStorage.setItem('gw.gigNav.u1.o1', '{broken');
    expect(readGigNavContext('u1', 'o1')).toBeNull();
    sessionStorage.setItem('gw.gigNav.u1.o1', JSON.stringify({ ids: 'nope' }));
    expect(readGigNavContext('u1', 'o1')).toBeNull();
    sessionStorage.setItem('gw.gigNav.u1.o1', JSON.stringify(['a', 7]));
    expect(readGigNavContext('u1', 'o1')).toBeNull();
  });

  it('goes at sign-out, and for every other organization once this one shows', () => {
    saveGigNavContext('u1', 'o1', ['a', 'b']);
    saveGigNavContext('u1', 'o2', ['a', 'b']);
    clearListViewStateExcept('u1', 'o1');
    expect(readGigNavContext('u1', 'o1')).toEqual(['a', 'b']);
    expect(readGigNavContext('u1', 'o2')).toBeNull();
    clearAllListViewState();
    expect(readGigNavContext('u1', 'o1')).toBeNull();
  });

  it('survives storage that is blocked or full', () => {
    const spy = vi.spyOn(sessionStorage, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect(() => saveGigNavContext('u1', 'o1', ['a'])).not.toThrow();
    spy.mockRestore();
  });
});

