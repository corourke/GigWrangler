/**
 * A schedule entry's type (#503): the type alone decides whether the entry stretches the gig's
 * start and end (Prep never does). The entry's name stays free text.
 */
export const SCHEDULE_ENTRY_TYPES = [
  { value: 'prep', label: 'Prep' },
  { value: 'travel', label: 'Travel' },
  { value: 'load_in', label: 'Load-in' },
  { value: 'soundcheck', label: 'Soundcheck' },
  { value: 'show', label: 'Show' },
  { value: 'load_out', label: 'Load-out' },
  { value: 'other', label: 'Other' },
] as const;

export type ScheduleEntryType = (typeof SCHEDULE_ENTRY_TYPES)[number]['value'];

export const DEFAULT_ENTRY_TYPE: ScheduleEntryType = 'other';

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The type a stock item name implies (Load-In, Act Arrival, Soundcheck, Doors, Set, Load-Out, Return), or null for a custom name. */
const STOCK: Record<string, ScheduleEntryType> = {
  loadin: 'load_in', actarrival: 'travel', soundcheck: 'soundcheck', doors: 'other', set: 'show', loadout: 'load_out', return: 'travel',
};
export function defaultEntryTypeFor(name: string): ScheduleEntryType | null {
  return STOCK[norm(name)] ?? null;
}

export function isEntryType(value: unknown): value is ScheduleEntryType {
  return SCHEDULE_ENTRY_TYPES.some((t) => t.value === value);
}

export function entryTypeLabel(type: string | null | undefined): string {
  return SCHEDULE_ENTRY_TYPES.find((t) => t.value === type)?.label ?? 'Other';
}

/** The small label shown next to an entry's name: none for Other, or when it only repeats the name. */
export function entryTypeBadge(type: string | null | undefined, name: string): string | null {
  if (!isEntryType(type) || type === 'other') return null;
  const label = entryTypeLabel(type);
  return norm(label) === norm(name) ? null : label;
}
