import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { offlineSyncService, OUTBOX_CHANGED_EVENT, OUTBOX_SYNCED_EVENT, type ChangeState, type ChangeView } from '../../services/mobile/offlineSync.service';
import { buildDiagnostic } from '../../services/mobile/outboxDiagnostic';
import { canAct, discardChange, discardUnsent, retryChange, retryUnsent } from '../../services/mobile/pendingActions.service';
import { reconcileLocalRows, type UnsentRow } from '../../services/mobile/localRows';
import { heldKey, idbStore } from '../../utils/idb/store';
import { plural } from '../../utils/plural';
import type { UserRole } from '../../utils/supabase/types';

interface Props {
  userRole?: UserRole;
  organizationId?: string;
  onBack: () => void;
}

const STATE_LABEL: Record<ChangeState, string> = {
  waiting: 'Waiting to send',
  failed: "Couldn't send",
  'other-account': 'Another account',
  'signed-out': 'Sign in to send',
};
const STATE_STYLE: Record<ChangeState, string> = {
  waiting: 'border-amber-200 bg-amber-50 text-amber-800',
  failed: 'border-red-200 bg-red-50 text-red-700',
  'other-account': 'border-gray-300 bg-gray-50 text-gray-700',
  'signed-out': 'border-gray-300 bg-gray-50 text-gray-700',
};

const KIND_LABEL: Record<string, string> = {
  INVENTORY_SCAN: 'Scan', INVENTORY_CLEAR: 'Uncheck', INVENTORY_NOTE_UPDATE: 'Note', ASSET_STATUS_UPDATE: 'Status change',
  MAINTENANCE_SEND: 'To maintenance', MAINTENANCE_RETURN: 'Back from maintenance', MAINTENANCE_UPDATE: 'Maintenance details',
  KIT_ASSIGNMENT_ADD: 'Kit added to the gig', KIT_ASSIGNMENT_REMOVE: 'Kit removed from the gig', GIG_KIT_PLAN_ADD: 'Kit planned',
  GIG_KIT_PLAN_REMOVE: 'Kit unplanned', GIG_LOOSE_LINE_SET: 'Loose items', GIG_LOOSE_LINE_REMOVE: 'Loose items', CREW_ARRIVAL: 'Arrival time',
  RECEIPT_UPLOAD: 'Receipt', STAFF_ASSIGNMENT_UPDATE: 'Staff reply', BIO_ENROLL: 'Device',
};

/** What was scanned: the item (and how many) on one line, the box it is in on its own, so neither is ever cut. */
interface Labels { gig: string | null; what: string; box?: string | null }

/**
 * What a change is for, in words, from the packing list kept on this phone for its gig: the item scanned, how many and the box
 * it is in ("20' XLR ×10 · in Cable Box"), a unit by name and tag, or a whole box ("Cable Box (whole box)").
 */
function labelsFor(change: ChangeView, lists: Map<string, any>): Labels {
  const p = change.item.payload ?? {};
  const list = p.gig_id ? lists.get(p.gig_id) : null;
  const kit = (list?.kits ?? []).map((a: any) => a.kit).find((k: any) => k?.id === p.kit_id);
  const gig = list?.gig_title ?? null;
  const fallback = KIND_LABEL[change.item.type] ?? change.item.type;
  if (!p.asset_id) {
    // A kit-level row: the box as a whole (a container's scan writes its own row and one for every line in it).
    return { gig, what: kit?.name ? (kit.is_container ? `${kit.name} (whole box)` : kit.name) : fallback };
  }
  const inKit = kit?.name ? `in ${kit.name}` : null;
  const qty = Math.max(1, Number(p.quantity ?? 1) || 1);
  if (list) {
    // A unit or lot named on a line of a kit.
    for (const a of (list.kits ?? []).flatMap((x: any) => [...(x.kit?.assets ?? []), ...(x.kit?.direct_assets ?? [])])) {
      if ((a.asset_id ?? a.asset?.id) === p.asset_id && a.asset?.manufacturer_model) {
        const tag = a.asset.tag_number ? ` (${a.asset.tag_number})` : '';
        return { gig, what: `${a.asset.manufacturer_model}${tag}${qty > 1 ? ` ×${qty}` : ''}`, box: inKit };
      }
    }
    // A lot that fills an "any" line: the line's item.
    for (const [itemId, records] of Object.entries(list.item_records ?? {}) as [string, any[]][]) {
      const r = records.find((x) => x.id === p.asset_id);
      if (!r) continue;
      const line = (kit?.any_lines ?? []).find((l: any) => l.item_id === itemId);
      const name = line?.item_name ?? r.manufacturer_model ?? null;
      if (name) return { gig, what: `${name} ×${qty}`, box: inKit };
    }
    const extra = list.extra_assets?.[p.asset_id]?.manufacturer_model;
    if (extra) return { gig, what: `${extra}${qty > 1 ? ` ×${qty}` : ''}`, box: inKit };
  }
  return { gig, what: kit?.name ?? fallback };
}

