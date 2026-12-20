import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { format, subYears } from 'date-fns';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import { RadioGroup, RadioGroupItem } from '../ui/radio-group';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { disposePieces, previewDisposeKitChanges, writeOffPieces } from '../../services/writeOff.service';

interface DisposeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  asset: { id: string; manufacturer_model: string; quantity?: number | null };
  /** Called with the id of the record the pieces became (or the record itself). */
  onDone: (recordId: string) => void;
}

type Reason = 'Disposed' | 'Missing';
const pieces = (n: number) => `${n} ${n === 1 ? 'piece' : 'pieces'}`;

/**
 * Dispose of pieces from a lot, or write them off as missing, from the equipment's own page.
 * Disposed: a date (Jan 1 of last year to today), one optional total amount, and the kits that
 * change are listed first. Missing works as a write-off at a gig does, with no kit change.
 */
export default function DisposeDialog({ open, onOpenChange, asset, onDone }: DisposeDialogProps) {
  const held = Math.max(1, Number(asset.quantity ?? 1));
  const today = format(new Date(), 'yyyy-MM-dd');
  const earliest = `${subYears(new Date(), 1).getFullYear()}-01-01`;
  const [reason, setReason] = useState<Reason>('Disposed');
  const [count, setCount] = useState('1');
  const [on, setOn] = useState(today);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');

  const quantity = Number(count);
  const quantityOk = count !== '' && Number.isInteger(quantity) && quantity >= 1 && quantity <= held;
  const amountNum = amount.trim() === '' ? null : Number(amount);
  const amountOk = amountNum === null || (Number.isFinite(amountNum) && amountNum >= 0);
  const dateOk = on >= earliest && on <= today;
  const valid = quantityOk && (reason === 'Missing' || (amountOk && dateOk));

  const kitChanges = useQuery({
    queryKey: ['disposeKitChanges', asset.id, quantity],
    queryFn: () => previewDisposeKitChanges(asset.id, quantity),
    enabled: open && reason === 'Disposed' && quantityOk,
    staleTime: 0,
  });

  const submit = useMutation({
    mutationFn: () => reason === 'Disposed'
      ? disposePieces({ assetId: asset.id, quantity, on, amount: amountNum, note: note.trim() || null })
      : writeOffPieces({ assetId: asset.id, quantity, gigId: null, kitId: null, note: note.trim() || null }),
    onSuccess: (id) => {
      toast.success(reason === 'Disposed' ? `Disposed of ${pieces(quantity)}` : `Written off ${pieces(quantity)} as missing`);
      onOpenChange(false);
      onDone(id);
    },
    onError: (err: Error) => toast.error(err.message || 'Could not save this'),
  });

  const changes = reason === 'Disposed' && quantityOk ? kitChanges.data ?? [] : [];

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!submit.isPending) onOpenChange(o); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{`Dispose of or write off ${asset.manufacturer_model}`}</DialogTitle>
          <DialogDescription>Choose what happened to the pieces, and how many.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <RadioGroup value={reason} onValueChange={(v) => setReason(v as Reason)} className="flex gap-6">
            {(['Disposed', 'Missing'] as const).map((r) => (
              <div key={r} className="flex items-center gap-2">
                <RadioGroupItem value={r} id={`dispose-reason-${r}`} aria-label={r} />
                <Label htmlFor={`dispose-reason-${r}`} className="font-normal cursor-pointer">{r}</Label>
              </div>
            ))}
          </RadioGroup>

          <div className="space-y-1">
            <Label htmlFor="dispose-count">How many</Label>
            <Input id="dispose-count" type="number" min={1} max={held} step={1} value={count}
              disabled={held === 1} onChange={(e) => setCount(e.target.value)} />
            {held > 1 && <p className="text-xs text-muted-foreground">{`The lot holds ${held}.`}</p>}
          </div>

          {reason === 'Disposed' && (
            <>
              <div className="space-y-1">
                <Label htmlFor="dispose-date">Date</Label>
                <Input id="dispose-date" type="date" min={earliest} max={today} value={on} onChange={(e) => setOn(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="dispose-amount">Amount received (optional, one total)</Label>
                <Input id="dispose-amount" type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </div>
            </>
          )}

          <div className="space-y-1">
            <Label htmlFor="dispose-note">Note</Label>
            <Textarea id="dispose-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>

          {changes.length > 0 && (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm">
              <p className="font-medium">These kits will change:</p>
              <ul className="mt-1 list-disc pl-5">
                {changes.map((c) => (
                  <li key={c.kitId}>{c.newQuantity == null ? `${c.kitName}: removed` : `${c.kitName}: ${c.oldQuantity} to ${c.newQuantity}`}</li>
                ))}
              </ul>
              <p className="mt-1 text-xs text-muted-foreground">Undo puts them back.</p>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submit.isPending}>Cancel</Button>
          <Button onClick={() => submit.mutate()} disabled={!valid || submit.isPending}>
            {submit.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {reason === 'Disposed' ? 'Dispose' : 'Write off'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
