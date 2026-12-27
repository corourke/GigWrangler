import { Button } from '../../ui/button';
import type { KitUpcomingGig } from '../../../services/kitGigs.service';

interface Props {
  /** The organization's upcoming gigs that use this kit. */
  gigs: readonly KitUpcomingGig[];
  onDuplicateForGig: (gig: KitUpcomingGig) => void;
  disabled?: boolean;
}

/**
 * The live-kit warning (Stage 3): a kit on upcoming gigs changes for all of them when it is edited. Each gig can instead get
 * its own copy ("Duplicate for <gig>"). Says nothing when no upcoming gig uses the kit.
 */
export default function GuardrailBanner({ gigs, onDuplicateForGig, disabled }: Props) {
  if (gigs.length === 0) return null;
  const text = gigs.length === 1
    ? 'Used on 1 upcoming gig. Edits update it.'
    : `Used on ${gigs.length} upcoming gigs. Edits update all of them.`;
  return (
    <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
      <p className="font-medium">{text}</p>
      <div className="mt-2 flex flex-col gap-2">
        {gigs.map((g) => (
          <Button
            key={g.assignmentId}
            type="button"
            variant="outline"
            size="sm"
            className="min-h-11 justify-start whitespace-normal text-left"
            disabled={disabled}
            onClick={() => onDuplicateForGig(g)}
          >
            Duplicate for {g.title}
          </Button>
        ))}
      </div>
    </div>
  );
}
