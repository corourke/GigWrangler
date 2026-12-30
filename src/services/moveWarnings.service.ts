import { getKitUpcomingGigs } from './kitGigs.service';
import { kitHasTrackingOnGig } from './gigLooseKit.service';

/**
 * What is worth knowing before a line is moved between kits (phone and desktop): a kit it touches is used on upcoming gigs, and
 * which of those gigs already has packing progress for it. Warnings only: never a gate, so a failed read says nothing.
 */
export async function loadMoveWarnings(
  organizationId: string,
  kits: readonly { id: string; name: string }[],
  /** What is being done to the kit: a line moved to or from it, or records added to it. */
  action: 'move' | 'add' = 'move',
): Promise<string[]> {
  const out: string[] = [];
  for (const kit of kits) {
    try {
      const gigs = await getKitUpcomingGigs(kit.id, organizationId);
      if (gigs.length === 0) continue;
      out.push(gigs.length === 1
        ? `${kit.name} is used on 1 upcoming gig. ${action === 'add' ? 'Adding to it' : 'Moving this'} changes what it packs.`
        : `${kit.name} is used on ${gigs.length} upcoming gigs. ${action === 'add' ? 'Adding to it' : 'Moving this'} changes what they pack.`);
      for (const gig of gigs) {
        try {
          if (await kitHasTrackingOnGig(kit.id, gig.gigId)) out.push(`${gig.title} already has packing progress for ${kit.name}.`);
        } catch (err) {
          console.error('Error checking packing progress:', err);
        }
      }
    } catch (err) {
      console.error('Error checking where the kit is used:', err);
    }
  }
  return out;
}
