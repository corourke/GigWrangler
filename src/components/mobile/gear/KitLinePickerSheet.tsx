import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../../ui/sheet';
import type { PickerCandidate } from '../../kit/kitTypes';

const PAGE = 50;
const keyOf = (c: PickerCandidate) => `${c.type}:${c.id}`;

interface Props {
  open: boolean;
  candidates: readonly PickerCandidate[];
  search: string;
  onSearchChange: (value: string) => void;
  isLoading: boolean;
  onAdd: (picked: PickerCandidate[]) => void;
  onClose: () => void;
  /** Optional: ways of listing what can be added (for example units and lots, or any of an item). */
  modes?: readonly { value: string; label: string }[];
  mode?: string;
  onModeChange?: (mode: string) => void;
  /** Optional: one more action under the list (for example Quick Add). */
  footerAction?: { label: string; onClick: () => void };
}

/**
 * A full-height list to add lines to a kit: search as you type, rows 50 at a time ("Show more"), several chosen at once.
 * Rows that can't be added stay in the list, greyed, with the reason.
 */
export default function KitLinePickerSheet({ open, candidates, search, onSearchChange, isLoading, onAdd, onClose, modes, mode, onModeChange, footerAction }: Props) {
  const [pages, setPages] = useState(1);
  const [chosen, setChosen] = useState<Map<string, PickerCandidate>>(new Map());

  useEffect(() => { setPages(1); }, [search]);
  useEffect(() => { if (!open) { setChosen(new Map()); setPages(1); } }, [open]);

  const blockedReason = (c: PickerCandidate): string | null => {
    if (c.type === 'kit' && c.wouldCycle) return `Would create a circular reference — this kit is already nested inside ${c.name}`;
    return c.excludedReason;
  };
  const toggle = (c: PickerCandidate) => {
    if (blockedReason(c)) return;
    setChosen((prev) => {
      const next = new Map(prev);
      if (next.has(keyOf(c))) next.delete(keyOf(c)); else next.set(keyOf(c), c);
      return next;
    });
  };
  const visible = candidates.slice(0, pages * PAGE);
  const count = chosen.size;

  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="bottom" className="h-[92dvh] p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <SheetHeader className="p-0">
          <SheetTitle>Add to kit</SheetTitle>
          <SheetDescription className="sr-only">Search your equipment and kits, choose what to add, then tap Add.</SheetDescription>
        </SheetHeader>
        {modes && modes.length > 1 ? (
          <div role="radiogroup" aria-label="What to add" className="flex gap-2">
            {modes.map((m) => (
              <button
                key={m.value} type="button" role="radio" aria-checked={mode === m.value} onClick={() => onModeChange?.(m.value)}
                className={`min-h-11 flex-1 rounded-md border px-3 text-sm ${mode === m.value ? 'border-sky-500 bg-sky-50 font-medium' : 'border-gray-200'}`}
              >
                {m.label}
              </button>
            ))}
          </div>
        ) : null}
        <div className="space-y-1">
          <Label htmlFor="kit-picker-search">Search equipment and kits</Label>
          <Input
            id="kit-picker-search" type="search" value={search} onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search equipment and kits" className="min-h-11"
          />
        </div>

        <div role="listbox" aria-multiselectable="true" aria-label="Equipment and kits" className="min-h-0 flex-1 overflow-y-auto rounded-md border">
          {candidates.length === 0 && (
            <p className="p-4 text-sm text-muted-foreground">
              {isLoading ? 'Loading…' : search ? `Nothing matches “${search}”.` : 'Nothing to add.'}
            </p>
          )}
          {visible.map((c) => {
            const reason = blockedReason(c);
            const selected = chosen.has(keyOf(c));
            return (
              <button
                key={keyOf(c)} type="button" role="option" aria-selected={selected} aria-disabled={reason ? true : undefined}
                onClick={() => toggle(c)}
                className={`flex min-h-12 w-full items-center gap-3 border-b px-3 py-2 text-left last:border-b-0 ${reason ? 'opacity-50' : 'hover:bg-accent'}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{c.name}</span>
                  {c.subtitle && <span className="block truncate text-xs text-muted-foreground">{c.subtitle}</span>}
                  {c.type === 'item' && <span className="block text-xs text-muted-foreground">{c.available} available</span>}
                  {reason && <span className="block text-xs text-amber-700">{reason}</span>}
                </span>
                {selected && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
          {candidates.length > visible.length && (
            <div className="p-2">
              <Button type="button" variant="ghost" className="min-h-11 w-full" onClick={() => setPages((p) => p + 1)}>Show more</Button>
            </div>
          )}
        </div>

        {footerAction ? (
          <Button type="button" variant="ghost" className="min-h-11" onClick={footerAction.onClick}>{footerAction.label}</Button>
        ) : null}
        <div className="flex gap-2">
          <Button type="button" variant="outline" className="min-h-11 flex-1" onClick={onClose}>Cancel</Button>
          <Button type="button" className="min-h-11 flex-1" disabled={count === 0} onClick={() => onAdd(Array.from(chosen.values()))}>
            {count === 0 ? 'Add' : `Add ${count}`}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
