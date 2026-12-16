import { format } from 'date-fns';
import { AlertTriangle, Users, MapPin, Music, Package } from 'lucide-react';
import { Alert, AlertTitle, AlertDescription } from './ui/alert';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card } from './ui/card';
import type { Conflict, ItemShort } from '../services/conflictDetection.service';
import { formatDateDisplay } from '../utils/dateUtils';

const formatGigDate = (iso: string) => {
  try {
    return format(new Date(iso), 'EEE MMM d, h:mm a');
  } catch {
    return iso;
  }
};

/** "4 (Club Lighting Package × 4)": how many a gig asks for, and from which kits. */
const askedFor = (need: ItemShort['this_gig']) =>
  `${need.total} (${need.kits.map((k) => `${k.kit_name} × ${k.quantity}`).join(', ')})`;

/** Every gig adding to the peak: "This gig: 2 (…) · A: 2 (…) · B: 2 (…)". */
const contributors = (i: ItemShort) =>
  [`This gig: ${askedFor(i.this_gig)}`, ...i.others.map((o) => `${o.gig_title}: ${askedFor(o.need)}`)].join(' · ');

const formatTime = (iso: string) => {
  try { return format(new Date(iso), 'h:mm a'); } catch { return iso; }
};
const formatWindow = (w: { start: string; end: string }) => {
  const sameDay = formatGigDate(w.start).slice(0, 10) === formatGigDate(w.end).slice(0, 10);
  return `${formatGigDate(w.start)} – ${sameDay ? formatTime(w.end) : formatGigDate(w.end)}`;
};

/** The sentence that says a clash is through a Prep window, and whose (#503); null for a clash on the gigs' own days. */
const prepNote = (conflict: Conflict): string | null => {
  const p = conflict.prep;
  if (!p) return null;
  // `other_gig` is the gig the entry is for; `this_gig` the gig it clashes with (the checked gig, or details.other_gig_title in the list).
  const counterpart = conflict.details.other_gig_title ? `${conflict.details.other_gig_title}'s` : "this gig's";
  if (p.this_gig && p.other_gig) {
    return `Clash between Prep times: ${counterpart} (${formatWindow(p.this_gig)}) and ${conflict.gig_title}'s (${formatWindow(p.other_gig)}).`;
  }
  if (p.other_gig) return `Clash in ${conflict.gig_title}'s Prep time (${formatWindow(p.other_gig)}).`;
  if (p.this_gig) return `Clash in ${counterpart} Prep time (${formatWindow(p.this_gig)}).`;
  return null;
};

interface ConflictWarningProps {
  conflicts: Conflict[];
  showAsCard?: boolean;
  onViewGig?: (gigId: string) => void;
}

