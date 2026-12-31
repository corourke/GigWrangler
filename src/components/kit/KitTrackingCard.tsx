import { useQuery } from '@tanstack/react-query';
import { TrackingStatusBadge } from '../inventory/TrackingStatusBadge';
import { queryKeys } from '../../lib/queryKeys';
import { getKitTrackingDetail } from '../../services/inventoryManagement.service';
import { getKitPackingAtGig } from '../../services/kitPacking.service';
import { kitStatusDisplay } from '../../utils/packingSummary';

interface Props {
  organizationId: string;
  kitId: string;
  isContainer: boolean;
}

/**
 * The kit page's Tracking (E4): one line of where the kit is now (status, place, and the gig it is at), or "Not tracked yet".
 * Read-only: the same rows the phone writes and Locations shows.
 */
export default function KitTrackingCard({ organizationId, kitId, isContainer }: Props) {
  const detail = useQuery({
    queryKey: queryKeys.kitTracking(kitId, organizationId),
    queryFn: () => getKitTrackingDetail(organizationId, kitId, isContainer),
    staleTime: 0,
  });
  if (detail.isError) console.error('Could not read the kit’s tracking:', detail.error);
  const d = detail.data;
  // A kit out at a gig says what the kit list says: its pieces' lead status and "N of M", counted by that gig's packing list.
  // The gig of the newest row counts even when that row says the kit came home: one returned piece is not the kit home.
  const packingGig = d?.rowGigId ?? d?.gigId ?? null;
  const packing = useQuery({
    queryKey: ['kit-packing-at-gig', organizationId, packingGig, kitId],
    queryFn: () => getKitPackingAtGig(organizationId, packingGig!, kitId),
    enabled: !!packingGig && !isContainer,
    staleTime: 0,
  });
  if (!d) return null;
  // No status until the count is known, so the newest scan's status never flashes before the pieces' lead replaces it.
  const counting = !!packingGig && !isContainer && packing.isPending;
  const shown = kitStatusDisplay(d.status, isContainer ? undefined : packing.data);
  const gigTitle = shown?.count !== null && shown?.count !== undefined ? d.gigTitle ?? d.rowGigTitle : d.gigTitle;

  return (
    <div>
      <h3 className="text-sm font-medium text-gray-900 mb-1">Tracking</h3>
      <div data-testid="kit-tracking-now" className="flex flex-wrap items-center gap-2 text-sm">
        {counting ? (
          <span className="text-muted-foreground" aria-label="Loading status">…</span>
        ) : shown ? (
          <>
            <TrackingStatusBadge status={shown.status} />
            {shown.count !== null && <span className="text-muted-foreground">{`${shown.count} of ${shown.total}`}</span>}
            {d.location && <span>{d.location}</span>}
            {gigTitle && <span>{`at ${gigTitle}`}</span>}
          </>
        ) : (
          <span className="text-gray-600">Not tracked yet</span>
        )}
      </div>
    </div>
  );
}
