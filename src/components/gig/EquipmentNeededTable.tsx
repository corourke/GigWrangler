import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { queryKeys } from '../../lib/queryKeys';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import { getEquipmentNeeded } from '../../services/conflictDetection.service';
import type { ItemNeedRow } from '../../utils/equipmentNeeds';
import { formatGigDay } from '../../utils/dateUtils';

interface EquipmentNeededTableProps {
  gigId: string;
  gigStart: string;
  /** The gig's all_day (A12). */
  gigAllDay?: boolean;
  gigEnd: string;
  gigTimezone?: string;
  /** The viewing organization: only its kits count. */
  organizationId: string;
}

function Status({ row }: { row: ItemNeedRow }) {
  if (row.status === 'short') return <span className="font-medium text-red-700">{row.short} short</span>;
  if (row.status === 'none-spare') {
    return (
      <span className="text-amber-700">
        {row.inContainers ? `none spare · ${row.inContainers} are in container kits` : 'none spare'}
      </span>
    );
  }
  return <span className="text-green-700">Enough</span>;
}

/** A row that needs attention: short, none spare, or a kit asking a lot for more than it holds. */
const flagged = (row: ItemNeedRow) => row.status === 'short' || row.status === 'none-spare' || !!row.lotShortfalls?.length;

/**
 * "Availability check for {day}" (#184, mockup screen 10; quieter in #492): units per item, for
 * this gig and the gigs that overlap it, against what's free. Specific units
 * and "any" lines both count; container contents travel in their container.
 * When nothing is wrong it is one line; otherwise only the rows that need attention,
 * with Show all for the rest.
 */
export default function EquipmentNeededTable({ gigId, gigStart, gigEnd, gigTimezone, gigAllDay, organizationId }: EquipmentNeededTableProps) {
  // A10: keyed by the gig, its times and the organization, and refreshed after the gig's kits save
  // (invalidateAfterGigKitsChange); the last counts stay on
  // screen while new ones load (as before).
  const when = { start: gigStart, end: gigEnd, timezone: gigTimezone, allDay: !!gigAllDay };
  const query = useQuery({
    queryKey: queryKeys.gigEquipmentNeeded(gigId, organizationId, when),
    queryFn: () => getEquipmentNeeded(gigId, gigStart, gigEnd, gigTimezone, organizationId, gigAllDay),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
  // Which gig's full table is open: another gig opens collapsed again.
  const [expandedFor, setExpandedFor] = useState<string | null>(null);
  const expanded = expandedFor === gigId;
  const result = query.isError ? null : query.data ?? null;
  const failed = query.isError;

  if (failed) return <p className="text-xs text-gray-500">Couldn't load equipment counts.</p>;
  if (!result || result.rows.length === 0) return null;
  const others = result.overlapping;
  const needAttention = result.rows.filter(flagged);
  const allClear = needAttention.length === 0;
  const shown = expanded || allClear ? result.rows : needAttention;
  const showTable = !allClear || expanded;
  const clearLine = others
    ? `${others} other ${others === 1 ? 'gig overlaps' : 'gigs overlap'} this one; all gear is still covered.`
    : 'No other gigs overlap this one; all gear is covered.';

  return (
    <section aria-labelledby="equipment-needed" className="space-y-2">
      <div>
        <h3 id="equipment-needed" className="text-sm font-semibold text-gray-900">Availability check for {formatGigDay(gigStart, gigTimezone, gigAllDay)}</h3>
        <p className="text-xs text-gray-500">
          This counts gear shared across overlapping gigs against what you own. The packing list below is what goes on the truck.
        </p>
      </div>
      {allClear && <p className="text-sm text-green-700">{clearLine}</p>}
      {!allClear && (
        <>
          <p className="text-xs text-gray-500">
            {others ? `this gig and the ${others} that ${others === 1 ? 'overlaps' : 'overlap'} it` : 'no other gig overlaps this one'}
          </p>
          {!expanded && (
            <p className="text-xs text-gray-500">Showing the {needAttention.length} of {result.rows.length} items that are short or have none spare.</p>
          )}
        </>
      )}
      {showTable && (
      <div className="border rounded-lg overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Item</TableHead>
              <TableHead className="text-right">This gig</TableHead>
              <TableHead className="text-right">Overlapping</TableHead>
              <TableHead className="text-right">Needed</TableHead>
              <TableHead className="text-right">Owned</TableHead>
              <TableHead className="text-right">In maintenance</TableHead>
              <TableHead className="text-right">Free</TableHead>
              <TableHead><span className="sr-only">Status</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((row) => (
              <TableRow key={row.itemId}>
                <TableCell>{row.name}</TableCell>
                <TableCell className="text-right">{row.thisGig}</TableCell>
                <TableCell className="text-right">{row.overlapping}</TableCell>
                <TableCell className="text-right">{row.needed}</TableCell>
                <TableCell className="text-right">{row.owned}</TableCell>
                <TableCell className="text-right">{row.inMaintenance}</TableCell>
                <TableCell className="text-right">{row.free}</TableCell>
                <TableCell className="text-xs">
                  {' '}<Status row={row} />
                  {/* A kit asking a lot for more than it holds (#242). */}
                  {row.lotShortfalls?.map((l, i) => (
                    <div key={i} className="text-amber-700">{l.has > 0 ? `asks for ${l.asked}, lot has ${l.has}` : `asks for ${l.asked}, lot is missing`}</div>
                  ))}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      )}
      {others > 0 && allClear && !expanded && (
        <button type="button" className="text-xs font-medium text-sky-700 underline" aria-expanded={false} onClick={() => setExpandedFor(gigId)}>Show all</button>
      )}
      {!allClear && (
        <button type="button" className="text-xs font-medium text-sky-700 underline" aria-expanded={expanded} onClick={() => setExpandedFor(expanded ? null : gigId)}>
          {expanded ? 'Show fewer' : 'Show all'}
        </button>
      )}
      {expanded && allClear && (
        <button type="button" className="text-xs font-medium text-sky-700 underline" aria-expanded onClick={() => setExpandedFor(null)}>Show fewer</button>
      )}
      {showTable && (
      <p className="text-xs text-gray-500">
        Counts units per item, whichever kits ask for them. A specific unit also conflicts if the same unit is booked twice.
        Pieces inside a container kit travel in it, and are never free for other kits.
      </p>
      )}
    </section>
  );
}
