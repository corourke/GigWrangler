import { useEffect, useState } from 'react';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../ui/dialog';
import { adjustCheckout, checkoutRemain, checkoutSummary, type CheckoutSplit } from './exceptionModel';
import { Stepper, type ExceptionDetails } from './ExceptionSheet';
import type { CheckoutSheetState } from './inventoryModel';

interface Props {
  state: CheckoutSheetState | null;
  /** What Remain says: where the pieces that are not taken stay. */
  remainHint: string;
  canMaintenance: boolean;
  /** Admin or Manager, online: the write-off refuses anyone else, and it is not queued. */
  canMissing: boolean;
  /** An Admin or Manager without a connection: Missing waits until they are online. */
  missingNeedsConnection?: boolean;
  onClose: () => void;
  onApply: (split: CheckoutSplit, details: ExceptionDetails) => Promise<void>;
}

/**
 * Exceptions outside Unload: one line taken out in part. Take, Maintenance and Remain add up to the line; Take and Maintenance are
 * totals that start at what is already counted or flagged and cannot go lower, and together cannot pass what is left at home.
 * Remain writes nothing. Apply hands the totals to the screen, which writes only the difference.
 */
export function CheckoutExceptionSheet({ state, remainHint, canMaintenance, canMissing, missingNeedsConnection, onClose, onApply }: Props) {
  const [split, setSplit] = useState<CheckoutSplit>({ take: 0, maintenance: 0, missing: 0 });
  const [details, setDetails] = useState<ExceptionDetails>({ note: '', location: '', expectedBack: '' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (state) { setSplit({ take: state.floorTake, maintenance: state.floorMaintenance, missing: state.floorMissing ?? 0 }); setDetails({ note: '', location: '', expectedBack: '' }); }
  }, [state]);

  const total = state?.total ?? 0;
  const limits = {
    total,
    floorTake: state?.floorTake ?? 0,
    floorMaintenance: state?.floorMaintenance ?? 0,
    floorMissing: state?.floorMissing ?? 0,
    limit: Math.min(total, (state?.floorTake ?? 0) + (state?.floorMaintenance ?? 0) + (state?.floorMissing ?? 0) + (state?.home ?? 0)),
  };
  const remain = checkoutRemain(split, total);
  const changed = split.take !== limits.floorTake || split.maintenance !== limits.floorMaintenance || (split.missing ?? 0) !== limits.floorMissing;
  const change = (field: 'take' | 'maintenance' | 'missing' | 'remain', n: number) => setSplit((s) => adjustCheckout(s, field, n, limits));
  const run = async () => { setBusy(true); try { await onApply(split, details); } finally { setBusy(false); } };

  return (
    <Dialog open={state !== null} onOpenChange={(open) => (!open && !busy ? onClose() : undefined)}>
      <DialogContent className="max-h-[85dvh] grid-rows-[auto_minmax(0,1fr)_auto] gap-3 p-4 sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="pr-8 break-words [overflow-wrap:anywhere]">{`Exceptions: ${state?.name ?? ''}`}</DialogTitle>
        </DialogHeader>
        <div className="min-h-0 space-y-3 overflow-y-auto">
          <p className="text-sm font-medium">{`Line calls for ${total}; ${limits.floorTake} already counted`}</p>
          <div className="space-y-3">
            <Stepper field="Take" hint="goes out now" value={split.take} min={limits.floorTake} max={limits.limit - split.maintenance - (split.missing ?? 0)} onChange={(n) => change('take', n)} />
            {canMissing ? (
              <Stepper field="Missing" hint="written off" value={split.missing ?? 0} min={limits.floorMissing} max={limits.limit - split.take - split.maintenance} onChange={(n) => change('missing', n)} />
            ) : missingNeedsConnection ? (
              <p className="text-xs text-muted-foreground">Missing needs a connection.</p>
            ) : null}
            {canMaintenance ? (
              <Stepper field="Maintenance" hint="goes to repair" value={split.maintenance} min={limits.floorMaintenance} max={limits.limit - split.take - (split.missing ?? 0)} onChange={(n) => change('maintenance', n)} />
            ) : null}
            <Stepper field="Remain" hint={remainHint} value={remain} min={total - limits.limit} max={total - limits.floorTake - limits.floorMaintenance - limits.floorMissing} onChange={(n) => change('remain', n)} />
            {split.maintenance > limits.floorMaintenance && canMaintenance ? (
              <div className="space-y-2">
                <div className="space-y-1">
                  <Label htmlFor="exception-location" className="text-xs">Maintenance location</Label>
                  <Input id="exception-location" value={details.location} onChange={(e) => setDetails((d) => ({ ...d, location: e.target.value }))} placeholder="e.g. Repair Bench" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="exception-expected" className="text-xs">Expected back</Label>
                  <Input id="exception-expected" type="date" value={details.expectedBack} onChange={(e) => setDetails((d) => ({ ...d, expectedBack: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="exception-note" className="text-xs">Note</Label>
                  <Input id="exception-note" value={details.note} onChange={(e) => setDetails((d) => ({ ...d, note: e.target.value }))} />
                </div>
              </div>
            ) : null}
            <p role="status" className="text-sm">{checkoutSummary(split, total)}</p>
          </div>
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" className="h-11" onClick={onClose}>Cancel</Button>
          <Button type="button" className="h-11" disabled={!changed || busy} onClick={() => void run()}>Apply</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
