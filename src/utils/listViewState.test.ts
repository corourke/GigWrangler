import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  readListViewState,
  saveListViewState,
  clearListViewStateExcept,
  clearAllListViewState,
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
