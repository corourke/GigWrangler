import { useCallback, useMemo, useRef, useState } from 'react';
import { Check, Layers, Loader2, Pencil, Plus, Tag, Trash2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import AppHeader from './AppHeader';
import { PageHeader } from './layout/PageHeader';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Textarea } from './ui/textarea';
import { Alert, AlertDescription } from './ui/alert';
import { EditSaveStatus } from './gig/edit/GigEditParts';
import GigSection from './gig/view/GigSection';
import { RecordField } from './layout/RecordField';
import ColumnsPicker from './gig/view/ColumnsPicker';
import { useColumnVisibility, type ColumnDef } from './gig/view/useColumnVisibility';
import { usedInKits, type UsedKit } from '../utils/usedInKits';
import { KindPill, StatusBadge } from './equipment/ItemsTable';
import { TrackingStatusBadge } from './inventory/TrackingStatusBadge';
import { deleteEquipmentItem, type ItemFields } from '../services/equipmentItem.service';
import { invalidateAfterItemChange, queryKeys } from '../lib/queryKeys';
import { useItemDetailData } from './equipment/useItemDetailData';
import { whereTheyAreLines } from '../utils/whereaboutText';
import { ITEM_NOT_FOUND_MESSAGE, recordKind, summarizeItem } from '../utils/equipmentItems';
import { useAutoSave } from '../utils/hooks/useAutoSave';
import { canManage } from '../utils/permissions';
import type { Organization, User, UserRole, DbAsset } from '../utils/supabase/types';
import { plural } from '../utils/plural';

interface ItemDetailScreenProps {
  organization: Organization;
  user: User;
  userRole?: UserRole;
  itemId: string;
  onBack: () => void;
  onViewAsset: (assetId: string) => void;
  onAddRecord: (itemId: string) => void;
  onViewKit?: (kitId: string) => void;
  onSwitchOrganization: () => void;
  onEditProfile?: () => void;
  onLogout: () => void;
}

const money = (n: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n);
const wholeMoney = (n: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n);

/** How many kits a row names before "+N more". */
const KITS_SHOWN = 3;

const unitLabel = (r: Pick<DbAsset, 'tag_number' | 'serial_number' | 'quantity'>) =>
  r.tag_number?.trim() || (r.serial_number?.trim() ? `SN ${r.serial_number}` : `Lot of ${r.quantity ?? 1}`);

/** The units and lots table's columns: Kind, Tag # and Qty always show; the rest can be hidden (Columns), none hidden to start. */
const UNIT_COLUMNS: readonly ColumnDef[] = [
  { key: 'kind', label: 'Kind', required: true },
  { key: 'tag', label: 'Tag #', required: true },
  { key: 'serial', label: 'Serial #' },
  { key: 'qty', label: 'Qty', required: true },
  { key: 'status', label: 'Status' },
  { key: 'location', label: 'Location' },
  { key: 'kits', label: 'Used in kits' },
  { key: 'purchase', label: 'Purchase' },
  { key: 'cost', label: 'Cost' },
  { key: 'replacement', label: 'Replacement' },
  { key: 'recovery', label: 'Recovery' },
];

/**
 * The item page (#182): what an item is, shared by all its units and lots;
 * what is owned and available, counted from them; the units and lots
 * themselves; and the kits that use it. One Edit for the page; edits
 * save as you go.
 */
