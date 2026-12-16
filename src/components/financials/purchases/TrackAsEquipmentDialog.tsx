import { useEffect, useState } from 'react';
import { Plus, RefreshCw, Search } from 'lucide-react';
import { Button } from '../../ui/button';
import { Label } from '../../ui/label';
import { cn } from '../../ui/utils';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../ui/dialog';
import { suggestItems } from '../../../utils/unitRowHelpers';
import type { ItemOption } from '../../equipment/form/itemDraft';

interface TrackAsEquipmentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lineName: string;
  lineCategory?: string | null;
  /** "Expense" or "Depreciate": the line's tax treatment, which tracking leaves as it is. */
  taxLabel: string;
  /** The organization's items to choose from. */
  items: ItemOption[];
  busy: boolean;
  /** The item chosen, or null for a new item named after the line. */
  onConfirm: (existing: ItemOption | null) => void;
}

/**
 * "Track as equipment" on a purchase line (#133, #516): put the line's lot under an item we already
 * have, or make a new item. A close match is offered, never chosen for the person.
 */
export default function TrackAsEquipmentDialog({
  open, onOpenChange, lineName, lineCategory, taxLabel, items, busy, onConfirm,
}: TrackAsEquipmentDialogProps) {
  const [mode, setMode] = useState<'new' | 'existing'>('new');
  const [chosenId, setChosenId] = useState('');
  useEffect(() => {
    if (open) { setMode('new'); setChosenId(''); }
  }, [open]);

  const match = suggestItems(items, lineName, lineCategory ?? undefined, 1)[0];
  const chosen = items.find((i) => i.id === chosenId) ?? null;
  const canTrack = !busy && (mode === 'new' || !!chosen);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>Track as equipment?</DialogTitle>
          <DialogDescription>
            Creates an equipment record for this line, so you can tag it and put it in kits. Its tax treatment stays {taxLabel}, and a gig it's linked to keeps it as an expense.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div role="radiogroup" aria-label="Which item" className="grid grid-cols-2 gap-2">
            {([['new', 'A new item', Plus, 'Named after this line'], ['existing', 'An item we already have', Search, 'Choose from your items']] as const).map(([value, label, Icon, help]) => (
              <button key={value} type="button" role="radio" aria-checked={mode === value} onClick={() => setMode(value)}
                className={cn('flex flex-col items-start gap-1 rounded-lg border-2 p-3 text-left',
                  mode === value ? 'border-sky-500 bg-sky-50' : 'border-gray-200 bg-white')}>
                <span className="flex items-center gap-1.5 text-sm font-semibold"><Icon className="h-4 w-4" aria-hidden />{label}</span>
                <span className="text-xs text-gray-600">{help}</span>
              </button>
            ))}
          </div>

          {mode === 'existing' && (
            items.length === 0 ? (
              <p className="text-sm text-muted-foreground">There are no items yet. Track this line as a new item.</p>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="track-item">Item</Label>
                <select id="track-item" value={chosenId} onChange={(e) => setChosenId(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-input-background px-3 text-base md:text-sm">
                  <option value="">Choose an item…</option>
                  {items.map((i) => <option key={i.id} value={i.id}>{`${i.manufacturer_model} · ${i.category}`}</option>)}
                </select>
              </div>
            )
          )}

          {match && mode === 'new' && (
            <p className="flex items-center justify-between gap-2 rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm">
              <span>Looks like an item you already have: <strong>{match.manufacturer_model}</strong> · {match.category}</span>
              <Button type="button" variant="ghost" size="sm" className="shrink-0 text-sky-700"
                onClick={() => { setMode('existing'); setChosenId(match.id); }}>
                Use this item
              </Button>
            </p>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="button" disabled={!canTrack} onClick={() => onConfirm(mode === 'existing' ? chosen : null)}>
            {busy && <RefreshCw className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
            Track it
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
