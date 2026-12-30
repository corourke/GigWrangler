import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MapPin } from 'lucide-react';
import { Button } from '../ui/button';
import GigSection from './view/GigSection';
import SetLocationDialog from '../inventory/SetLocationDialog';
import { queryKeys, invalidateAfterTrackingChange } from '../../lib/queryKeys';
import { getGigEquipmentLines, type EquipmentLine } from '../../services/inventoryManagement.service';
import { plural } from '../../utils/plural';

interface Props {
  organizationId: string;
  userId: string;
  gigId: string;
  gigTitle: string;
  /** Admins and Managers: setting where equipment is. */
  canEdit: boolean;
}

const NO_LINES: EquipmentLine[] = [];

const where = (l: EquipmentLine) => (l.status ? `${l.status}${l.location ? ` @ ${l.location}` : ''}` : 'Not tracked');

/**
 * The gig's Equipment tab: where its equipment is now, kit by kit, with Set location for a kit or for all of it (E2). It sets
 * the status and location at this gig, as a scan would: equipment never scanned has no location until it is set here.
 */
export default function GigEquipmentLocationSection({ organizationId, userId, gigId, gigTitle, canEdit }: Props) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.gigEquipmentLines(gigId, organizationId),
    queryFn: () => getGigEquipmentLines(organizationId, gigId),
    enabled: canEdit,
    staleTime: 0,
  });
  // The lines to set, and what to call the dialog.
  const [target, setTarget] = useState<{ title: string; lines: EquipmentLine[] } | null>(null);

  const lines = query.data ?? NO_LINES;
  if (!canEdit || lines.length === 0) return null;

  const kits: { id: string; name: string; lines: EquipmentLine[] }[] = [];
  for (const l of lines) {
    const id = l.kit_id ?? `none:${l.name}`;
    let kit = kits.find((k) => k.id === id);
    if (!kit) { kit = { id, name: l.kit_name ?? l.name, lines: [] }; kits.push(kit); }
    kit.lines.push(l);
  }

  return (
    <>
      <GigSection
        title="Equipment locations"
        summary={plural(lines.reduce((n, l) => n + l.quantity, 0), 'piece')}
        actions={
          <Button type="button" variant="outline" size="sm" onClick={() => setTarget({ title: `Set location for all equipment at ${gigTitle}`, lines })}>
            Set location for all
          </Button>
        }
      >
        <ul className="divide-y text-sm">
          {kits.map((kit) => (
            <li key={kit.id} className="py-2">
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-1.5 font-medium"><MapPin className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />{kit.name}</span>
                <Button type="button" variant="ghost" size="sm" aria-label={`Set location for ${kit.name}`} onClick={() => setTarget({ title: `Set location: ${kit.name}`, lines: kit.lines })}>
                  Set location
                </Button>
              </div>
              {!(kit.lines.length === 1 && kit.lines[0].is_container) && (
                <ul className="mt-1 space-y-0.5 pl-5 text-xs text-muted-foreground">
                  {kit.lines.map((l) => (
                    <li key={`${l.asset_id}`}>{`${l.lot_of && l.lot_of > l.quantity ? `${l.quantity} of ${l.lot_of} ` : l.lot_of ? `${l.quantity} × ` : ''}${l.name}: ${where(l)}`}</li>
                  ))}
                </ul>
              )}
              {kit.lines.length === 1 && kit.lines[0].is_container && (
                <p className="mt-1 pl-5 text-xs text-muted-foreground">{where(kit.lines[0])}</p>
              )}
            </li>
          ))}
        </ul>
      </GigSection>
      <SetLocationDialog
        open={!!target}
        title={target?.title ?? ''}
        organizationId={organizationId}
        userId={userId}
        lines={target?.lines ?? NO_LINES}
        onClose={() => setTarget(null)}
        onDone={() => { void invalidateAfterTrackingChange(queryClient, { organizationId }); }}
      />
    </>
  );
}
