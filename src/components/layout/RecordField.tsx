import type { ReactNode } from 'react';

/**
 * A label over a value, on every equipment record page (item, unit/lot, kit): the descriptive card shows every field, an empty one
 * as a dash. A zero is a value.
 */
export function RecordField({ label, children }: { label: string; children?: ReactNode }) {
  const empty = children == null || children === false || children === '';
  return (
    <div>
      <div className="text-xs font-medium uppercase tracking-wider text-gray-500">{label}</div>
      <div className="mt-0.5 text-sm font-medium text-gray-900">{empty ? <span className="font-normal text-muted-foreground">—</span> : children}</div>
    </div>
  );
}
