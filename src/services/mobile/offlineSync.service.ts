import { getSupabase } from '../base/dataAccess';
import { idbStore, OutboxItem } from '../../utils/idb/store';
import { toast } from 'sonner';

const supabase = getSupabase();

/** Fired on the window when the outbox has sent something, so a screen showing "waiting to send" can refresh. */
export const OUTBOX_SYNCED_EVENT = 'gigwrangler:outbox-synced';

/** Fired when a change is queued, so a banner showing what is waiting can refresh. */
export const OUTBOX_CHANGED_EVENT = 'gigwrangler:outbox-changed';

type SyncHandler = (payload: any) => Promise<void>;

const syncHandlers: Record<string, SyncHandler> = {};

// Something added at pack-out on its own has no kit (kit_id null), and a unit or lot may have no item: those
// are asked as IS NULL. `kit_id=eq.null` is refused by the database (not a uuid), so the change never synced.
const getLatestTrackingQuery = (payload: any) => {
  let query = supabase
    .from('inventory_tracking')
    .select('id, scanned_at, created_at, status, scanned_by, notes')
    .eq('gig_id', payload.gig_id)
    .order('scanned_at', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(1);

  query = payload.kit_id ? query.eq('kit_id', payload.kit_id) : query.is('kit_id', null);
  query = payload.asset_id ? query.eq('asset_id', payload.asset_id) : query.is('asset_id', null);

  return query;
};

export function registerSyncHandler(type: string, handler: SyncHandler) {
  syncHandlers[type] = handler;
}

/** The registered handlers, by change type (the null-id sweep test runs each). */
export const getSyncHandlers = (): Readonly<Record<string, SyncHandler>> => syncHandlers;

registerSyncHandler('INVENTORY_SCAN', async (payload: any) => {
  const { error } = await supabase
    .from('inventory_tracking')
    .insert({
      organization_id: payload.organization_id,
      gig_id: payload.gig_id,
      kit_id: payload.kit_id,
      asset_id: payload.asset_id ?? null,
      status: payload.status,
      scanned_at: payload.scanned_at,
      scanned_by: payload.scanned_by,
      client_id: payload.client_id ?? null,
      notes: payload.notes ?? null,
      location: payload.location ?? null,
      // How many of the unit or lot are there as of this scan (#185); 1 for a unit.
      quantity: Math.max(1, Math.floor(Number(payload.quantity ?? 1)) || 1),
    });

  // Already recorded: an earlier try got through but its reply was lost.
  if ((error as any)?.code === '23505' && payload.client_id) return;
  if (error) {
    throw error;
  }
});

registerSyncHandler('INVENTORY_CLEAR', async (payload: any) => {
  if (payload.record_id) {
    const { error } = await supabase
      .from('inventory_tracking')
      .delete()
      .eq('id', payload.record_id);

    if (error) {
      throw error;
    }
    return;
  }

  const { data: latest, error: latestError } = await getLatestTrackingQuery(payload).maybeSingle();

  if (latestError) {
    throw latestError;
  }

  if (!latest?.id) {
    return;
  }

  const { error } = await supabase
    .from('inventory_tracking')
    .delete()
    .eq('id', latest.id);

  if (error) {
    throw error;
  }
});

// Nothing queues this any more: a note is a new row (INVENTORY_SCAN, #246). Kept so a note queued
// by an earlier version of the app still syncs instead of sitting in the outbox.
registerSyncHandler('INVENTORY_NOTE_UPDATE', async (payload: any) => {
  const recordId = payload.record_id;

  if (recordId) {
    const { error } = await supabase
      .from('inventory_tracking')
      .update({ notes: payload.notes ?? null })
      .eq('id', recordId);

    if (error) {
      throw error;
    }
    return;
  }

  const { data: latest, error: latestError } = await getLatestTrackingQuery(payload).maybeSingle();

  if (latestError) {
    throw latestError;
  }

  if (!latest?.id) {
    return;
  }

  const { error } = await supabase
    .from('inventory_tracking')
    .update({ notes: payload.notes ?? null })
    .eq('id', latest.id);

  if (error) {
    throw error;
  }
});

registerSyncHandler('ASSET_STATUS_UPDATE', async (payload: any) => {
  const { error } = await supabase.rpc('update_asset_status', {
    p_asset_id: payload.asset_id,
    p_status: payload.status,
  });

  // Refused (not allowed, e.g. Staff bringing back written-off equipment; or not possible for the
  // record as it is now, e.g. already flagged for maintenance, #186): a retry won't change that,
  // so say why and drop it rather than retrying it silently forever.
  if ((error as any)?.code === '42501' || (error as any)?.code === '22023') {
    toast.error(`Status not changed: ${(error as any).message}`);
    return;
  }
  if (error) {
    throw error;
  }
});

// Maintenance from the phone (#186 step 3): send (with the gig: still out, it's only flagged until
// it comes home), return to service (or cancel a flag), and edit the details. Older phones still
// queue ASSET_STATUS_UPDATE, above, which the database routes too. A refusal won't change on a
// retry, so say why and drop it.
const maintenanceCall = (fn: string, args: (payload: any) => Record<string, unknown>, what: string) =>
  async (payload: any) => {
    const { error } = await supabase.rpc(fn as any, args(payload) as any);
    if ((error as any)?.code === '42501' || (error as any)?.code === '22023') {
      toast.error(`${what}: ${(error as any).message}`);
      return;
    }
    if (error) throw error;
  };

registerSyncHandler('MAINTENANCE_SEND', maintenanceCall('send_to_maintenance', (p) => ({
  p_asset_id: p.asset_id,
  p_quantity: p.quantity,
  p_notes: p.notes ?? null,
  p_location: p.location ?? null,
  p_expected_back: p.expected_back ?? null,
  p_gig_id: p.gig_id ?? null,
}), 'Not sent to maintenance'));

registerSyncHandler('MAINTENANCE_RETURN', maintenanceCall('return_to_service', (p) => ({
  p_asset_id: p.asset_id,
}), 'Not returned to service'));

registerSyncHandler('MAINTENANCE_UPDATE', maintenanceCall('update_maintenance', (p) => ({
  p_asset_id: p.asset_id,
  p_notes: p.notes ?? null,
  p_location: p.location ?? null,
  p_expected_back: p.expected_back ?? null,
}), 'Maintenance details not saved'));

// A kit added at pack-out (#185): a flagged assignment. Already there (a retry) counts as done;
// refused (not allowed, or the kit is gone) won't change on a retry, so say why and drop it.
registerSyncHandler('KIT_ASSIGNMENT_ADD', async (payload: any) => {
  const { error } = await (supabase.from('gig_kit_assignments') as any).insert(payload);
  if ((error as any)?.code === '23505') return;
  if ((error as any)?.code === '42501') {
    toast.error(`Kit not added to the gig: ${(error as any).message}`);
    return;
  }
  if (error) throw error;
});

// Removing a kit added at pack-out: only the adder's own flagged assignment.
// A kit added at pack-out, removed (#185 PR 2): the assignment, then every row the kit wrote at
// the gig (rows queued before this sync first, so they go too). A removal that's refused, or
// deletes nothing, keeps the rows: the next fetch shows the kit again.
registerSyncHandler('KIT_ASSIGNMENT_REMOVE', async (payload: any) => {
  // No kit named: nothing to remove (and `kit_id=eq.null` would only be refused).
  if (!payload.kit_id || !payload.organization_id || !payload.gig_id) return;
  const base = (supabase.from('gig_kit_assignments') as any)
    .delete()
    .eq('organization_id', payload.organization_id)
    .eq('gig_id', payload.gig_id)
    .eq('kit_id', payload.kit_id)
    .eq('added_at_pack_out', true);
  // An adder that isn't known is asked as IS NULL: `assigned_by=eq.null` is refused (not a uuid).
  const { data: removed, error } = await (payload.assigned_by ? base.eq('assigned_by', payload.assigned_by) : base.is('assigned_by', null))
    .select('id');
  if ((error as any)?.code === '42501' || (!error && (removed ?? []).length === 0)) {
    toast.error(`Kit not removed from the gig${error ? `: ${(error as any).message}` : '.'}`);
    return;
  }
  if (error) throw error;
  const { error: rowsError } = await supabase.from('inventory_tracking').delete()
    .eq('organization_id', payload.organization_id)
    .eq('gig_id', payload.gig_id)
    .eq('kit_id', payload.kit_id);
  if (rowsError) throw rowsError;
});

// A gig's plan (Stage 3): planned kits and the gig's loose items. Each change can be sent twice, and says what is wanted, not
// what to add: a kit already planned, a line already at that quantity, or a line already gone is done. A refusal that a retry
// won't change (not allowed, an organization made Inactive meanwhile, a kit, item or gig that is gone) is told and dropped.
const isRefusal = (error: any) => error?.code === '42501' || error?.code === '22023';

registerSyncHandler('GIG_KIT_PLAN_ADD', async (payload: any) => {
  if (!payload.kit_id || !payload.gig_id || !payload.organization_id) return;
  const { error } = await (supabase.from('gig_kit_assignments') as any).insert({
    organization_id: payload.organization_id, gig_id: payload.gig_id, kit_id: payload.kit_id,
    assigned_by: payload.assigned_by ?? null, added_at_pack_out: false,
  });
  if ((error as any)?.code === '23505') return;
  if (isRefusal(error)) {
    toast.error(`Kit not added to the gig: ${(error as any).message}`);
    return;
  }
  if ((error as any)?.code === '23503') {
    toast.error('That kit is no longer available');
    return;
  }
  if (error) throw error;
});

registerSyncHandler('GIG_KIT_PLAN_REMOVE', async (payload: any) => {
  if (!payload.kit_id || !payload.gig_id || !payload.organization_id) return;
  const { error } = await (supabase.from('gig_kit_assignments') as any)
    .delete()
    .eq('organization_id', payload.organization_id)
    .eq('gig_id', payload.gig_id)
    .eq('kit_id', payload.kit_id)
    .eq('added_at_pack_out', false)
    .select('id');
  if (isRefusal(error)) {
    toast.error(`Kit not removed from the gig: ${(error as any).message}`);
    return;
  }
  if (error) throw error;
  // Already gone counts as done. The kit's check-off rows go when the person chose that, either way.
  if (payload.clear_tracking) {
    const { error: rowsError } = await supabase.from('inventory_tracking').delete()
      .eq('organization_id', payload.organization_id)
      .eq('gig_id', payload.gig_id)
      .eq('kit_id', payload.kit_id);
    if (rowsError) throw rowsError;
  }
});

registerSyncHandler('GIG_LOOSE_LINE_SET', async (payload: any) => {
  const assetId: string | null = payload.asset_id || null;
  const itemId: string | null = payload.equipment_item_id || null;
  if (!payload.line_id || !payload.gig_id || !payload.organization_id || (!assetId && !itemId)) return;
  const quantity = Math.max(1, Math.floor(Number(payload.quantity)) || 1);
  // The hidden kit is made here, not when the change was queued: the phone may have been offline for days. Safe to call twice.
  const ensured = await (supabase as any).rpc('ensure_gig_loose_kit', { p_gig: payload.gig_id, p_org: payload.organization_id });
  if (isRefusal(ensured.error)) {
    toast.error(`Loose items weren't updated: ${ensured.error.message}`);
    return;
  }
  if (ensured.error) throw ensured.error;
  const kitId = ensured.data as string;
  // The line is looked up by the one id it has, never by a column that may be null.
  const found = await (supabase.from('kit_components') as any)
    .select('id, quantity')
    .eq('kit_id', kitId)
    .eq(assetId ? 'asset_id' : 'equipment_item_id', (assetId ?? itemId) as string)
    .maybeSingle();
  if (found.error) throw found.error;
  const written = found.data?.id
    ? await (supabase.from('kit_components') as any).update({ quantity }).eq('id', found.data.id)
    : await (supabase.from('kit_components') as any).insert({
      id: payload.line_id, kit_id: kitId, asset_id: assetId, equipment_item_id: itemId, quantity,
    });
  if (isRefusal(written.error)) {
    toast.error(`Loose items weren't updated: ${written.error.message}`);
    return;
  }
  if (written.error?.code === '23503') {
    toast.error("Loose items weren't updated: that equipment is no longer available");
    return;
  }
  if (written.error) throw written.error;
});

registerSyncHandler('GIG_LOOSE_LINE_REMOVE', async (payload: any) => {
  if (!payload.line_id || !payload.gig_id || !payload.organization_id) return;
  // includes gig-loose kits: this is the gig's own hidden kit
  const kit = await (supabase.from('kits') as any)
    .select('id')
    .eq('organization_id', payload.organization_id)
    .eq('loose_for_gig_id', payload.gig_id)
    .maybeSingle();
  if (kit.error) throw kit.error;
  if (!kit.data?.id) return; // nothing was ever added
  const { error } = await (supabase.from('kit_components') as any).delete().eq('id', payload.line_id).eq('kit_id', kit.data.id);
  if (isRefusal(error)) {
    toast.error(`Loose items weren't updated: ${(error as any).message}`);
    return;
  }
  if (error) throw error;
});

registerSyncHandler('STAFF_ASSIGNMENT_UPDATE', async (payload: any) => {
  // No assignment named: nothing to update (and `id=eq.null` would only be refused).
  if (!payload.assignmentId) return;
  const updateData: Record<string, any> = { status: payload.status };
  if (payload.status === 'Confirmed') {
    updateData.confirmed_at = new Date().toISOString();
  }
  const { error } = await supabase
    .from('gig_staff_assignments')
    .update(updateData)
    .eq('id', payload.assignmentId);

  if (error) {
    throw error;
  }
});

// Crew arrival times recorded or taken back while offline (#458). A refusal (a Manager or Admin set
// it, or the time is out of range) is told to the person and not retried.
registerSyncHandler('CREW_ARRIVAL', async (payload: any) => {
  const { gigId, userId, arrivedAt } = payload;
  let removedFromPhone = false;
  if (arrivedAt) {
    const { error } = await supabase
      .from('gig_crew_arrivals')
      .upsert({ gig_id: gigId, user_id: userId, arrived_at: arrivedAt }, { onConflict: 'gig_id,user_id' });
    if (error) {
      if ((error as any).code !== '42501') throw error;
      toast.error("Couldn't save the arrival. A manager may have set it.");
      removedFromPhone = true;
    }
  } else {
    const { error } = await supabase.from('gig_crew_arrivals').delete().eq('gig_id', gigId).eq('user_id', userId);
    if (error) throw error;
  }
  // The phone's copy of the sheet: no longer waiting to send.
  try {
    const cached: any = await idbStore.getDayOfShow(gigId);
    if (cached?.my_arrival?.pending) {
      await idbStore.putDayOfShow({
        ...cached,
        my_arrival: arrivedAt && !removedFromPhone ? { arrived_at: arrivedAt, by_manager: false } : null,
      });
    }
  } catch {
    /* the phone's copy is a convenience */
  }
});

// Receipts kept on the phone (mobile receipt capture, 11-10). Registered here so they sync from
// app start; the upload code loads only when one is sent.
registerSyncHandler('RECEIPT_UPLOAD', async (payload: any) => {
  const { sendQueuedReceipt } = await import('./receiptOutbox.service');
  await sendQueuedReceipt(payload);
});

/** The sync in progress, if any: a second call joins it rather than sending the same changes again. */
let running: Promise<void> | null = null;

/** After this many failed tries a change stops retrying and counts as one that couldn't sync. */
export const MAX_SYNC_ATTEMPTS = 5;

export async function currentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data?.session?.user?.id ?? null;
}

