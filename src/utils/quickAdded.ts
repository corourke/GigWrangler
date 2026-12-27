/** Whether any of the records was added from the phone (Quick Add) and is still waiting for its cost. */
export function hasQuickAdded(records: ReadonlyArray<{ quick_added?: boolean | null }> | null | undefined): boolean {
  return !!records?.some((r) => r.quick_added);
}
