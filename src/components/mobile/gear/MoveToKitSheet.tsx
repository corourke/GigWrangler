import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../../ui/sheet';
import { moveKitComponent, previewMoveKitComponent, type MovePreview } from '../../../services/kitMove.service';
import { loadMoveWarnings } from '../../../services/moveWarnings.service';

interface Props {
  open: boolean;
  lineId: string;
  /** What is being moved, as the person sees it ("2 × XLR Cable"). */
  lineLabel: string;
  organizationId: string;
  sourceKitId: string;
  sourceKitName: string;
  /** The organization's saved kits. */
  kits: readonly { id: string; name: string }[];
  onMoved: (action: 'move' | 'merge', destKitId: string) => void;
  onClose: () => void;
}

/** Move a line to another kit, with a preview of what will happen (it may merge with a line already there). */
export default function MoveToKitSheet({ open, lineId, lineLabel, organizationId, sourceKitId, sourceKitName, kits, onMoved, onClose }: Props) {
  const [dest, setDest] = useState<string | null>(null);
  const [preview, setPreview] = useState<MovePreview | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const destName = kits.find((k) => k.id === dest)?.name ?? '';

  useEffect(() => { if (!open) { setDest(null); setPreview(null); setWarnings([]); } }, [open]);

  const choose = async (id: string) => {
    setDest(id);
    setPreview(null);
    setWarnings([]);
    // Kits on upcoming gigs and packing progress: shown, never a gate.
    void loadMoveWarnings(organizationId, [{ id: sourceKitId, name: sourceKitName }, { id, name: kits.find((k) => k.id === id)?.name ?? 'Kit' }])
      .then((w) => setDest((now) => { if (now === id) setWarnings(w); return now; }));
    try {
      const p = await previewMoveKitComponent(lineId, id);
      setDest((now) => { if (now === id) setPreview(p); return now; });
    } catch (err) {
      toast.error((err as Error).message || 'Could not check the move');
    }
  };

  const confirm = async () => {
    if (!dest) return;
    setBusy(true);
    try {
      const { action } = await moveKitComponent(lineId, dest);
      toast.success(`Moved to ${destName}`);
      onMoved(action, dest);
      onClose();
    } catch (err) {
      toast.error((err as Error).message || 'Could not move it');
    } finally {
      setBusy(false);
    }
  };

  const previewText = !preview ? null
    : preview.action === 'move' ? `Moves ${lineLabel} to ${destName}`
    : preview.action === 'merge'
      ? `Merges with the line already there: ${destName} will hold ${preview.mergedQuantity}${preview.capped ? ' (all this lot has)' : ''}`
      : `Can't move: ${preview.reason}`;

  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <SheetHeader className="p-0">
          <SheetTitle>Move to kit</SheetTitle>
          <SheetDescription>Choose the kit to move {lineLabel} to.</SheetDescription>
        </SheetHeader>
        <div role="listbox" aria-label="Kits" className="max-h-60 overflow-y-auto rounded-md border">
          {kits.filter((k) => k.id !== sourceKitId).map((k) => (
            <button
              key={k.id} type="button" role="option" aria-selected={dest === k.id} onClick={() => void choose(k.id)}
              className="flex min-h-11 w-full items-center justify-between px-3 text-left text-sm hover:bg-accent"
            >
              <span>{k.name}</span>
              {dest === k.id && <Check className="h-4 w-4" aria-hidden="true" />}
            </button>
          ))}
        </div>
        {previewText && <p role="status" className="text-sm">{previewText}</p>}
        {warnings.map((w) => <p key={w} className="text-sm text-amber-700">{w}</p>)}
        <div className="flex gap-2">
          <Button type="button" variant="outline" className="min-h-11 flex-1" onClick={onClose}>Cancel</Button>
          <Button type="button" className="min-h-11 flex-1" disabled={!dest || !preview || preview.action === 'blocked' || busy} onClick={confirm}>Move</Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