/** Who queued a change: stamped on it, or for an older one, its payload's scanner or adder. */
const actorOf = (item: OutboxItem): string | null =>
  item.actor_id ?? item.payload?.scanned_by ?? item.payload?.assigned_by ?? null;

/**
 * A request that never got an answer from the database (no connection, a timeout, the server unreachable), as against one the
 * database refused. The first says nothing about the change, so it never uses up the tries; the database's own errors carry a code.
 */
export function isTransportError(error: any): boolean {
  if (!error) return false;
  if (error instanceof TypeError) return true;
  const status = Number(error.status ?? error.statusCode ?? 0);
  if (status >= 500 || status === 408 || status === 429) return true;
  // A 5xx from the gateway (see gatewayFetch): the database never answered.
  if (/^HTTP_(408|429|50[234])$/.test(String(error.code ?? ''))) return true;
  if (error.code) return false;
  return /failed to fetch|network|timeout|timed out|offline|load failed|connection|fetch/i.test(String(error.message ?? error));
}

/**
 * A scan that was sent is the server's, but the phone's copy keeps its row (no server id yet) until the next fetch. Mark it, so
 * the screen reads a row with no change waiting as sent, not as one that never went. Best effort: the next fetch replaces it.
 */
async function markScanSent(item: OutboxItem): Promise<void> {
  if (item.type !== 'INVENTORY_SCAN') return;
  const gigId = item.payload?.gig_id;
  const clientId = item.payload?.client_id;
  if (!gigId || !clientId) return;
  try {
    const list = await idbStore.getPackingList(gigId);
    if (!list?.tracking?.some((r: any) => !r.id && r.client_id === clientId)) return;
    await idbStore.putPackingList(gigId, {
      ...list,
      tracking: list.tracking.map((r: any) => (!r.id && r.client_id === clientId ? { ...r, synced: true } : r)),
    });
  } catch (error) {
    console.error('Could not mark the scan sent on the phone:', error);
  }
}

