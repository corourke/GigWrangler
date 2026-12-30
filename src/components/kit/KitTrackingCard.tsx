import { useQuery } from '@tanstack/react-query';
import { TrackingStatusBadge } from '../inventory/TrackingStatusBadge';
import { queryKeys } from '../../lib/queryKeys';
import { getKitTrackingDetail } from '../../services/inventoryManagement.service';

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
  if (!d) return null;

  return (
    <div>
      <h3 className="text-sm font-medium text-gray-900 mb-1">Tracking</h3>
      <div data-testid="kit-tracking-now" className="flex flex-wrap items-center gap-2 text-sm">
        {d.status ? (
          <>
            <TrackingStatusBadge status={d.status} />
            {d.location && <span>{d.location}</span>}
            {d.gigTitle && <span>{`at ${d.gigTitle}`}</span>}
          </>
        ) : (
          <span className="text-gray-600">Not tracked yet</span>
        )}
      </div>
    </div>
  );
}
