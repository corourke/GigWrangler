import { useEffect, useMemo, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getGigsForOrganization } from '../../services/gig.service';
import { queryKeys } from '../../lib/queryKeys';
import { readGigNavContext } from '../../utils/listViewState';
import { gigNeighbours, type GigNeighbours, type NavGig } from '../../utils/gigNeighbours';

interface UseGigNeighboursOptions {
  gigId: string;
  userId: string | undefined;
  orgId: string | undefined;
  /** Which screen's cached gig list to share: the desktop list's or the phone's. */
  source: 'desktop' | 'phone';
  /** Waits until the gig itself has loaded, so this never delays it. */
  enabled: boolean;
}

/**
 * Where Previous and Next go from this gig page (#477): the list it was opened from (recorded by
 * the list), else all the organization's gigs by date. The organization's gig list is the one the
 * list screens use (shared and cached, so it is only fetched when it was not just seen).
 */
export function useGigNeighbours({ gigId, userId, orgId, source, enabled }: UseGigNeighboursOptions): GigNeighbours | null {
  const gigs = useQuery({
    queryKey: source === 'phone' ? queryKeys.mobileGigs(orgId ?? '') : queryKeys.gigList(orgId ?? ''),
    queryFn: async () => ((await getGigsForOrganization(orgId as string)) || []) as NavGig[],
    enabled: enabled && !!orgId,
    staleTime: 10 * 60_000,
    networkMode: 'always',
  });
  // The order is read when the page opens; stepping on keeps following the same list.
  const listIds = useMemo(() => (userId && orgId ? readGigNavContext(userId, orgId) : null), [userId, orgId]);
  return useMemo(() => (gigs.data ? gigNeighbours(listIds, gigs.data, gigId) : null), [listIds, gigs.data, gigId]);
}

/** How long to wait after the page settles, and how often to look again while something else is loading. */
const WARMUP_DELAY_MS = 500;
const WARMUP_RETRY_MS = 1000;
const WARMUP_ATTEMPTS = 3;

interface UseGigWarmupOptions {
  neighbours: GigNeighbours | null;
  /** This gig has loaded. */
  ready: boolean;
  /** Loads one gig into the cache. */
  prefetch: (gigId: string) => Promise<unknown>;
}

/**
 * Loads the gig either side in the background so stepping feels instant (#477). Only when stepping
 * through a recorded list, once this gig has loaded and nothing else is loading, and not when
 * offline or on a data-saver connection.
 */
export function useGigWarmup({ neighbours, ready, prefetch }: UseGigWarmupOptions) {
  const queryClient = useQueryClient();
  const prefetchRef = useRef(prefetch);
  prefetchRef.current = prefetch;
  const prevId = neighbours?.mode === 'list' ? neighbours.prev?.id : undefined;
  const nextId = neighbours?.mode === 'list' ? neighbours.next?.id : undefined;

  useEffect(() => {
    if (!ready || (!prevId && !nextId)) return undefined;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    const run = () => {
      if (cancelled) return;
      const connection = (navigator as unknown as { connection?: { saveData?: boolean } }).connection;
      if (navigator.onLine === false || connection?.saveData) return;
      if (queryClient.isFetching() > 0) {
        if (++attempts < WARMUP_ATTEMPTS) timer = setTimeout(run, WARMUP_RETRY_MS);
        return;
      }
      for (const id of [prevId, nextId]) {
        if (id) void prefetchRef.current(id).catch(() => {});
      }
    };
    timer = setTimeout(run, WARMUP_DELAY_MS);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [ready, prevId, nextId, queryClient]);
}
