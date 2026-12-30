import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { queryKeys } from '../../lib/queryKeys';
import { addRecordsToKit, createKit, getKitAssetLines, getKitOptions } from '../../services/kit.service';
import { loadMoveWarnings } from '../../services/moveWarnings.service';

export interface AddToKitRecord {
  id: string;
  /** What the person sees it as ("QSC K12.2 DSL-0101", "XLR Cable (lot of 10)"). */
  label: string;
  isLot: boolean;
  /** Pieces the record has: one for a unit, the lot's quantity for a lot. */
  of: number;
  /** Pieces of it not yet on a kit. */
  unplaced: number;
}

interface Props {
  open: boolean;
  organizationId: string;
  records: AddToKitRecord[];
  onAdded: () => void;
  onClose: () => void;
}

const NEW_KIT = 'new';

/** Add units and lots chosen on Equipment › Items to a kit: an existing one (a lot already there merges) or a new one. */
export default function AddToKitDialog({ open, organizationId, records, onAdded, onClose }: Props) {
  const kitsQuery = useQuery({
    queryKey: [...queryKeys.kits(organizationId), 'options'],
    queryFn: () => getKitOptions(organizationId),
    enabled: open,
  });
  const [search, setSearch] = useState('');
  const [dest, setDest] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [qty, setQty] = useState<Record<string, number>>({});
  const [there, setThere] = useState<{ asset_id: string; quantity: number }[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  // A lot starts at the part not yet in a kit (all of it when it is wholly placed); a unit is one.
  useEffect(() => {
    if (!open) { setSearch(''); setDest(null); setNewName(''); setThere([]); setWarnings([]); return; }
    setQty(Object.fromEntries(records.map((r) => [r.id, r.isLot ? (r.unplaced > 0 ? r.unplaced : r.of) : 1])));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- seeded when it opens
  }, [open]);

  const kits = useMemo(() => kitsQuery.data ?? [], [kitsQuery.data]);
  const shown = useMemo(() => kits.filter((k) => k.name.toLowerCase().includes(search.trim().toLowerCase())), [kits, search]);
  const destName = dest === NEW_KIT ? newName.trim() : kits.find((k) => k.id === dest)?.name ?? '';

  const choose = async (id: string) => {
    setDest(id);
    setThere([]);
    setWarnings([]);
    if (id === NEW_KIT) return;
    const name = kits.find((k) => k.id === id)?.name ?? '';
    // Both are only information: a failed read says nothing.
    void getKitAssetLines(id, records.map((r) => r.id)).then((l) => setDest((now) => { if (now === id) setThere(l); return now; })).catch(() => undefined);
    void loadMoveWarnings(organizationId, [{ id, name }], 'add').then((w) => setDest((now) => { if (now === id) setWarnings(w); return now; }));
  };

  const setQuantity = (r: AddToKitRecord, raw: string) => {
    const n = Math.max(1, Math.min(r.of, Math.floor(Number(raw)) || 1));
    setQty((q) => ({ ...q, [r.id]: n }));
  };

  const notes = records.flatMap((r) => {
    const line = there.find((l) => l.asset_id === r.id);
    if (!line) return [];
    if (!r.isLot) return [`${r.label}: already on ${destName}, left as it is`];
    const sum = Number(line.quantity) + (qty[r.id] ?? 1);
    return [`${r.label}: ${destName} will hold ${Math.min(sum, r.of)}${sum > r.of ? ' (all this lot has)' : ''}`];
  });

  const canAdd = !!dest && (dest !== NEW_KIT || newName.trim().length > 0) && !busy;

  const add = async () => {
    if (!dest) return;
    setBusy(true);
    try {
      let kitId = dest;
      if (dest === NEW_KIT) kitId = (await createKit({ organization_id: organizationId, name: newName.trim(), components: [] })).id;
      await addRecordsToKit(kitId, records.map((r) => ({ asset_id: r.id, quantity: r.isLot ? qty[r.id] ?? 1 : 1 })));
      toast.success(`Added to ${destName}`);
      onAdded();
      onClose();
    } catch (err) {
      toast.error((err as Error).message || 'Could not add them to the kit');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add to kit</DialogTitle>
          <DialogDescription>{records.length === 1 ? 'Add this unit or lot to a kit.' : `Add these ${records.length} units and lots to a kit.`}</DialogDescription>
        </DialogHeader>

        <ul className="max-h-40 space-y-1 overflow-y-auto text-sm">
          {records.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3">
              <span>{r.label}</span>
              {r.isLot ? (
                <Input
                  type="number" min={1} max={r.of} className="h-8 w-20" aria-label={`Quantity of ${r.label}`}
                  value={qty[r.id] ?? ''} onChange={(e) => setQuantity(r, e.target.value)}
                />
              ) : <span className="text-muted-foreground">1</span>}
            </li>
          ))}
        </ul>

        {kitsQuery.isError ? (
          <p className="text-sm">Couldn't load kits. Try again.</p>
        ) : (
          <div className="space-y-2">
            <Label htmlFor="add-kit-search">Search kits</Label>
            <Input id="add-kit-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
            <div role="listbox" aria-label="Kits" className="max-h-48 overflow-y-auto rounded-md border">
              <button
                type="button" role="option" aria-selected={dest === NEW_KIT} onClick={() => void choose(NEW_KIT)}
                className="flex w-full items-center justify-between px-3 py-2 text-left text-sm font-medium text-sky-700 hover:bg-accent"
              >
                <span>New kit…</span>
                {dest === NEW_KIT && <Check className="h-4 w-4" aria-hidden="true" />}
              </button>
              {shown.map((k) => (
                <button
                  key={k.id} type="button" role="option" aria-selected={dest === k.id} onClick={() => void choose(k.id)}
                  className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-accent"
                >
                  <span>{k.name}</span>
                  {dest === k.id && <Check className="h-4 w-4" aria-hidden="true" />}
                </button>
              ))}
            </div>
            {dest === NEW_KIT && (
              <div className="space-y-1">
                <Label htmlFor="add-kit-new-name">New kit name</Label>
                <Input id="add-kit-new-name" value={newName} onChange={(e) => setNewName(e.target.value)} />
              </div>
            )}
          </div>
        )}

        {notes.map((n) => <p key={n} role="status" className="text-sm">{n}</p>)}
        {warnings.map((w) => <p key={w} className="text-sm text-amber-700">{w}</p>)}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="button" disabled={!canAdd} onClick={add}>Add</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
