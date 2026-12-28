import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../../ui/sheet';
import KitLinePickerSheet from '../gear/KitLinePickerSheet';
import QuickAddSheet from '../gear/QuickAddSheet';
import { gigPlanService } from '../../../services/mobile/gigPlan.service';
import { OUTBOX_SYNCED_EVENT, offlineSyncService } from '../../../services/mobile/offlineSync.service';
import { orgIndexService, type OrgIndex } from '../../../services/mobile/orgIndex.service';
import { loadKitWarnings, loadRecordWarnings } from '../../../services/mobile/planWarnings.service';
import type { Addition } from '../../../services/conflictDetection.service';
import type { PickerCandidate } from '../../kit/kitTypes';

interface Props {
  open: boolean;
  onClose: () => void;
  gigId: string;
  organizationId: string;
  userId: string;
  /** The gig's packing list as the device has it. */
  packingList: any;
  orgIndex: OrgIndex | null;
  /** Only an organization Admin can add equipment categories (Quick Add). */
  canAddCategory: boolean;
  /** What an addition would newly double-book or leave short (the overlap check Add already uses). */
  checkAddition: (adding: Addition) => Promise<string[]>;
  /** Ask first if there is anything worth a second look; otherwise go ahead. */
  guardAddition: (messages: string[], proceed: () => Promise<void>) => Promise<void>;
  /** The device's list has changed: read it again. */
  onChanged: () => Promise<void>;
}

interface LooseLine {
  lineId: string;
  name: string;
  quantity: number;
  /** The most it can be: a lot's size. */
  max: number | null;
  assetId: string | null;
  itemId: string | null;
  record: Record<string, any> | null;
}

/**
 * Edit List (Admin and Manager): the gig's planned kits and its own loose items, changed from the phone. Each change is made
 * on the device at once and queued for the server, so it works offline too.
 */
