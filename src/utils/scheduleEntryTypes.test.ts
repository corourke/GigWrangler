import { describe, it, expect } from 'vitest';
import { SCHEDULE_ENTRY_TYPES, defaultEntryTypeFor, entryTypeLabel, entryTypeBadge, DEFAULT_ENTRY_TYPE } from './scheduleEntryTypes';

describe('schedule entry types', () => {
  it('has the seven types, with Other as the default', () => {
    expect(SCHEDULE_ENTRY_TYPES.map((t) => [t.value, t.label])).toEqual([
      ['prep', 'Prep'], ['travel', 'Travel'], ['load_in', 'Load-in'], ['soundcheck', 'Soundcheck'],
      ['show', 'Show'], ['load_out', 'Load-out'], ['other', 'Other'],
    ]);
    expect(DEFAULT_ENTRY_TYPE).toBe('other');
  });

  it('picks a type for the stock item names, ignoring case and dashes', () => {
    expect(defaultEntryTypeFor('Load-In')).toBe('load_in');
    expect(defaultEntryTypeFor('load in')).toBe('load_in');
    expect(defaultEntryTypeFor('Act Arrival')).toBe('travel');
    expect(defaultEntryTypeFor('Soundcheck')).toBe('soundcheck');
    expect(defaultEntryTypeFor('Doors')).toBe('other');
    expect(defaultEntryTypeFor('Set')).toBe('show');
    expect(defaultEntryTypeFor('Load-Out')).toBe('load_out');
    expect(defaultEntryTypeFor('Return')).toBe('travel');
  });

  it('has no type for a custom name', () => {
    expect(defaultEntryTypeFor('Line check')).toBeNull();
    expect(defaultEntryTypeFor('')).toBeNull();
  });

  it('labels a type, and treats an unknown or missing one as Other', () => {
    expect(entryTypeLabel('prep')).toBe('Prep');
    expect(entryTypeLabel(undefined)).toBe('Other');
    expect(entryTypeLabel('nonsense')).toBe('Other');
  });

  it('shows a badge for a type unless it is Other or only repeats the name', () => {
    expect(entryTypeBadge('prep', 'Rehearsal')).toBe('Prep');
    expect(entryTypeBadge('travel', 'Drive to venue')).toBe('Travel');
    expect(entryTypeBadge('other', 'Rehearsal')).toBeNull();
    expect(entryTypeBadge(undefined, 'Rehearsal')).toBeNull();
    expect(entryTypeBadge('load_in', 'Load-In')).toBeNull();
    expect(entryTypeBadge('soundcheck', 'Soundcheck')).toBeNull();
    expect(entryTypeBadge('load_out', 'Load out')).toBeNull();
  });
});
