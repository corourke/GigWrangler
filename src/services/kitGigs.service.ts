import { getCurrentUser, getSupabase } from './base/dataAccess';
import { handleApiError } from '../utils/api-error-utils';
import { duplicateKit } from './kit.service';

// Stage 3 part 2: how a saved kit is used on upcoming gigs (the live-kit banner), and "Duplicate for [Gig]".

export interface KitUpcomingGig {
  assignmentId: string;
  gigId: string;
  title: string;
  start: string;
  end: string;
}

/**
 * The organization's upcoming gigs that use the kit: this organization's assignments only, on gigs that end today or later
 * and are not Cancelled. (A gig's hidden loose-items kit is never opened here, so it can't be counted.)
 */
export async function getKitUpcomingGigs(kitId: string, organizationId: string, now: Date = new Date()): Promise<KitUpcomingGig[]> {
  try {
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    // includes gig-loose kits: a saved kit opened by id; the hidden kit has no kit page, so it is never asked about
    const { data, error } = await (getSupabase().from('gig_kit_assignments') as any)
      .select('id, gig_id, gig:gigs!inner(id, title, start, end, status)')
      .eq('kit_id', kitId)
      .eq('organization_id', organizationId)
      .neq('gig.status', 'Cancelled')
      .gte('gig.end', startOfToday.toISOString());
    if (error) throw error;
    return ((data ?? []) as any[]).map((r) => ({
      assignmentId: r.id, gigId: r.gig_id, title: r.gig?.title ?? '', start: r.gig?.start, end: r.gig?.end,
    })).sort((a, b) => String(a.start).localeCompare(String(b.start)));
  } catch (err) {
    return handleApiError(err, 'check where the kit is used');
  }
}

/**
 * Copies the kit as "<Kit> (<gig title>)", puts the copy on that gig, and only then takes the original off it, so the gig
 * never has no kit. Other gigs and the original kit are untouched. If the copy can't be put on the gig it is removed again.
 */
export async function duplicateKitForGig(params: {
  kitId: string; kitName: string; gigId: string; gigTitle: string; organizationId: string;
}): Promise<{ id: string; name: string }> {
  const { kitId, kitName, gigId, gigTitle, organizationId } = params;
  const user = await getCurrentUser();
  const supabase = getSupabase() as any;
  const copy = await duplicateKit(kitId, `${kitName} (${gigTitle})`);
  try {
    // includes gig-loose kits: the assignment of this saved kit on that gig
    const old = await supabase.from('gig_kit_assignments').select('id, notes')
      .eq('gig_id', gigId).eq('kit_id', kitId).eq('organization_id', organizationId).maybeSingle();
    if (old.error) throw old.error;
    const added = await supabase.from('gig_kit_assignments')
      .insert({ gig_id: gigId, kit_id: copy.id, organization_id: organizationId, notes: old.data?.notes ?? null, assigned_by: user.id })
      .select('id').single();
    if (added.error) throw added.error;
    if (old.data?.id) {
      const removed = await supabase.from('gig_kit_assignments').delete().eq('id', old.data.id);
      if (removed.error) {
        throw new Error(`The copy was added to the gig, but the original kit could not be taken off it: ${removed.error.message}`);
      }
    }
  } catch (err: any) {
    // The gig still has the original. Only an unused copy is removed.
    const stillUnused = !String(err?.message ?? '').startsWith('The copy was added');
    if (stillUnused) await supabase.from('kits').delete().eq('id', copy.id);
    return handleApiError(err, 'copy the kit for the gig');
  }
  return copy;
}