export default function ItemDetailScreen({
  organization, user, userRole, itemId, onBack, onViewAsset, onAddRecord, onViewKit,
  onSwitchOrganization, onEditProfile, onLogout,
}: ItemDetailScreenProps) {
  const {
    item, inContainers, kitLines, places, tracking, error: loadError, reload: load, updateItem,
  } = useItemDetailData(itemId, organization.id);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<Required<ItemFields>>({ category: '', manufacturer_model: '', type: '', description: '', insurance_class: '' });
  const canEdit = canManage(userRole);
  const queryClient = useQueryClient();

  // An item with nothing left in it can be deleted (#516). The database checks again and says why not.
  // A gig's loose items are not a saved kit: listed, but not counted among the kits.
  const columns = useColumnVisibility('item-units', UNIT_COLUMNS);
  const show = columns.isVisible;
  const kitsOf = useMemo(() => (item ? usedInKits(item.id, item.records, kitLines) : new Map<string, UsedKit[]>()), [item, kitLines]);
  // The same rule as the Used in kits cells: a kit counts when some active unit or lot is listed in it.
  const realKitCount = new Set([...kitsOf.values()].flat().map((k) => k.id)).size;
  const deleteBlocked = !item ? null
    : item.records.length > 0 ? `Move or delete its ${item.records.length} units or lots first.`
    : kitLines.some((l) => l.equipment_item_id === itemId && !l.kit?.loose) ? 'A kit uses this item ("any" lines). Remove those lines first.'
    : kitLines.find((l) => l.equipment_item_id === itemId) ? `${kitLines.find((l) => l.equipment_item_id === itemId)!.kit?.name ?? 'A gig\'s loose items'} uses this item. Remove it there first.`
    : null;
  const handleDelete = async () => {
    if (!item || !window.confirm(`Delete the item "${item.manufacturer_model}"? It has no units or lots left.`)) return;
    try {
      await deleteEquipmentItem(itemId);
      toast.success('Item deleted');
      queryClient.removeQueries({ queryKey: queryKeys.equipmentItem(itemId, organization.id) });
      void invalidateAfterItemChange(queryClient, { organizationId: organization.id });
      void queryClient.invalidateQueries({ queryKey: queryKeys.purchaseItemOptions(organization.id) });
      onBack();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete the item');
    }
  };

  // Whether the latest save failed; Done keeps the page in edit mode if so.
  const saveFailedRef = useRef(false);
  // Stable, as useAutoSave needs: a new onSave each render makes it send the
  // pending save on every render, skipping the debounce.
  const saveItem = useCallback(async (fields: Required<ItemFields>) => {
    saveFailedRef.current = true;
    if (!fields.manufacturer_model.trim() || !fields.category.trim()) {
      throw new Error('An item needs a manufacturer & model and a category.');
    }
    // The hook writes the saved fields into the page's cache.
    await updateItem(fields);
    saveFailedRef.current = false;
  }, [updateItem]);
  const { saveState, triggerSave, flushAsync, saveNow } = useAutoSave<Required<ItemFields>>({
    gigId: itemId,
    onSave: saveItem,
  });

  const startEditing = () => {
    if (!item) return;
    setForm({
      category: item.category ?? '',
      manufacturer_model: item.manufacturer_model ?? '',
      type: item.type ?? '',
      description: item.description ?? '',
      insurance_class: item.insurance_class ?? '',
    });
    setEditing(true);
  };
  const change = (field: keyof ItemFields, value: string) => {
    const next = { ...form, [field]: value };
    setForm(next);
    triggerSave(next);
  };
  const done = async () => {
    try {
      if (saveFailedRef.current) {
        // An earlier save failed: Done tries it again.
        if (!(await saveNow(form)).ok) return;
      } else {
        await flushAsync();
        // The failed save has already shown its message; stay, so Done can try again.
        if (saveFailedRef.current) return;
      }
      setEditing(false);
    } catch (err: any) {
      toast.error(err.message || 'Some changes didn’t save');
    }
  };

  const summary = useMemo(() => (item ? summarizeItem(item.records, ...inContainers) : null), [item, inContainers]);
  const records = useMemo(() => [...(item?.records ?? [])].sort((a, b) =>
    recordKind(a).localeCompare(recordKind(b)) || unitLabel(a).localeCompare(unitLabel(b))), [item]);

  // Where the pieces are, place by place (#186, Cameron 10-11): a lot split across places
  // shows each; home pieces are "Not checked out" unless all came back on a return scan.
  // In maintenance, at its maintenance location; flagged pieces say so (#186 step 4).
  const whereTheyAre = useMemo(() => whereTheyAreLines(places), [places]);

  const header = (
    <AppHeader
      organization={organization}
      user={user}
      userRole={userRole}
      currentRoute="asset-list"
      onSwitchOrganization={onSwitchOrganization}
      onEditProfile={onEditProfile}
      onLogout={onLogout}
    />
  );

  if (loadError || !item || !summary) {
    return (
      <div className="min-h-screen bg-gray-50">
        {header}
        <PageHeader back={{ label: 'Back to Items', onClick: onBack }} title="Item" />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          {loadError ? (
            <>
              <Alert variant="destructive"><AlertDescription>{loadError}</AlertDescription></Alert>
              {loadError !== ITEM_NOT_FOUND_MESSAGE && <Button variant="outline" onClick={load} className="mt-4">Retry</Button>}
            </>
          ) : (
            <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          )}
        </div>
      </div>
    );
  }

  const addButton = (variant: 'primary' | 'ghost') => canEdit && (
    variant === 'primary' ? (
      <Button onClick={() => onAddRecord(item.id)} className="bg-sky-700 hover:bg-sky-800 text-white">
        <Plus className="w-4 h-4" />Add unit or lot
      </Button>
    ) : (
      <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground" onClick={() => onAddRecord(item.id)}>
        <Plus className="w-3.5 h-3.5" />Add unit or lot
      </Button>
    )
  );

  return (
    <div className="min-h-screen bg-gray-50">
      {header}
      <PageHeader
        back={{ label: 'Back to Items', onClick: onBack }}
        title={item.manufacturer_model}
        className={editing ? 'bg-sky-50 border-b-2 border-sky-700' : undefined}
        badge={
          <>
            {item.category && <Badge variant="secondary">{item.category}</Badge>}
            {item.type && <Badge variant="outline" className="bg-sky-50 text-sky-700 border-sky-200">{item.type}</Badge>}
          </>
        }
        actions={canEdit && (editing ? (
          <>
            <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-sky-800">Editing</span>
            {saveState !== 'idle' && <EditSaveStatus state={saveState} />}
            <Button onClick={done} className="bg-sky-700 hover:bg-sky-800 text-white"><Check className="w-4 h-4" />Done</Button>
          </>
        ) : (
          <>
            <Button variant="outline" onClick={startEditing}><Pencil className="w-4 h-4" />Edit</Button>
            <Button variant="outline" onClick={handleDelete} disabled={!!deleteBlocked} title={deleteBlocked ?? undefined}
              className="text-red-600 hover:text-red-700 border-red-200 hover:bg-red-50">
              <Trash2 className="w-4 h-4" />Delete item
            </Button>
            {addButton('primary')}
          </>
        ))}
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          <GigSection title="Details" className="lg:col-span-2">
            {editing ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5 md:col-span-2">
                  <Label htmlFor="item-model">Manufacturer &amp; model</Label>
                  <Input id="item-model" value={form.manufacturer_model} onChange={(e) => change('manufacturer_model', e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="item-category">Category</Label>
                  <Input id="item-category" value={form.category} onChange={(e) => change('category', e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="item-type">Type</Label>
                  <Input id="item-type" value={form.type ?? ''} onChange={(e) => change('type', e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="item-insurance">Insurance class</Label>
                  <Input id="item-insurance" value={form.insurance_class ?? ''} onChange={(e) => change('insurance_class', e.target.value)} />
                </div>
                <div className="space-y-1.5 md:col-span-2">
                  <Label htmlFor="item-description">Notes</Label>
                  <Textarea id="item-description" rows={3} value={form.description ?? ''} onChange={(e) => change('description', e.target.value)} />
                </div>
                <p className="md:col-span-2 text-xs text-muted-foreground">
                  {summary.units + summary.lots === 1
                    ? 'These apply to this item’s one unit or lot.'
                    : `These apply to all ${summary.units + summary.lots} units and lots of this item.`}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-3">
                <RecordField label="Manufacturer & model">{item.manufacturer_model}</RecordField>
                <RecordField label="Category">{item.category}</RecordField>
                <RecordField label="Type">{item.type}</RecordField>
                <RecordField label="Insurance class">{item.insurance_class}</RecordField>
                <div className="md:col-span-2"><RecordField label="Notes">{item.description}</RecordField></div>
              </div>
            )}
          </GigSection>

          <GigSection title="Inventory">
            <div className="grid grid-cols-3 gap-3">
              <div><div data-testid="owned" className="text-2xl tabular-nums text-gray-900">{summary.owned}</div><div className="text-xs text-gray-600">Owned</div></div>
              <div><div data-testid="available" className="text-2xl tabular-nums text-gray-900">{summary.available}</div><div className="text-xs text-gray-600">Available</div></div>
              <div><div data-testid="in-maintenance" className="text-2xl tabular-nums text-gray-900">{summary.inMaintenance}</div><div className="text-xs text-gray-600">In maintenance</div></div>
            </div>
            <div className="mt-1 space-y-1.5 border-t pt-2.5 text-sm">
              <div className="flex justify-between"><span className="text-gray-600">Total value</span><span className="font-medium tabular-nums">{money(summary.totalValue)}</span></div>
              {summary.inContainers > 0 && (
                <div className="flex justify-between"><span className="text-gray-600">In container kits</span><span className="tabular-nums">{summary.inContainers}</span></div>
              )}
              {summary.missing > 0 && (
                <div className="flex justify-between"><span className="text-gray-600">Written off</span><span className="tabular-nums text-rose-700">{`${summary.missing} missing`}</span></div>
              )}
              {whereTheyAre.length > 0 && (
                <div className="flex justify-between gap-4">
                  <span className="text-gray-600">Where they are</span>
                  <span className="text-right text-xs leading-5">
                    {whereTheyAre.map((line, i) => <div key={i}>{line}</div>)}
                  </span>
                </div>
              )}
            </div>
          </GigSection>

          <GigSection
            title="Units and lots"
            summary={[summary.units && `${summary.units} ${summary.units === 1 ? 'unit' : 'units'}`, summary.lots && `${summary.lots} ${summary.lots === 1 ? 'lot' : 'lots'}`, realKitCount > 0 && `in ${plural(realKitCount, 'kit')}`].filter(Boolean).join(' · ')}
            actions={<>{<ColumnsPicker columns={UNIT_COLUMNS} isVisible={columns.isVisible} toggle={columns.toggle} />}{!editing && addButton('ghost')}</>}
            className="lg:col-span-3"
          >
            <div className="rounded-md border bg-white overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/30 text-left text-xs font-semibold">
                    <th className="px-3 py-2.5"><span className="sr-only">Kind</span></th>
                    <th className="px-3 py-2.5">Tag #</th>
                    {show('serial') && <th className="px-3 py-2.5">Serial #</th>}
                    <th className="px-2 py-2.5 text-right">Qty</th>
                    {show('status') && <th className="px-3 py-2.5">Status</th>}
                    {show('location') && <th className="px-3 py-2.5">Location</th>}
                    {show('kits') && <th className="px-3 py-2.5">Used in kits</th>}
                    {show('purchase') && <th className="px-3 py-2.5">Purchase</th>}
                    {show('cost') && <th className="px-2 py-2.5 text-right">Cost</th>}
                    {show('replacement') && <th className="px-2 py-2.5 text-right">Replacement</th>}
                    {show('recovery') && <th className="px-3 py-2.5">Recovery</th>}
                  </tr>
                </thead>
                <tbody>
                  {records.map((r) => {
                    const t = tracking.get(r.id);
                    const kind = recordKind(r);
                    const inKits = kitsOf.get(r.id) ?? [];
                    return (
                      <tr key={r.id} onClick={() => onViewAsset(r.id)} className="cursor-pointer border-b last:border-0 hover:bg-muted/30">
                        <td className="px-3 py-2 w-16"><KindPill kind={kind} /></td>
                        <td className="px-3 py-2 whitespace-nowrap font-mono text-[13px]">
                          {r.tag_number?.trim() ? (
                            <span className="inline-flex items-center gap-1.5"><Tag className="h-3.5 w-3.5 text-sky-700" aria-hidden />{r.tag_number}</span>
                          ) : kind === 'lot' ? (
                            <span className="inline-flex items-center gap-1.5 font-sans text-[13px] font-medium text-amber-900"><Layers className="h-3.5 w-3.5 text-amber-700" aria-hidden />{`Lot of ${r.quantity ?? 1}${r.status === 'Missing' ? ' · Missing' : ''}`}</span>
                          ) : <span className="text-muted-foreground">—</span>}
                        </td>
                        {show('serial') && <td className="px-3 py-2 whitespace-nowrap font-mono text-[13px] text-gray-700">{r.serial_number || <span className="text-muted-foreground">—</span>}</td>}
                        <td className="px-2 py-2 text-right tabular-nums">{r.quantity ?? 1}</td>
                        {show('status') && <td className="px-3 py-2"><StatusBadge status={r.status} /></td>}
                        {show('location') && (
                          <td className="px-3 py-2">
                            {t ? (
                              <span className="inline-flex items-center gap-2">
                                <TrackingStatusBadge status={t.status} />
                                {t.location && <span className="text-xs max-w-[10rem] truncate" title={t.location}>{t.location}</span>}
                              </span>
                            ) : <span className="text-xs text-muted-foreground">Not tracked</span>}
                          </td>
                        )}
                        {show('kits') && (
                          <td className="px-3 py-2 text-xs">
                            {inKits.length === 0 ? <span className="text-muted-foreground">—</span> : (
                              <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                {inKits.slice(0, KITS_SHOWN).map((k) => (
                                  <span key={k.id} className="inline-flex items-center gap-1">
                                    {onViewKit ? (
                                      <button type="button" className="p-0 text-left text-xs font-medium max-w-[14rem] truncate hover:text-sky-700 hover:underline" title={k.name} onClick={(e) => { e.stopPropagation(); onViewKit(k.id); }}>{k.name}</button>
                                    ) : <span className="font-medium max-w-[14rem] truncate" title={k.name}>{k.name}</span>}
                                    {k.any && <span className="text-muted-foreground" title="Counted by item, not tied to this unit or lot">(any)</span>}
                                  </span>
                                ))}
                                {inKits.length > KITS_SHOWN && (
                                  <span className="text-muted-foreground" title={inKits.slice(KITS_SHOWN).map((k) => k.name).join(', ')}>{`+${inKits.length - KITS_SHOWN} more`}</span>
                                )}
                              </span>
                            )}
                          </td>
                        )}
                        {show('purchase') && (
                          <td className="px-3 py-2 text-xs">
                            {(() => {
                              const text = [r.vendor, r.acquisition_date].filter(Boolean).join(' · ');
                              return text ? <span className="block max-w-[12rem] break-words" title={text}>{text}</span> : '—';
                            })()}
                          </td>
                        )}
                        {show('cost') && <td className="px-2 py-2 text-right text-xs tabular-nums">{r.item_cost != null ? money(Number(r.item_cost)) : '—'}</td>}
                        {show('replacement') && <td className="px-2 py-2 text-right text-xs tabular-nums">{r.replacement_value != null ? wholeMoney(Number(r.replacement_value)) : '—'}</td>}
                        {show('recovery') && <td className="px-3 py-2 text-xs whitespace-nowrap">{r.recovery_period || '—'}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </GigSection>
        </div>
      </div>
    </div>
  );
}