const isInactive = (list: any, organizationId?: string) =>
  !!organizationId && (list?.participants ?? []).some((p: any) => p.organization_id === organizationId && p.inactive);

const ago = (ms: number) => {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
};

const DISCARD_CONFIRM = "Discard this scan? It is removed from this phone and will never be sent. This can't be undone.";

/**
 * Pending scans: every change queued on this phone that has not reached the server, and why (waiting, couldn't send, another
 * account's). Looking never sends, retries, changes or removes anything: Retry and Discard act only when a person presses them
 * (Discard asks first). An Admin sees every change on the phone and may discard any; the scanner may retry or discard their own;
 * a Viewer, or an Inactive organization on the gig, may do neither. "Copy diagnostic" puts counts and error codes (no names) on
 * the clipboard to send for help.
 */
export default function PendingScansScreen({ userRole, organizationId, onBack }: Props) {
  const [view, setView] = useState<{ me: string | null; changes: ChangeView[] } | null>(null);
  const [labels, setLabels] = useState<Map<number, Labels>>(new Map());
  const [heldRows, setHeldRows] = useState<{ reason: string; row: any; what: string; box?: string | null; gig: string | null; unsent: UnsentRow; inactive: boolean }[]>([]);
  const [inactiveGigs, setInactiveGigs] = useState<Set<string>>(new Set());
  const [lists, setLists] = useState<any[]>([]);

  const load = useCallback(async () => {
    try {
      const next = await offlineSyncService.reviewChanges();
      setView(next);
      const lists = new Map<string, any>();
      for (const gigId of new Set(next.changes.map((c) => c.item.payload?.gig_id).filter(Boolean) as string[])) {
        try { lists.set(gigId, await idbStore.getPackingList(gigId)); } catch { /* names are a courtesy */ }
      }
      setInactiveGigs(new Set([...lists].filter(([, l]) => isInactive(l, organizationId)).map(([id]) => id)));
      setLabels(new Map(next.changes.map((c) => [c.item.id as number, labelsFor(c, lists)])));
      // Scans held as not synced: on the phone, but not on the server and no change waiting to send them (read-only here).
      // Each list is read as the Inventory screen reads it (its rows checked against the outbox), so what that screen counts as
      // couldn't send is what is listed here.
      const outbox = ((await idbStore.getOutbox?.()) ?? []) as any[];
      const all = ((await idbStore.getAllPackingLists?.()) ?? []).map((l: any) => {
        if (!l?.tracking) return l;
        return { ...l, unsent: reconcileLocalRows(l.tracking, outbox, next.me, l.unsent ?? []).unsent };
      });
      setLists(all);
      // Scans parked when the cached data was cleared (sign-out) belong here too, until their gig's list is fetched again.
      const inLists = new Set(all.flatMap((l: any) => (l?.unsent ?? []).map((u: any) => heldKey(u.row))));
      const parked = ((await idbStore.getAllHeldScans?.()) ?? []).filter((u: any) => !inLists.has(heldKey(u.row)));
      const sources = [...all, ...(parked.length ? [{ unsent: parked }] : [])];
      setHeldRows(sources.flatMap((l: any) => (l?.unsent ?? []).map((u: any) => {
        const asChange = { item: { type: 'INVENTORY_SCAN', payload: { ...u.row, gig_id: u.row.gig_id } }, state: 'failed' } as unknown as ChangeView;
        const lab = labelsFor(asChange, new Map([[u.row.gig_id, l]]));
        return { reason: u.reason, row: u.row, what: lab.what, box: lab.box, gig: lab.gig, unsent: u as UnsentRow, inactive: isInactive(l, organizationId) };
      })));
    } catch (error) {
      console.error('Could not read the pending changes:', error);
      setView({ me: null, changes: [] });
    }
  }, [organizationId]);

  useEffect(() => {
    void load();
    window.addEventListener(OUTBOX_SYNCED_EVENT, load);
    window.addEventListener(OUTBOX_CHANGED_EVENT, load);
    return () => {
      window.removeEventListener(OUTBOX_SYNCED_EVENT, load);
      window.removeEventListener(OUTBOX_CHANGED_EVENT, load);
    };
  }, [load]);

  const isAdmin = userRole === 'Admin';
  const shown = (view?.changes ?? []).filter((c) => isAdmin || c.state !== 'other-account');
  const held = heldRows;

  const me = view?.me ?? null;
  const rights = (actor: string | null | undefined, inactive: boolean) => canAct({ actor_id: actor }, { role: userRole, me, inactive });
  const run = async (what: () => Promise<void>, failure: string) => {
    try { await what(); } catch (error) { console.error(failure, error); toast.error(failure); }
    await load();
  };
  const discard = (what: () => Promise<void>) => {
    if (!window.confirm(DISCARD_CONFIRM)) return;
    void run(what, "Couldn't discard. Nothing was removed.");
  };

  const copy = async () => {
    const text = buildDiagnostic(shown, { now: Date.now(), online: typeof navigator === 'undefined' ? true : navigator.onLine, signedIn: !!view?.me, lists });
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Diagnostic copied');
    } catch {
      toast.error("Couldn't copy. Select the text and copy it by hand.");
    }
  };

  return (
    <div className="space-y-4 pb-20">
      <div className="flex items-center gap-3">
        <Button variant="outline" size="icon" aria-label="Back" onClick={onBack}><ArrowLeft className="w-4 h-4" /></Button>
        <div>
          <h1 className="text-lg font-bold text-gray-900">Pending scans</h1>
          <p className="text-sm text-gray-600">Changes on this phone that have not reached the server</p>
        </div>
      </div>

      {view && (
        <Button variant="outline" className="w-full h-11" onClick={() => void copy()}>
          <Copy className="w-4 h-4 mr-2" />Copy diagnostic
        </Button>
      )}
      {view && <p className="text-xs text-muted-foreground">If a total looks wrong, copy the diagnostic from the phone that shows it. It holds counts only, no names.</p>}

      {view && shown.length === 0 && held.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing is waiting to send.</p>
      ) : (
        <ul className="space-y-2">
          {shown.map((c) => {
            const l = labels.get(c.item.id as number);
            const tries = c.item.attempts ?? 0;
            return (
              <li key={c.item.id} className="rounded-lg border p-3 text-sm space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium break-words">{l?.what ?? KIND_LABEL[c.item.type] ?? c.item.type}</p>
                    {l?.box && <p className="text-xs text-muted-foreground break-words">{l.box}</p>}
                    {l?.gig && <p className="text-xs text-muted-foreground break-words">{l.gig}</p>}
                  </div>
                  <Badge variant="outline" className={`shrink-0 text-[10px] ${STATE_STYLE[c.state]}`}>{STATE_LABEL[c.state]}</Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {[KIND_LABEL[c.item.type] ?? c.item.type, c.item.payload?.status, c.item.payload?.quantity > 1 ? `× ${c.item.payload.quantity}` : null, ago(Date.now() - c.item.timestamp)]
                    .filter(Boolean).join(' · ')}
                  {tries > 0 ? ` · ${plural(tries, 'try', 'tries')}` : ''}
                </p>
                {c.item.last_error && <p className="text-xs text-red-700 break-words">{`Last error: ${c.item.last_error}`}</p>}
                {(() => {
                  const can = rights(c.item.actor_id ?? c.item.payload?.scanned_by, inactiveGigs.has(c.item.payload?.gig_id));
                  return (can.retry || can.discard) && (
                    <div className="flex gap-2 pt-1">
                      {can.retry && <Button variant="outline" size="sm" className="h-9" onClick={() => void run(() => retryChange(c.item), "Couldn't retry.")}>Retry</Button>}
                      {can.discard && <Button variant="outline" size="sm" className="h-9 text-red-700" onClick={() => discard(() => discardChange(c.item))}>Discard</Button>}
                    </div>
                  );
                })()}
              </li>
            );
          })}
        </ul>
      )}

      {held.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">Not synced</h2>
          <p className="text-xs text-muted-foreground">Scans on this phone that the server does not have and that nothing is waiting to send. They are not counted as done, and nothing has been deleted.</p>
          <ul className="space-y-2">
            {held.map((h, i) => (
              <li key={`${heldKey(h.row)}|${i}`} className="rounded-lg border p-3 text-sm space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium break-words">{h.what}</p>
                    {h.box && <p className="text-xs text-muted-foreground break-words">{h.box}</p>}
                    {h.gig && <p className="text-xs text-muted-foreground break-words">{h.gig}</p>}
                  </div>
                  <Badge variant="outline" className={`shrink-0 text-[10px] ${STATE_STYLE.failed}`}>Not synced</Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {[h.row.status, h.row.quantity > 1 ? `× ${h.row.quantity}` : null, ago(Date.now() - Date.parse(h.row.scanned_at))].filter(Boolean).join(' · ')}
                </p>
                <p className="text-xs text-red-700">
                  {h.reason === 'failed' ? 'Gave up sending this scan.' : h.reason === 'other-account' ? "Another account's scan." : 'No change is waiting to send this scan: it never reached the server.'}
                </p>
                {(() => {
                  const can = rights(h.row.scanned_by ?? h.row.actor_id, h.inactive);
                  return (can.retry || can.discard) && (
                    <div className="flex gap-2 pt-1">
                      {can.retry && <Button variant="outline" size="sm" className="h-9" onClick={() => void run(() => retryUnsent(h.row.gig_id, h.unsent), "Couldn't retry.")}>Retry</Button>}
                      {can.discard && <Button variant="outline" size="sm" className="h-9 text-red-700" onClick={() => discard(() => discardUnsent(h.row.gig_id, h.unsent))}>Discard</Button>}
                    </div>
                  );
                })()}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
