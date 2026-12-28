import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { queryKeys } from '../../lib/queryKeys';
import { getKitOptions } from '../../services/kit.service';
import { moveKitComponent, previewMoveKitComponent, type MovePreview } from '../../services/kitMove.service';
import { loadMoveWarnings } from '../../services/moveWarnings.service';

interface Props {
  open: boolean;
  lineId: string;
  /** What is being moved, as the person sees it ("2 × XLR Cable"). */
  lineLabel: string;
  organizationId: string;
  sourceKitId: string;
  sourceKitName: string;
  onMoved: (action: 'move' | 'merge', destKitId: string) => void;
  onClose: () => void;
}

/** Move a line to another kit (kit editor): choose the kit, see what will happen (it may merge with a line already there), then confirm. */
export default function MoveLineDialog({ open, lineId, lineLabel, organizationId, sourceKitId, sourceKitName, onMoved, onClose }: Props) {
  const kitsQuery = useQuery({
    queryKey: [...queryKeys.kits(organizationId), 'options'],
    queryFn: () => getKitOptions(organizationId),
    enabled: open,
  });
  const [search, setSearch] = useState('');
  const [dest, setDest] = useState<string | null>(null);
  const [preview, setPreview] = useState<MovePreview | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (!open) { setSearch(''); setDest(null); setPreview(null); setWarnings([]); } }, [open]);

  const kits = useMemo(() => (kitsQuery.data ?? []).filter((k) => k.id !== sourceKitId), [kitsQuery.data, sourceKitId]);
  const shown = useMemo(() => kits.filter((k) => k.name.toLowerCase().includes(search.trim().toLowerCase())), [kits, search]);
  const destName = kits.find((k) => k.id === dest)?.name ?? '';

  const choose = async (id: string, name: string) => {
    setDest(id);
    setPreview(null);
    setWarnings([]);
    // Kits on upcoming gigs and packing progress: shown, never a gate.
    void loadMoveWarnings(organizationId, [{ id: sourceKitId, name: sourceKitName }, { id, name }])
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
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Move to kit</DialogTitle>
          <DialogDescription>Choose the kit to move {lineLabel} to.</DialogDescription>
        </DialogHeader>
        {kitsQuery.isError ? (
          <p className="text-sm">Couldn't load kits. Try again.</p>
        ) : (
          <div className="space-y-2">
            <Label htmlFor="move-kit-search">Search kits</Label>
            <Input id="move-kit-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
            <div role="listbox" aria-label="Kits" className="max-h-60 overflow-y-auto rounded-md border">
              {shown.map((k) => (
                <button
                  key={k.id} type="button" role="option" aria-selected={dest === k.id} onClick={() => void choose(k.id, k.name)}
                  className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-accent"
                >
                  <span>{k.name}</span>
                  {dest === k.id && <Check className="h-4 w-4" aria-hidden="true" />}
                </button>
              ))}
            </div>
          </div>
        )}
        {previewText && <p role="status" className="text-sm">{previewText}</p>}
        {warnings.map((w) => <p key={w} className="text-sm text-amber-700">{w}</p>)}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="button" disabled={!dest || !preview || preview.action === 'blocked' || busy} onClick={confirm}>Move</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