/** How long a change waits after its n-th failed request: 30 s, doubling, up to 15 minutes. */
const backoffMs = (failures: number) => Math.min(15 * 60_000, 30_000 * 2 ** Math.max(0, failures - 1));

const describeError = (error: any) => {
  const code = error?.code ? `${error.code}: ` : '';
  return `${code}${String(error?.message ?? error)}`.slice(0, 300);
};

export type ChangeState = 'waiting' | 'failed' | 'other-account' | 'signed-out';
export interface ChangeView { item: OutboxItem; state: ChangeState }

export const offlineSyncService = {
  /**
   * Sends the signed-in person's queued changes. A change someone else queued on this device (or
   * one whose owner can't be told) is dropped without being sent. A change that fails
   * MAX_SYNC_ATTEMPTS times is marked failed and left alone, and the person is told how many
   * couldn't sync.
   */
  processOutbox(options: { force?: boolean } = {}): Promise<void> {
    if (!running) {
      running = this.sendOutbox(options).finally(() => { running = null; });
    }
    return running;
  },

  /** `force`: try changes that are waiting out a failed request now (coming back online, or a person asking). */
  async sendOutbox(options: { force?: boolean } = {}) {
    const outbox = await idbStore.getOutbox();
    if (outbox.length === 0) return;
    const me = await currentUserId();
    if (!me) return;

    let newlyFailed = 0;
    let failed = 0;
    let sent = 0;
    // A group whose change failed this pass: its later changes wait for the next one, so they can't land out of order.
    const held = new Set<string>();
    for (const item of outbox) {
      // Another account's change stays where it is: not sent as this person, and never deleted. It may be real work.
      if (actorOf(item) !== me) continue;
      if (item.failed) {
        failed += 1;
        continue;
      }
      if (item.group && held.has(item.group)) continue;
      if (!options.force && item.next_attempt_at && item.next_attempt_at > Date.now()) continue;
      try {
        await this.syncItem(item);
        // Mark the phone's copy first: between the two steps a read still sees the scan as sent, never as one that never went.
        await markScanSent(item);
        await idbStore.removeFromOutbox(item.id!);
        sent += 1;
      } catch (error) {
        console.error('Sync failed for item:', item, error);
        if (item.group) held.add(item.group);
        item.last_error = describeError(error);
        item.last_attempt_at = Date.now();
        if (isTransportError(error)) {
          // The request itself failed: wait, then try again, without using up one of the tries.
          item.transport_failures = (item.transport_failures || 0) + 1;
          item.next_attempt_at = Date.now() + backoffMs(item.transport_failures);
        } else {
          item.attempts = (item.attempts || 0) + 1;
          if (item.attempts >= MAX_SYNC_ATTEMPTS) {
            item.failed = true;
            newlyFailed += 1;
            failed += 1;
          }
        }
        await idbStore.updateOutboxItem(item);
      }
    }
    if (newlyFailed > 0) {
      toast.error(`${failed} change${failed === 1 ? '' : 's'} couldn't sync`);
    }
    if (sent > 0 && typeof window !== 'undefined') window.dispatchEvent(new Event(OUTBOX_SYNCED_EVENT));
  },

  async syncItem(item: OutboxItem) {
    const handler = syncHandlers[item.type];
    if (!handler) {
      console.warn('Unknown outbox item type:', item.type);
      return;
    }
    await handler(item.payload);
  },

  /** Queues a change for the signed-in person; a scan gets its own id, so a retry can't record it twice. */
  async queueTrackingUpdate(payload: any, type: OutboxItem['type'], options: { group?: string } = {}) {
    const me = await currentUserId();
    if (!me) throw new Error('Sign in again to save this change');
    const stamped = type === 'INVENTORY_SCAN' && !payload?.client_id
      ? { ...payload, client_id: crypto.randomUUID() }
      : payload;
    const id = await idbStore.addToOutbox({ type, payload: stamped, actor_id: me, ...(options.group ? { group: options.group } : {}) });
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(OUTBOX_CHANGED_EVENT));
    return id;
  },

  /**
   * Every change queued on this device and its state, whoever queued it, for the Pending scans screen. Reads only: nothing is sent,
   * changed or removed.
   */
  async reviewChanges(): Promise<{ me: string | null; changes: ChangeView[] }> {
    const me = await currentUserId();
    const all = await idbStore.getOutbox();
    const changes = all.map((item): ChangeView => ({
      item,
      state: !me ? 'signed-out' : actorOf(item) !== me ? 'other-account' : item.failed ? 'failed' : 'waiting',
    }));
    return { me, changes };
  },

  /** The signed-in person's queued changes, oldest first: of one group (a gig's plan), or all of them. */
  async listChanges(group?: string): Promise<OutboxItem[]> {
    const me = await currentUserId();
    if (!me) return [];
    return (await idbStore.getOutbox()).filter((i) => actorOf(i) === me && (!group || i.group === group));
  },

  /** How many of those are waiting to send, and how many gave up (couldn't sync). */
  async changeCounts(group?: string): Promise<{ waiting: number; failed: number }> {
    const changes = await this.listChanges(group);
    const failed = changes.filter((c) => c.failed).length;
    return { waiting: changes.length - failed, failed };
  }
};

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    offlineSyncService.processOutbox({ force: true });
  });
}
