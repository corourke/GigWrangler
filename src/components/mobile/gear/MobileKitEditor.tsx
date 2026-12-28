import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Boxes, Container, Plus, X, MoveRight, MoreHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../../ui/sheet';
import { queryKeys } from '../../../lib/queryKeys';
import { duplicateKit, getKitOptions } from '../../../services/kit.service';
import { duplicateKitForGig, getKitUpcomingGigs, type KitUpcomingGig } from '../../../services/kitGigs.service';
import { kitHasTrackingOnGig } from '../../../services/gigLooseKit.service';
import { useKitScreenData, useKitPickerData } from '../../kit/useKitScreenData';
import { buildPickerCandidates } from '../../kit/kitPickerCandidates';
import { availability, type KitLineLookups } from '../../kit/kitLineValues';
import type { KitComponentRow, PickerCandidate } from '../../kit/kitTypes';
import GuardrailBanner from './GuardrailBanner';
import KitLinePickerSheet from './KitLinePickerSheet';
import MoveToKitSheet from './MoveToKitSheet';
import QuickAddSheet from './QuickAddSheet';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../ui/dropdown-menu';
import type { Organization, UserRole } from '../../../utils/supabase/types';

interface Props {
  organization: Organization;
  /** Only an organization Admin can add equipment categories (Quick Add). */
  userRole?: UserRole;
  /** The kit to edit, or null for a new one. */
  kitId: string | null;
  onBack: () => void;
  onOpenKit: (kitId: string) => void;
}

const lineName = (row: KitComponentRow) =>
  row.item?.manufacturer_model ?? row.asset?.manufacturer_model ?? row.childKit?.name ?? 'Unknown';

const lineLabel = (row: KitComponentRow) => `${row.quantity} × ${lineName(row)}`;