export function ConflictWarning({
  conflicts,
  showAsCard = false,
  onViewGig,
}: ConflictWarningProps) {
  if (conflicts.length === 0) return null;

  // Venue and Act participant conflicts share the 'venue' type; the role tells them apart.
  const isActConflict = (conflict: Conflict) => conflict.type === 'venue' && conflict.details.role === 'Act';

  const getConflictLabel = (conflict: Conflict) =>
    isActConflict(conflict) ? 'Act' : conflict.type.charAt(0).toUpperCase() + conflict.type.slice(1);

  const getConflictIcon = (conflict: Conflict) => {
    switch (conflict.type) {
      case 'staff':
        return <Users className="h-4 w-4" />;
      case 'venue':
        return isActConflict(conflict) ? <Music className="h-4 w-4" /> : <MapPin className="h-4 w-4" />;
      case 'equipment':
        return <Package className="h-4 w-4" />;
      default:
        return <AlertTriangle className="h-4 w-4" />;
    }
  };

  const getConflictColor = (type: Conflict['type']) => {
    switch (type) {
      case 'staff':
        return 'text-orange-600 bg-orange-50 border-orange-200';
      case 'venue':
        return 'text-red-600 bg-red-50 border-red-200';
      case 'equipment':
        return 'text-yellow-600 bg-yellow-50 border-yellow-200';
      default:
        return 'text-gray-600 bg-gray-50 border-gray-200';
    }
  };

  const formatConflictDetails = (conflict: Conflict) => {
    switch (conflict.type) {
      case 'staff':
        const staffNames = conflict.details.conflicting_staff?.map((s: any) => s.name).join(', ') || '';
        return `Staff conflict with: ${staffNames}`;
      case 'venue':
        if (isActConflict(conflict)) return `Act conflict with: ${conflict.details.venue_name || 'Unknown act'}`;
        return `Venue conflict at: ${conflict.details.venue_name || 'Unknown venue'}`;
      case 'equipment': {
        const parts: string[] = [];
        const short: ItemShort[] = conflict.details.items_short ?? [];
        if (short.length) {
          parts.push(`Not enough equipment: ${short.map((i) => `${i.item_name} (${i.needed} needed, ${i.available} available)`).join('; ')}`);
        }
        const kits = (conflict.details.conflicting_kits ?? []).filter((k: any) => k.shared_assets?.length || !short.length);
        // Never "Equipment conflict with kits:" with nothing after it.
        if (kits.length) {
          const kitNames = kits
            .map((k: any) => (k.shared_assets?.length ? `${k.kit_name} (${k.shared_assets.join(', ')})` : k.kit_name))
            .join('; ');
          parts.push(`Equipment conflict with kits: ${kitNames}`);
        }
        return parts.join('. ') || 'Equipment conflict';
      }
      default:
        return 'Unknown conflict type';
    }
  };

  const ConflictItem = ({ conflict }: { conflict: Conflict }) => (
    <div className="flex items-start gap-3 p-3 rounded-lg border bg-white">
      <div className={`p-1 rounded ${getConflictColor(conflict.type)}`}>
        {getConflictIcon(conflict)}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1">
          <Badge variant="outline" className={getConflictColor(conflict.type)}>
            {getConflictLabel(conflict)} Conflict
          </Badge>
          {conflict.prep && <Badge variant="outline" className="border-sky-300 bg-sky-50 text-sky-800">Prep</Badge>}
          <span className="text-sm font-medium text-gray-900 truncate">
            {conflict.gig_title}
            {conflict.start ? ` (${formatGigDate(conflict.start)})` : ''}
          </span>
        </div>
        {conflict.type === 'equipment' && conflict.details.items_short?.length ? (
          <div className="mb-2 space-y-1.5">
            {(conflict.details.items_short as ItemShort[]).map((i) => (
              <div key={i.item_id}>
                <p className="text-sm text-gray-700">
                  <strong>{i.item_name}</strong>: {i.needed} needed on {formatDateDisplay(i.peak_at, i.timezone)}, {i.available} available.{' '}
                  <strong className="text-red-700">{i.short} short.</strong>
                </p>
                <p className="text-xs text-gray-500">{contributors(i)}</p>
              </div>
            ))}
            {conflict.details.conflicting_kits?.some((k: any) => k.shared_assets?.length) && (
              <p className="text-sm text-gray-600">
                {`Equipment conflict with kits: ${conflict.details.conflicting_kits
                  .filter((k: any) => k.shared_assets?.length)
                  .map((k: any) => `${k.kit_name} (${k.shared_assets.join(', ')})`).join('; ')}`}
              </p>
            )}
          </div>
        ) : (
          <p className="text-sm text-gray-600 mb-2">
            {formatConflictDetails(conflict)}
          </p>
        )}
        {prepNote(conflict) && <p className="text-xs text-gray-500 mb-2">{prepNote(conflict)}</p>}
        <div className="flex items-center gap-2">
          {onViewGig && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => onViewGig(conflict.gig_id)}
            >
              View Gig
            </Button>
          )}

        </div>
      </div>
    </div>
  );

  if (showAsCard) {
    return (
      <Card className="p-4 border-orange-200 bg-orange-50/50">
        <div className="flex items-center gap-2 mb-3">
          <AlertTriangle className="h-5 w-5 text-orange-600" />
          <h3 className="text-sm font-semibold text-orange-800 uppercase tracking-wider">
            Conflicts Detected ({conflicts.length})
          </h3>
        </div>
        <div className="space-y-3">
          {conflicts.map((conflict, index) => (
            <ConflictItem key={`${conflict.type}-${conflict.gig_id}-${index}`} conflict={conflict} />
          ))}
        </div>
      </Card>
    );
  }

  return (
    <Alert variant="destructive" className="border-orange-200 bg-orange-50">
      <AlertTriangle className="h-4 w-4" />
      <AlertTitle className="text-orange-800">
        {conflicts.length} Conflict{conflicts.length > 1 ? 's' : ''} Detected
      </AlertTitle>
      <AlertDescription className="text-orange-700">
        <div className="space-y-2 mt-2">
          {conflicts.map((conflict, index) => (
            <div key={`${conflict.type}-${conflict.gig_id}-${index}`} className="flex items-center gap-2">
              {getConflictIcon(conflict)}
              <span className="text-sm">
                <strong>{conflict.gig_title}</strong>
                {conflict.start ? ` (${formatGigDate(conflict.start)})` : ''} - {formatConflictDetails(conflict)}
                {prepNote(conflict) && ` · Prep: ${(prepNote(conflict) as string).replace(/^Clash/, 'clash')}`}
              </span>
              {onViewGig && (
                <Button
                  variant="outline"
                  size="sm"
                  className="ml-auto h-6 text-xs"
                  onClick={() => onViewGig(conflict.gig_id)}
                >
                  View
                </Button>
              )}
            </div>
          ))}
        </div>
      </AlertDescription>
    </Alert>
  );
}