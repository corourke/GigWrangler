import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '../ui/button';
import { cn } from '../ui/utils';
import type { GigNeighbours } from '../../utils/gigNeighbours';

interface GigStepperProps {
  neighbours: GigNeighbours | null;
  /** Called with the id of the gig to move to. */
  onStep: (gigId: string) => void;
  /** Both buttons off, e.g. while editing on the phone. */
  disabled?: boolean;
  /** Why they are off, shown as the tooltip. */
  disabledReason?: string;
  compact?: boolean;
}

/** Previous / Next between gigs (#477), with where this one is when stepping through a list. */
export function GigStepper({ neighbours, onStep, disabled = false, disabledReason, compact = false }: GigStepperProps) {
  if (!neighbours) return null;
  const { prev, next, position } = neighbours;
  const size = compact ? 'h-8 w-8' : '';
  const tooltip = (label: string, target: { title: string } | null) =>
    disabled ? disabledReason : target ? `${label}: ${target.title}` : undefined;
  return (
    <div className="flex items-center gap-1 shrink-0" role="group" aria-label="Move between gigs">
      <Button
        type="button"
        variant="outline"
        size="icon"
        className={size}
        aria-label="Previous gig"
        title={tooltip('Previous gig', prev)}
        disabled={disabled || !prev}
        onClick={() => prev && onStep(prev.id)}
      >
        <ChevronLeft className="w-4 h-4" />
      </Button>
      {position && (
        <span aria-live="polite" className={cn('text-xs tabular-nums text-muted-foreground text-center', compact ? 'min-w-[3.5rem]' : 'min-w-[4.5rem]')}>
          {position.index} of {position.total}
        </span>
      )}
      <Button
        type="button"
        variant="outline"
        size="icon"
        className={size}
        aria-label="Next gig"
        title={tooltip('Next gig', next)}
        disabled={disabled || !next}
        onClick={() => next && onStep(next.id)}
      >
        <ChevronRight className="w-4 h-4" />
      </Button>
    </div>
  );
}
