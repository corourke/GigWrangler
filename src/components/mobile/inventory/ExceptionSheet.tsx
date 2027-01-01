import { useEffect, useMemo, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../ui/dialog';
import {
  adjustSplit, allocate, planRecords, splitSummary,
  type Allocation, type ExceptionCandidate, type Kind, type RecordPlan, type Split,
} from './exceptionModel';

export interface ExceptionDetails { note: string; location: string; expectedBack: string }

interface Props {
  state: { name: string; candidates: ExceptionCandidate[] } | null;
  /** Missing: an Admin or Manager, online (the write-off needs both). */
  canMissing: boolean;
  /** An Admin or Manager who is offline: Missing is not offered, and the sheet says why. */
  missingNeedsConnection: boolean;
  canMaintenance: boolean;
  onClose: () => void;
  onApply: (plans: RecordPlan[], details: ExceptionDetails) => Promise<void>;
}

const KINDS: { kind: Kind; field: string }[] = [
  { kind: 'missing', field: 'Missing' },
  { kind: 'maintenance', field: 'To maintenance' },
  { kind: 'left', field: 'Left at the gig' },
];

export function Stepper({ field, value, max, min = 0, hint, onChange }: { field: string; value: number; max: number; min?: number; hint?: string; onChange: (n: number) => void }) {
  // What is being typed stays as typed until the box is left, so a floor does not snap the number while it is cleared and retyped.
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <Label htmlFor={`exception-${field}`} className="text-sm">{field}</Label>
        {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      </div>
      <div className="flex items-center gap-1.5">
        <Button type="button" variant="outline" size="icon" className="h-9 w-9" aria-label={`One fewer ${field}`} onClick={() => onChange(value - 1)}><Minus className="w-4 h-4" /></Button>
        <Input id={`exception-${field}`} type="number" inputMode="numeric" aria-label={field} className="h-9 w-16 text-center" min={min} max={max} value={draft ?? value} onChange={(e) => { setDraft(e.target.value); onChange(Number(e.target.value)); }} onBlur={() => setDraft(null)} />
        <Button type="button" variant="outline" size="icon" className="h-9 w-9" aria-label={`One more ${field}`} onClick={() => onChange(value + 1)}><Plus className="w-4 h-4" /></Button>
      </div>
    </div>
  );
}

/**
 * Exceptions with a line on Unload (#598): how many came back, are missing, go to maintenance or stay at the gig. It opens only when
 * asked for; the plain tick on the row is unchanged. Apply hands the per-record plan to the screen's writers.
 */
export function ExceptionSheet({ state, canMissing, missingNeedsConnection, canMaintenance, onClose, onApply }: Props) {
  const total = (state?.candidates ?? []).reduce((n, c) => n + c.out, 0);
  const [split, setSplit] = useState<Split>({ missing: 0, maintenance: 0, back: total });
  const [custom, setCustom] = useState<Allocation | null>(null);
  const [details, setDetails] = useState<ExceptionDetails>({ note: '', location: '', expectedBack: '' });
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (state) { setSplit({ missing: 0, maintenance: 0, back: total }); setCustom(null); setDetails({ note: '', location: '', expectedBack: '' }); setConfirming(false); }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reset when it opens for another line
  }, [state]);

  const candidates = state?.candidates ?? [];
  const left = total - split.missing - split.maintenance - split.back;
  const totals = useMemo<Record<Kind, number>>(() => ({ missing: split.missing, maintenance: split.maintenance, left }), [split, left]);
  const alloc = custom ?? allocate(candidates, totals);
  const chosen = (kind: Kind) => candidates.reduce((n, c) => n + (alloc[c.id]?.[kind] ?? 0), 0);
  const overfull = candidates.some((c) => KINDS.reduce((n, k) => n + (alloc[c.id]?.[k.kind] ?? 0), 0) > c.out);
  const balanced = KINDS.every((k) => chosen(k.kind) === totals[k.kind]) && !overfull;
  const choosing = candidates.length > 1 && (totals.missing + totals.maintenance + totals.left > 0);
  const summary = splitSummary({ back: split.back, missing: split.missing, maintenance: split.maintenance, left });

  const change = (field: keyof Split, value: number) => { setSplit((s) => adjustSplit(s, field, value, total)); setCustom(null); };
  const changeRecord = (id: string, kind: Kind, value: number) => {
    const base = custom ?? allocate(candidates, totals);
    setCustom({ ...base, [id]: { ...base[id], [kind]: Math.max(0, Math.min(Math.floor(value) || 0, candidates.find((c) => c.id === id)?.out ?? 0)) } });
  };
  const pickerLabel = (c: ExceptionCandidate) => (c.isLot ? `lot of ${c.size ?? c.out}` : c.label);

  const run = async () => {
    setBusy(true);
    try { await onApply(planRecords(candidates, alloc), details); } finally { setBusy(false); }
  };
  const apply = () => (split.missing > 0 && !confirming ? setConfirming(true) : void run());

  return (
    <Dialog open={state !== null} onOpenChange={(open) => (!open && !busy ? onClose() : undefined)}>
      <DialogContent className="max-h-[85dvh] grid-rows-[auto_minmax(0,1fr)_auto] gap-3 p-4 sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="pr-8 break-words [overflow-wrap:anywhere]">{`Exceptions: ${state?.name ?? ''}`}</DialogTitle>
        </DialogHeader>
        <div data-testid="exception-body" className="min-h-0 space-y-3 overflow-y-auto">
        <p className="text-sm font-medium">{`${total} still out at the gig`}</p>

        {confirming ? (
          <p className="text-sm">{`Mark ${split.missing} missing? This writes it off and can't be undone here.`}</p>
        ) : (
          <div className="space-y-3">
            <Stepper field="Back home" value={split.back} max={total} onChange={(n) => change('back', n)} />
            {canMissing ? <Stepper field="Missing" value={split.missing} max={total} onChange={(n) => change('missing', n)} /> : null}
            {missingNeedsConnection ? <p className="text-xs text-muted-foreground">Marking missing needs a connection.</p> : null}
            {canMaintenance ? <Stepper field="To maintenance" value={split.maintenance} max={total} onChange={(n) => change('maintenance', n)} /> : null}
            <p className="text-sm text-muted-foreground">{`Left at the gig: ${left}`}</p>

            {split.maintenance > 0 && canMaintenance ? (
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

            {choosing ? (
              <div className="space-y-2 rounded-md border p-2">
                <p className="text-sm font-medium">Which ones?</p>
                {KINDS.filter((k) => totals[k.kind] > 0).map((k) => (
                  <div key={k.kind} className="space-y-1">
                    {chosen(k.kind) !== totals[k.kind] ? (
                      <p className="text-xs text-amber-700">{`${k.field}: ${chosen(k.kind)} of ${totals[k.kind]} chosen`}</p>
                    ) : null}
                    {candidates.map((c) => (
                      <Stepper
                        key={`${k.kind}-${c.id}`}
                        field={`${k.field} from ${pickerLabel(c)}`}
                        value={alloc[c.id]?.[k.kind] ?? 0}
                        max={c.out}
                        onChange={(n) => changeRecord(c.id, k.kind, n)}
                      />
                    ))}
                  </div>
                ))}
              </div>
            ) : null}

            <p role="status" className="text-sm">{summary}</p>
          </div>
        )}
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          {confirming ? (
            <>
              <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={() => setConfirming(false)}>Go back</Button>
              <Button type="button" className="h-11" disabled={busy} onClick={() => void run()}>Mark missing</Button>
            </>
          ) : (
            <>
              <Button type="button" variant="outline" className="h-11" onClick={onClose}>Cancel</Button>
              <Button type="button" className="h-11" disabled={!balanced || busy} onClick={apply}>Apply</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