/** A phone-sized kit editor: the same kit services and save as the desktop editor, with the live-kit banner and Move to kit. */
export default function MobileKitEditor({ organization, userRole, kitId, onBack, onOpenKit }: Props) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [tagNumber, setTagNumber] = useState('');
  const [isContainer, setIsContainer] = useState(false);
  const [rows, setRows] = useState<KitComponentRow[]>([]);
  const [errors, setErrors] = useState<{ name?: string; components?: string }>({});
  const [saving, setSaving] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [moving, setMoving] = useState<KitComponentRow | null>(null);
  const [confirmSave, setConfirmSave] = useState(false);
  const [packingWarning, setPackingWarning] = useState<KitUpcomingGig | null>(null);
  const [duplicating, setDuplicating] = useState(false);
  const [quickAdd, setQuickAdd] = useState(false);
  const [confirmCopy, setConfirmCopy] = useState(false);
  const loadedComponentIds = useRef<string[]>([]);
  const initial = useRef<string>('');

  const childKitIds = useMemo(() => Array.from(new Set(rows.filter((r) => r.child_kit_id).map((r) => r.child_kit_id!))), [rows]);
  const {
    kit, kitLoadedAt, isLoading, error, reload, items, containerPieces, childKitSummaries, afterKitChange, refreshItems, saveKit,
  } = useKitScreenData({ kitId, organizationId: organization.id, childKitIds });
  const lookups: KitLineLookups = { items, containerPieces, childKitSummaries };

  const snapshot = (n = name, c = category, t = tagNumber, k = isContainer, r = rows) =>
    JSON.stringify([n, c, t, k, r.map((x) => [x.id ?? x.clientKey, x.quantity])]);
  const dirty = snapshot() !== initial.current;

  // The form seeds once per load of the kit (each open, and after a save).
  useEffect(() => {
    if (!kitId || !kit) return;
    const loaded: KitComponentRow[] = ((kit as any).kit_components ?? []).map((kc: any) => ({
      clientKey: kc.id, id: kc.id,
      asset_id: kc.asset_id ?? undefined, equipment_item_id: kc.equipment_item_id ?? undefined, child_kit_id: kc.child_kit_id ?? undefined,
      asset: kc.asset ?? undefined, item: kc.item ?? undefined, childKit: kc.child_kit ?? undefined, quantity: kc.quantity,
    }));
    loadedComponentIds.current = loaded.map((r) => r.id!);
    setName((kit as any).name ?? '');
    setCategory((kit as any).category ?? '');
    setTagNumber((kit as any).tag_number ?? '');
    setIsContainer(!!(kit as any).is_container);
    setRows(loaded);
    initial.current = snapshot((kit as any).name ?? '', (kit as any).category ?? '', (kit as any).tag_number ?? '', !!(kit as any).is_container, loaded);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once per load, not on every edit
  }, [kitLoadedAt]);
  useEffect(() => { if (!kitId) initial.current = snapshot(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const upcoming = useQuery({
    queryKey: queryKeys.kitUpcomingGigs(kitId ?? 'new', organization.id),
    queryFn: () => getKitUpcomingGigs(kitId as string, organization.id),
    enabled: !!kitId,
    staleTime: 0,
  });
  const gigs = upcoming.data ?? [];

  const kitOptions = useQuery({
    queryKey: [...queryKeys.kits(organization.id), 'options'],
    queryFn: () => getKitOptions(organization.id),
    enabled: !!kitId,
  });

  const picker = useKitPickerData({
    organizationId: organization.id, kitId, filter: 'all', search, inKitIds: childKitIds, enabled: pickerOpen,
  });
  const candidates = useMemo(
    () => (picker.data ? buildPickerCandidates({ data: picker.data, kitComponents: rows, items, containerPieces, filter: 'all', search, kitId }) : []),
    [picker.data, rows, items, containerPieces, search, kitId],
  );

  const addPicked = (picked: PickerCandidate[]) => {
    const added: KitComponentRow[] = picked.map((c) => {
      if (c.type === 'item') {
        return { clientKey: crypto.randomUUID(), equipment_item_id: c.id, quantity: 1, item: { id: c.item.id, manufacturer_model: c.item.manufacturer_model, category: c.item.category } };
      }
      if (c.type === 'asset') {
        return { clientKey: crypto.randomUUID(), asset_id: c.id, asset: c.asset, quantity: Math.min(1, c.quantityAvailable ?? 1) };
      }
      return { clientKey: crypto.randomUUID(), child_kit_id: c.id, childKit: { id: c.id, name: c.name, category: c.subtitle || null }, quantity: 1 };
    });
    setRows((prev) => [...prev, ...added]);
    setErrors((e) => ({ ...e, components: undefined }));
    setPickerOpen(false);
    setSearch('');
  };

  const setQuantity = (key: string, value: string) => {
    setRows((prev) => prev.map((r) => {
      if (r.clientKey !== key) return r;
      const max = r.child_kit_id ? 1 : r.equipment_item_id ? Infinity : (r.asset?.quantity ?? Infinity);
      const n = Math.round(Number(value));
      return { ...r, quantity: Math.min(Math.max(1, Number.isFinite(n) ? n : 1), max) };
    }));
  };

  const validate = () => {
    const next: typeof errors = {};
    if (!name.trim()) next.name = 'Kit name is required';
    if (rows.length === 0) next.components = 'Add at least one item or kit';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const doSave = async () => {
    setConfirmSave(false);
    setSaving(true);
    try {
      const components = rows.map((r) => ({
        id: r.id, asset_id: r.asset_id, equipment_item_id: r.equipment_item_id, child_kit_id: r.child_kit_id, quantity: r.quantity,
      }));
      const k = (kit ?? {}) as any;
      const kitData: any = { organization_id: organization.id, is_container: isContainer, components };
      if (!kitId || name.trim() !== (k.name ?? '')) kitData.name = name.trim();
      if (!kitId || category.trim() !== (k.category ?? '')) kitData.category = category.trim();
      if (isContainer && (!kitId || tagNumber.trim() !== (k.tag_number ?? ''))) kitData.tag_number = tagNumber.trim();
      await saveKit({ kitData, loadedComponentIds: kitId ? loadedComponentIds.current : [] });
      toast.success('Kit saved');
      onBack();
    } catch (err) {
      toast.error((err as Error).message || 'Failed to save kit');
    } finally {
      setSaving(false);
    }
  };

  const onSave = () => {
    if (!validate()) return;
    if (kitId && gigs.length > 0) setConfirmSave(true); else void doSave();
  };

  const doDuplicate = async (gig: KitUpcomingGig) => {
    setPackingWarning(null);
    setDuplicating(true);
    try {
      const copy = await duplicateKitForGig({
        kitId: kitId as string, kitName: (kit as any)?.name ?? name, gigId: gig.gigId, gigTitle: gig.title, organizationId: organization.id,
      });
      void afterKitChange(copy.id);
      toast.success(`Copy made for ${gig.title}`);
      onOpenKit(copy.id);
    } catch (err) {
      toast.error((err as Error).message || 'Could not copy the kit');
    } finally {
      setDuplicating(false);
    }
  };

  const onDuplicateForGig = async (gig: KitUpcomingGig) => {
    let started = false;
    try { started = await kitHasTrackingOnGig(kitId as string, gig.gigId); } catch { /* the warning is only a warning */ }
    if (started) setPackingWarning(gig); else await doDuplicate(gig);
  };

  // Quick Add from the picker: the new lot is a line on this kit, all of what was typed.
  const quickAdded = (result: { assetId: string }, entered: { name: string; quantity: number }) => {
    setRows((prev) => [...prev, {
      clientKey: crypto.randomUUID(), asset_id: result.assetId, quantity: entered.quantity,
      asset: { id: result.assetId, manufacturer_model: entered.name, quantity: entered.quantity, status: 'Active' } as never,
    }]);
    setErrors((e) => ({ ...e, components: undefined }));
    setPickerOpen(false);
    setSearch('');
    // Not afterKitChange: reading this kit again would reseed the form and drop the unsaved lines.
    void refreshItems();
  };

  const copyKit = async () => {
    setConfirmCopy(false);
    setDuplicating(true);
    try {
      const copy = await duplicateKit(kitId as string);
      toast.success('Kit duplicated');
      onOpenKit(copy.id);
    } catch (err) {
      toast.error((err as Error).message || 'Could not duplicate the kit');
    } finally {
      setDuplicating(false);
    }
  };

  const back = () => {
    if (dirty && !window.confirm('Discard your changes?')) return;
    onBack();
  };

  if (kitId && isLoading) return <p className="p-4 text-sm text-muted-foreground">Loading…</p>;
  if (kitId && (error || !kit)) {
    return (
      <div className="space-y-2 p-4">
        <p className="text-sm">Couldn't load this kit. Try again.</p>
        <Button type="button" variant="outline" className="min-h-11" onClick={reload}>Retry</Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex items-center gap-2">
        <Button type="button" variant="ghost" size="icon" className="size-11" aria-label="Back to Gear" onClick={back}>
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </Button>
        <h1 className="flex-1 text-lg font-semibold">{kitId ? 'Edit kit' : 'New kit'}</h1>
        {kitId ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" size="icon" className="size-11" aria-label="Kit actions" disabled={duplicating}>
                <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={dirty} onSelect={() => setConfirmCopy(true)}>Duplicate kit</DropdownMenuItem>
              {dirty ? <p className="px-2 pb-1.5 text-xs text-muted-foreground">Save your changes first</p> : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>

      <GuardrailBanner gigs={gigs} disabled={duplicating} onDuplicateForGig={(g) => void onDuplicateForGig(g)} />

      <div className="space-y-1">
        <Label htmlFor="kit-name">Name</Label>
        <Input id="kit-name" value={name} onChange={(e) => { setName(e.target.value); setErrors((x) => ({ ...x, name: undefined })); }} className="min-h-11" aria-invalid={!!errors.name} />
        {errors.name && <p className="text-sm text-red-600">{errors.name}</p>}
      </div>
      <div className="space-y-1">
        <Label htmlFor="kit-category">Category</Label>
        <Input id="kit-category" value={category} onChange={(e) => setCategory(e.target.value)} className="min-h-11" />
      </div>

      <div role="radiogroup" aria-label="Tracking type" className="grid grid-cols-2 gap-3">
        {([
          { value: false, label: 'Items', caption: 'Each line is confirmed when packed', Icon: Boxes },
          { value: true, label: 'Container', caption: 'Checked off as one, by its tag', Icon: Container },
        ] as const).map(({ value, label, caption, Icon }) => (
          <button
            key={label} type="button" role="radio" aria-checked={isContainer === value} onClick={() => setIsContainer(value)}
            className={`flex min-h-20 flex-col items-start gap-1 rounded-lg border-2 p-3 text-left ${isContainer === value ? 'border-sky-500 bg-sky-50' : 'border-gray-200'}`}
          >
            <Icon className="h-5 w-5" aria-hidden="true" />
            <span className="text-sm font-medium">{label}</span>
            <span className="text-xs text-muted-foreground">{caption}</span>
          </button>
        ))}
      </div>
      {isContainer && (
        <div className="space-y-1">
          <Label htmlFor="kit-tag">Tag number</Label>
          <Input id="kit-tag" value={tagNumber} onChange={(e) => setTagNumber(e.target.value)} className="min-h-11" />
        </div>
      )}

      <section aria-labelledby="kit-lines" className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 id="kit-lines" className="font-medium">In this kit</h2>
          <Button type="button" variant="outline" className="min-h-11" onClick={() => setPickerOpen(true)}>
            <Plus className="mr-1 h-4 w-4" aria-hidden="true" />Add items
          </Button>
        </div>
        {errors.components && <p className="text-sm text-red-600">{errors.components}</p>}
        {rows.length === 0 ? (
          <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">This kit has nothing in it yet.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {rows.map((r) => {
              const n = lineName(r);
              const avail = availability(r, lookups);
              return (
                <li key={r.clientKey} className="flex items-center gap-2 p-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{n}</p>
                    {avail && <p className="truncate text-xs text-muted-foreground">{avail.text}</p>}
                  </div>
                  {!r.child_kit_id && (
                    <Input
                      type="number" inputMode="numeric" min={1} aria-label={`Quantity of ${n}`} value={r.quantity}
                      onChange={(e) => setQuantity(r.clientKey, e.target.value)} className="min-h-11 w-16"
                    />
                  )}
                  {kitId && r.id && (
                    <Button
                      type="button" variant="ghost" size="icon" className="size-11" aria-label={`Move ${n} to another kit`}
                      disabled={dirty} title={dirty ? 'Save your changes first' : undefined} onClick={() => setMoving(r)}
                    >
                      <MoveRight className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  )}
                  <Button type="button" variant="ghost" size="icon" className="size-11" aria-label={`Remove ${n}`} onClick={() => setRows((prev) => prev.filter((x) => x.clientKey !== r.clientKey))}>
                    <X className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className="flex gap-2">
        <Button type="button" variant="outline" className="min-h-11 flex-1" onClick={back}>Cancel</Button>
        <Button type="button" className="min-h-11 flex-1" disabled={saving} onClick={onSave}>Save</Button>
      </div>

      <KitLinePickerSheet
        open={pickerOpen} candidates={candidates} search={search} onSearchChange={setSearch} isLoading={picker.isLoading}
        onAdd={addPicked} onClose={() => { setPickerOpen(false); setSearch(''); }}
        footerAction={{ label: "Can't find it? Quick Add", onClick: () => setQuickAdd(true) }}
      />
      {moving && kitId && (
        <MoveToKitSheet
          open lineId={moving.id!} lineLabel={lineLabel(moving)} organizationId={organization.id} sourceKitId={kitId}
          sourceKitName={(kit as any)?.name ?? name} kits={kitOptions.data ?? []}
          onMoved={() => { void afterKitChange(kitId); reload(); }} onClose={() => setMoving(null)}
        />
      )}

      <QuickAddSheet
        open={quickAdd} organizationId={organization.id} canAddCategory={userRole === 'Admin'}
        onClose={() => setQuickAdd(false)} onAdded={quickAdded}
      />

      <Sheet open={confirmCopy} onOpenChange={(o) => { if (!o) setConfirmCopy(false); }}>
        <SheetContent side="bottom" className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <SheetHeader className="p-0">
            <SheetTitle>{`Duplicate ${(kit as any)?.name ?? name}? A copy is made and opened.`}</SheetTitle>
            <SheetDescription className="sr-only">Makes a copy of this saved kit and opens it.</SheetDescription>
          </SheetHeader>
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="min-h-11 flex-1" onClick={() => setConfirmCopy(false)}>Cancel</Button>
            <Button type="button" className="min-h-11 flex-1" onClick={() => void copyKit()}>Duplicate</Button>
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={confirmSave} onOpenChange={(o) => { if (!o) setConfirmSave(false); }}>
        <SheetContent side="bottom" className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <SheetHeader className="p-0">
            <SheetTitle>{`Save changes? This kit is used on ${gigs.length} upcoming ${gigs.length === 1 ? 'gig' : 'gigs'}.`}</SheetTitle>
            <SheetDescription>{gigs.length === 1 ? 'The change updates that gig.' : 'The change updates all of them.'}</SheetDescription>
          </SheetHeader>
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="min-h-11 flex-1" onClick={() => setConfirmSave(false)}>Cancel</Button>
            <Button type="button" className="min-h-11 flex-1" onClick={() => void doSave()}>Save changes</Button>
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={!!packingWarning} onOpenChange={(o) => { if (!o) setPackingWarning(null); }}>
        <SheetContent side="bottom" className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <SheetHeader className="p-0">
            <SheetTitle>Packing already started</SheetTitle>
            <SheetDescription>This gig already has packing progress for this kit. The copy starts with none.</SheetDescription>
          </SheetHeader>
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="min-h-11 flex-1" onClick={() => setPackingWarning(null)}>Cancel</Button>
            <Button type="button" className="min-h-11 flex-1" onClick={() => packingWarning && void doDuplicate(packingWarning)}>Continue</Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
