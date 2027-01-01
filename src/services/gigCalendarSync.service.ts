import { getSupabase } from './base/dataAccess';

// Asking the server to bring every connected person's Google Calendar in line with a gig: the gig's own event and the events for its
// off-span Prep entries (#513). Kept apart from gig.service so the schedule service can ask too without a circular import.
const SYNC_DEBOUNCE_MS = 30_000;
const pendingSyncTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** Asks for a sync of the gig once it has been quiet for 30 seconds (a burst of edits is one sync). */
export function requestGigCalendarSync(gigId: string): void {
  const existing = pendingSyncTimers.get(gigId);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    pendingSyncTimers.delete(gigId);
    syncGigToAllCalendars(gigId).catch(err =>
      console.error('Debounced sync failed for gig:', gigId, err)
    );
  }, SYNC_DEBOUNCE_MS);
  pendingSyncTimers.set(gigId, timer);
}

async function syncGigToAllCalendars(gigId: string): Promise<void> {
  try {
    const supabase = getSupabase();
    
    // Call the edge function to handle multi-user sync server-side (bypassing RLS)
    const { data, error } = await supabase.functions.invoke(
      'server/integrations/google-calendar/sync-gig-all-users',
      {
        method: 'POST',
        body: { 
          gig_id: gigId,
          origin: window.location.origin
        },
      }
    );

    if (error) {
      console.error('Error triggering server-side gig sync:', error);
    } else {
      console.log('Server-side gig sync triggered successfully:', data);
    }
  } catch (error) {
    console.error('Error in syncGigToAllCalendars:', error);
  }
}

