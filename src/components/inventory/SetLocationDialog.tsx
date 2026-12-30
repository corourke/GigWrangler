import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { LocationCombobox } from './LocationCombobox';
import { setEquipmentLines, type EquipmentLine } from '../../services/inventoryManagement.service';
import { TRACKING_STATUS_CONFIG } from '../../utils/supabase/constants';
import { plural } from '../../utils/plural';

interface Props {
  open: boolean;
  title: string;
  organizationId: string;
  userId: string;
  /** The lines to set, as they are now: the dialog lists them and changes only these pieces. */
  lines: EquipmentLine[];
  onClose: () => void;
  /** The lines were set: refresh what shows them. */
  onDone: () => void;
}

const where = (status: string | null, location: string | null) =>
  status ? `${status}${location ? ` @ ${location}` : ''}` : 'Not tracked';

/** What a line is called in the list: "4 of 10 XLR Cable", "Amp (#A-1)". */
const lineName = (l: EquipmentLine) =>
  `${l.lot_of && l.lot_of > l.quantity ? `${l.quantity} of ${l.lot_of} ` : l.lot_of ? `${l.quantity} ` : ''}${l.name}${l.tag_number ? ` (#${l.tag_number})` : ''}`;

/**
 * Set the status and location of lines of equipment at their gigs (Equipment tab of a gig; Locations). It lists what will change
 * before anything is written, and writes only those lines at the pieces each has there: a lot's other pieces elsewhere stay.
 */
export default function SetLocationDialog({ open, title, organizationId, userId, lines, onClose, onDone }: Props) {
  const [status, setStatus] = useState('');
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (!open) { setStatus(''); setLocation(''); setNotes(''); } }, [open]);

  const pieces = lines.reduce((n, l) => n + l.quantity, 0);
  const manyGigs = new Set(lines.map((l) => l.gig_id)).size > 1;

  const submit = async () => {
    setBusy(true);
    try {
      const n = await setEquipmentLines({ organizationId, lines, status, location: location || null, notes: notes || null, createdBy: userId });
      toast.success(`Set location for ${plural(n, 'piece')}`);
      onDone();
      onClose();
    } catch (err) {
      toast.error((err as Error).message || 'Could not set the location');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {`Choose a status and where it is. Only the pieces listed change; other pieces of a lot, at other places, stay as they are.`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Status</Label>
            <div role="group" aria-label="Status" className="flex flex-wrap gap-2">
              {Object.entries(TRACKING_STATUS_CONFIG).map(([key, cfg]) => (
                <Button key={key} type="button" size="sm" variant={status === key ? 'default' : 'outline'} aria-pressed={status === key} onClick={() => setStatus(key)}>
                  {cfg.label}
                </Button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Location</Label>
            <LocationCombobox value={location} onChange={setLocation} organizationId={organizationId} placeholder="Enter or select location..." />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="set-location-notes">Notes</Label>
            <Textarea id="set-location-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional notes..." />
          </div>

          <div className="space-y-1">
            <p className="text-sm font-medium">{`${plural(lines.length, 'line')} · ${plural(pieces, 'piece')}`}</p>
            <ul aria-label="What will change" className="max-h-48 divide-y overflow-y-auto rounded-md border text-sm">
              {lines.map((l) => (
                <li key={`${l.gig_id}:${l.kit_id}:${l.asset_id}`} className="px-3 py-1.5">
                  {`${lineName(l)}${l.kit_name && l.kit_name !== l.name ? ` · ${l.kit_name}` : ''}${manyGigs && l.gig_title ? ` · ${l.gig_title}` : ''}: ${where(l.status, l.location)}${status ? ` → ${where(status, location || null)}` : ''}`}
                </li>
              ))}
            </ul>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="button" disabled={!status || busy || lines.length === 0} onClick={submit}>Set location</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
