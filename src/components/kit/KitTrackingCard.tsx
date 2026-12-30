import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import { Card } from '../ui/card';
import { Button } from '../ui/button';
import { TrackingStatusBadge } from '../inventory/TrackingStatusBadge';
import { queryKeys } from '../../lib/queryKeys';
import { getKitTrackingDetail } from '../../services/inventoryManagement.service';
import { getKitUpcomingGigs } from '../../services/kitGigs.service';

interface Props {
  organizationId: string;
  kitId: string;
  isContainer: boolean;
  /** The kit's own units and lots (flattened through nested kits), as the page shows them. */
  assets: { id: string; label: string }[];
}

const HISTORY_SHOWN = 10;

const when = (iso: string | null) => {
  if (!iso) return '';
  try { return format(new Date(iso), 'MMM d, h:mm a'); } catch { return iso; }
};

/**
 * The kit page's Tracking card (E4): where the kit is now and at which gig, where each of its units and lots is, how it stands for
 * its upcoming gigs, and its history. Read-only: the same rows the phone writes and Locations shows.
 */
export default function KitTrackingCard({ organizationId, kitId, isContainer, assets }: Props) {
  const assetIds = assets.map((a) => a.id);
  const detail = useQuery({
    queryKey: [...queryKeys.kitTracking(kitId, organizationId), assetIds.join(',')],
    queryFn: () => getKitTrackingDetail(organizationId, kitId, assetIds, isContainer),
    staleTime: 0,
  });
  const gigs = useQuery({
    queryKey: queryKeys.kitUpcomingGigs(kitId, organizationId),
    queryFn: () => getKitUpcomingGigs(kitId, organizationId),
    staleTime: 0,
  });
  const [showAll, setShowAll] = useState(false);

  if (detail.isError) {
    return <Card className="p-6 mb-6"><h3 className="text-gray-900 mb-1">Tracking</h3><p className="text-sm text-gray-600">Couldn't load tracking.</p></Card>;
  }
  const d = detail.data;
  if (!d) return null;

  const labelOf = new Map(assets.map((a) => [a.id, a.label]));
  const history = showAll ? d.history : d.history.slice(0, HISTORY_SHOWN);

  return (
    <Card className="p-6 mb-6">
      <h3 className="text-gray-900 mb-3">Tracking</h3>

      <div data-testid="kit-tracking-now" className="flex flex-wrap items-center gap-2 text-sm">
        {d.summary.status ? (
          <>
            <TrackingStatusBadge status={d.summary.status} />
            {d.summary.location && <span>{d.summary.location}</span>}
            {d.summary.gigTitle && <span>{`at ${d.summary.gigTitle}`}</span>}
            {d.summary.lastScannedAt && <span className="text-gray-500">{`Last scanned ${when(d.summary.lastScannedAt)}`}</span>}
          </>
        ) : (
          <span className="text-gray-600">Not tracked yet</span>
        )}
      </div>

      {!isContainer && assets.length > 0 && (
        <div className="mt-5">
          <table aria-label="Where its pieces are" className="w-full text-sm">
            <caption className="mb-1 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">Where its pieces are</caption>
            <tbody>
              {d.pieces.map((p) => (
                <tr key={p.asset_id} className="border-b last:border-0">
                  <td className="py-1.5 pr-3">{labelOf.get(p.asset_id) ?? 'Item'}</td>
                  <td className="py-1.5 pr-3">{p.status ? <TrackingStatusBadge status={p.status} /> : <span className="text-gray-500">Not tracked</span>}</td>
                  <td className="py-1.5 pr-3">{p.location ?? ''}</td>
                  <td className="py-1.5 pr-3 text-gray-600">{p.gigTitle ?? ''}</td>
                  <td className="py-1.5 text-xs text-amber-700">{p.status && !p.withKit ? 'Not with the kit' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {(gigs.data ?? []).length > 0 && (
        <div className="mt-5">
          <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Gigs</h4>
          <ul aria-label="Gigs using this kit" className="space-y-1 text-sm">
            {(gigs.data ?? []).map((g) => {
              const at = d.byGig.get(g.gigId);
              return (
                <li key={g.assignmentId} className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{g.title}</span>
                  <span className="text-gray-500">{g.start ? format(new Date(g.start), 'MMM d, yyyy') : ''}</span>
                  <span className="text-gray-700">{at ? `${at.status}${at.location ? ` @ ${at.location}` : ''}` : 'Not scanned for this gig'}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {d.history.length > 0 && (
        <div className="mt-5">
          <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">History</h4>
          <ul aria-label="History" className="divide-y text-sm">
            {history.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1.5">
                <span className="text-gray-500">{when(h.scanned_at)}</span>
                <span className="font-medium">{h.what}{h.quantity > 1 ? ` × ${h.quantity}` : ''}</span>
                <span>{`${h.status}${h.location ? ` @ ${h.location}` : ''}`}</span>
                {h.gigTitle && <span className="text-gray-600">{h.gigTitle}</span>}
                {h.scannedBy && <span className="text-gray-500">{h.scannedBy}</span>}
                {h.notes && <span className="text-gray-500">{h.notes}</span>}
              </li>
            ))}
          </ul>
          {d.history.length > HISTORY_SHOWN && !showAll && (
            <Button type="button" variant="ghost" size="sm" className="mt-1" onClick={() => setShowAll(true)}>{`Show all ${d.history.length}`}</Button>
          )}
        </div>
      )}
    </Card>
  );
}