export default function EditListSheet({
  open, onClose, gigId, organizationId, userId, packingList, orgIndex, canAddCategory, checkAddition, guardAddition, onChanged,
}: Props) {
  const [picker, setPicker] = useState<'kits' | 'items' | null>(null);
  // What "+ Add item" lists: specific units and lots, or an item (any N of it).
  const [itemMode, setItemMode] = useState<'units' | 'any'>('units');
  const [search, setSearch] = useState('');
  const [quickAdd, setQuickAdd] = useState(false);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const [counts, setCounts] = useState({ waiting: 0, failed: 0 });
  const [edits, setEdits] = useState<Record<string, string>>({});

  const kits: any[] = useMemo(() => packingList?.kits ?? [], [packingList?.kits]);
  const isLoose = (a: any) => !!a?.kit?.loose_for_gig_id;
  const planned = useMemo(() => {
    const top = new Set<string>(packingList?.top_level_kit_ids ?? kits.map((a) => a.kit_id));
    return kits.filter((a) => top.has(a.kit_id ?? a.kit?.id) && !isLoose(a) && !a.added_at_pack_out)
      .map((a) => ({ id: (a.kit_id ?? a.kit?.id) as string, name: (a.kit?.name ?? 'Kit') as string }));
  }, [kits, packingList?.top_level_kit_ids]);
  const looseKit = kits.find(isLoose)?.kit;
  const lines: LooseLine[] = useMemo(() => [
    ...((looseKit?.direct_assets ?? []) as any[]).filter((l) => l.line_id).map((l): LooseLine => ({
      lineId: l.line_id, name: l.asset?.manufacturer_model ?? l.asset?.name ?? 'Item', quantity: Number(l.quantity ?? 1),
      max: l.asset?.quantity != null ? Math.max(1, Number(l.asset.quantity)) : null, assetId: l.asset_id, itemId: null, record: l.asset ?? { id: l.asset_id },
    })),
    ...((looseKit?.any_lines ?? []) as any[]).filter((l) => l.line_id).map((l): LooseLine => ({
      lineId: l.line_id, name: l.item_name ?? 'Item', quantity: Number(l.quantity ?? 1), max: null, assetId: null, itemId: l.item_id, record: null,
    })),
  ], [looseKit]);

  // The parent makes a new onChanged each render; the sync listener must not be re-made with it.
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;

  const refreshCounts = useCallback(async () => {
    try { setCounts(await offlineSyncService.changeCounts(`gig:${gigId}`)); } catch { /* the counts are a courtesy */ }
  }, [gigId]);
  useEffect(() => {
    if (!open) return;
    void refreshCounts();
    const onSynced = () => { void refreshCounts(); void onChangedRef.current(); };
    window.addEventListener(OUTBOX_SYNCED_EVENT, onSynced);
    return () => window.removeEventListener(OUTBOX_SYNCED_EVENT, onSynced);
  }, [open, refreshCounts]);

  const changed = async () => { await onChanged(); void refreshCounts(); };
  const fail = (err: unknown) => toast.error((err as Error).message || 'Could not change the list');

  const removeKit = async (kit: { id: string; name: string }, clearTracking: boolean) => {
    setRemoving(null);
    try {
      await gigPlanService.removePlannedKit({ gigId, organizationId, kitId: kit.id, clearTracking });
      await changed();
    } catch (err) { fail(err); }
  };
  const askRemoveKit = (kit: { id: string; name: string }) => {
    const started = (packingList?.tracking ?? []).some((r: any) => r.kit_id === kit.id);
    if (started) setRemoving(kit); else void removeKit(kit, false);
  };

  const kitCandidates: PickerCandidate[] = useMemo(() => {
    const onGig = new Set(kits.map((a) => a.kit_id ?? a.kit?.id));
    const q = search.trim().toLowerCase();
    return (orgIndex?.kits ?? [])
      .filter((k) => !q || `${k.name} ${k.tag_number ?? ''}`.toLowerCase().includes(q))
      .map((k): PickerCandidate => ({
        type: 'kit', id: k.id, name: k.name, subtitle: [k.is_container ? 'Container' : null, k.tag_number].filter(Boolean).join(' • '),
        componentCount: 0, wouldCycle: false, excludedReason: onGig.has(k.id) ? 'Already on this gig' : null,
      }));
  }, [orgIndex, kits, search]);

  const recordCandidates: PickerCandidate[] = useMemo(() => {
    const inLoose = new Set(lines.map((l) => l.assetId).filter(Boolean));
    const q = search.trim().toLowerCase();
    return (orgIndex?.records ?? [])
      .filter((r) => !q || `${r.item_name} ${r.tag_number ?? ''} ${r.serial_number ?? ''}`.toLowerCase().includes(q))
      .map((r): PickerCandidate => ({
        type: 'asset', id: r.id, name: r.item_name, subtitle: [r.tag_number, r.serial_number ? `SN: ${r.serial_number}` : null].filter(Boolean).join(' • '),
        asset: { id: r.id } as never, quantityAvailable: r.quantity ?? null, excludedReason: inLoose.has(r.id) ? 'Already in loose items' : null,
      }));
  }, [orgIndex, lines, search]);

  const anyCandidates: PickerCandidate[] = useMemo(() => {
    const inAny = new Set(lines.map((l) => l.itemId).filter(Boolean));
    const q = search.trim().toLowerCase();
    const items = new Map<string, { id: string; name: string; owned: number; available: number }>();
    for (const r of orgIndex?.records ?? []) {
      if (!r.equipment_item_id) continue;
      const item = items.get(r.equipment_item_id) ?? { id: r.equipment_item_id, name: r.item_name, owned: 0, available: 0 };
      item.owned += r.quantity ?? 1;
      if (r.status === 'Active' || !r.status) item.available += r.quantity ?? 1;
      items.set(r.equipment_item_id, item);
    }
    return [...items.values()]
      .filter((i) => !q || i.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((i): PickerCandidate => ({
        type: 'item', id: i.id, name: i.name, subtitle: '', owned: i.owned, available: i.available,
        item: { id: i.id, manufacturer_model: i.name, category: null, records: [] },
        excludedReason: inAny.has(i.id) ? 'Already in loose items' : null,
      }));
  }, [orgIndex, lines, search]);

  const closePicker = () => { setPicker(null); setSearch(''); setItemMode('units'); };

  const addKits = async (picked: PickerCandidate[]) => {
    closePicker();
    for (const c of picked) {
      const kit = (orgIndex?.kits ?? []).find((k) => k.id === c.id);
      if (!kit) continue;
      const messages = [
        ...await checkAddition({ kitIds: [kit.id] }),
        ...await loadKitWarnings(organizationId, { id: kit.id, name: kit.name }, planned),
      ];
      await guardAddition(messages, async () => {
        try {
          if (await gigPlanService.addPlannedKit({ gigId, organizationId, userId, kit })) toast.success(`${kit.name} added to this gig`);
          await changed();
        } catch (err) { fail(err); }
      });
    }
  };

  const lineRecord = (r: NonNullable<OrgIndex['records']>[number]) => ({
    id: r.id, manufacturer_model: r.item_name, tag_number: r.tag_number, serial_number: r.serial_number, quantity: r.quantity, equipment_item_id: r.equipment_item_id,
  });

  const addRecords = async (picked: PickerCandidate[]) => {
    closePicker();
    const records = picked.map((c) => (orgIndex?.records ?? []).find((r) => r.id === c.id)).filter((r): r is NonNullable<typeof r> => !!r);
    if (records.length === 0) return;
    const messages = [
      ...await checkAddition({ records: records.map((r) => ({
        asset_id: r.id, quantity: 1,
        asset: { equipment_item_id: r.equipment_item_id ?? null, manufacturer_model: r.item_name, tag_number: r.tag_number ?? null, serial_number: r.serial_number ?? null, quantity: r.quantity ?? 1 },
      })) }),
      ...(await Promise.all(records.map((r) => loadRecordWarnings({ id: r.id, name: r.item_name }, planned)))).flat(),
    ];
    await guardAddition(messages, async () => {
      try {
        for (const r of records) await gigPlanService.setLooseLine({ gigId, organizationId, record: lineRecord(r), quantity: 1 });
        toast.success(records.length === 1 ? `${records[0].item_name} added to this gig` : `${records.length} items added to this gig`);
        await changed();
      } catch (err) { fail(err); }
    });
  };

  // "N of any": the item, one of it to start with (the quantity is set in the list). The overlap check reads specific
  // units and lots, so there is nothing to check here; the gig's Equipment needed table shows any shortage.
  const addAnyItems = async (picked: PickerCandidate[]) => {
    closePicker();
    const items = picked.filter((c): c is Extract<PickerCandidate, { type: 'item' }> => c.type === 'item');
    if (items.length === 0) return;
    await guardAddition([], async () => {
      try {
        for (const c of items) await gigPlanService.setLooseLine({ gigId, organizationId, item: { id: c.id, manufacturer_model: c.name }, quantity: 1 });
        toast.success(items.length === 1 ? `${items[0].name} added to this gig` : `${items.length} items added to this gig`);
        await changed();
      } catch (err) { fail(err); }
    });
  };

  const quickAdded = async (result: { assetId: string }, entered: { name: string; quantity: number }) => {
    try {
      await orgIndexService.refresh(organizationId);
      await gigPlanService.setLooseLine({
        gigId, organizationId, quantity: entered.quantity,
        record: { id: result.assetId, manufacturer_model: entered.name, quantity: entered.quantity },
      });
      await changed();
    } catch (err) { fail(err); }
  };

  const setQuantity = async (line: LooseLine, raw: string) => {
    const n = Math.floor(Number(raw));
    if (!raw.trim() || !Number.isFinite(n) || n < 1) { setEdits((e) => { const { [line.lineId]: _drop, ...rest } = e; return rest; }); return; }
    const quantity = line.max ? Math.min(n, line.max) : n;
    setEdits((e) => { const { [line.lineId]: _drop, ...rest } = e; return rest; });
    if (quantity === line.quantity) return;
    try {
      await gigPlanService.setLooseLine({
        gigId, organizationId, quantity, lineId: line.lineId,
        ...(line.itemId ? { item: { id: line.itemId, manufacturer_model: line.name } } : { record: line.record as never }),
      });
      await changed();
    } catch (err) { fail(err); }
  };

  const removeLine = async (line: LooseLine) => {
    try {
      await gigPlanService.removeLooseLine({ gigId, organizationId, lineId: line.lineId });
      await changed();
    } catch (err) { fail(err); }
  };

  const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

  return (
    <>
      <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
        <SheetContent side="bottom" className="h-[92dvh] overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <SheetHeader className="p-0">
            <SheetTitle>Edit List</SheetTitle>
            <SheetDescription className="sr-only">Change the kits and loose items planned for this gig.</SheetDescription>
          </SheetHeader>

          {counts.waiting > 0 && <p className="text-xs text-muted-foreground">{`${plural(counts.waiting, 'change')} waiting to send`}</p>}
          {counts.failed > 0 && <p className="text-xs text-amber-700">{`${plural(counts.failed, 'change')} couldn't sync`}</p>}

          <section aria-labelledby="edit-list-kits" className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 id="edit-list-kits" className="font-medium">Planned kits</h3>
              <Button type="button" variant="outline" className="min-h-11" onClick={() => setPicker('kits')}>+ Add kit</Button>
            </div>
            {planned.length === 0 ? <p className="text-sm text-muted-foreground">No kits planned yet.</p> : (
              <ul className="divide-y rounded-md border">
                {planned.map((k) => (
                  <li key={k.id} className="flex items-center justify-between gap-2 p-2">
                    <span className="min-w-0 truncate text-sm">{k.name}</span>
                    <Button type="button" variant="ghost" className="min-h-11" aria-label={`Remove ${k.name}`} onClick={() => askRemoveKit(k)}>Remove</Button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="edit-list-loose" className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 id="edit-list-loose" className="font-medium">Loose items</h3>
              <Button type="button" variant="outline" className="min-h-11" onClick={() => setPicker('items')}>+ Add item</Button>
            </div>
            {lines.length === 0 ? <p className="text-sm text-muted-foreground">No loose items yet.</p> : (
              <ul className="divide-y rounded-md border">
                {lines.map((l) => (
                  <li key={l.lineId} className="flex items-center gap-2 p-2">
                    <span className="min-w-0 flex-1 truncate text-sm">{l.name}</span>
                    <Input
                      type="number" inputMode="numeric" min={1} aria-label={`Quantity of ${l.name}`} className="min-h-11 w-20"
                      value={edits[l.lineId] ?? String(l.quantity)}
                      onChange={(e) => setEdits((cur) => ({ ...cur, [l.lineId]: e.target.value }))}
                      onBlur={(e) => void setQuantity(l, e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                    />
                    <Button type="button" variant="ghost" className="min-h-11" aria-label={`Remove ${l.name} from loose items`} onClick={() => void removeLine(l)}>Remove</Button>
                  </li>
                ))}
              </ul>
            )}
            <Button type="button" variant="ghost" className="min-h-11" onClick={() => setQuickAdd(true)}>Can't find it? Quick Add</Button>
          </section>

          <Button type="button" className="min-h-11" onClick={onClose}>Done</Button>
        </SheetContent>
      </Sheet>

      <KitLinePickerSheet
        open={picker !== null}
        candidates={picker === 'kits' ? kitCandidates : itemMode === 'any' ? anyCandidates : recordCandidates}
        search={search} onSearchChange={setSearch} isLoading={false}
        onAdd={(picked) => void (picker === 'kits' ? addKits(picked) : itemMode === 'any' ? addAnyItems(picked) : addRecords(picked))}
        onClose={closePicker}
        {...(picker === 'items' ? {
          modes: [{ value: 'units', label: 'Units and lots' }, { value: 'any', label: 'Any of an item' }],
          mode: itemMode,
          onModeChange: (m: string) => setItemMode(m === 'any' ? 'any' : 'units'),
        } : {})}
      />
      <QuickAddSheet
        open={quickAdd} organizationId={organizationId} canAddCategory={canAddCategory}
        onClose={() => setQuickAdd(false)}
        onAdded={(result, entered) => void quickAdded(result, entered)}
      />

      <Sheet open={!!removing} onOpenChange={(o) => { if (!o) setRemoving(null); }}>
        <SheetContent side="bottom" className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <SheetHeader className="p-0">
            <SheetTitle>This kit has packing progress. Removing it clears its check marks.</SheetTitle>
            <SheetDescription>{removing ? `${removing.name} comes off this gig.` : ''}</SheetDescription>
          </SheetHeader>
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="min-h-11 flex-1" onClick={() => setRemoving(null)}>Cancel</Button>
            <Button type="button" className="min-h-11 flex-1" onClick={() => removing && void removeKit(removing, true)}>Continue</Button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
