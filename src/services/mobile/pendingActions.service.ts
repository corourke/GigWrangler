import { idbStore, type OutboxItem } from '../../utils/idb/store';
import { heldKey } from '../../utils/heldKey';
import { offlineSyncService } from './offlineSync.service';
import type { UnsentRow } from './localRows';
import type { UserRole } from '../../utils/supabase/types';

/**
 * Who may act on a stuck scan: an Admin may discard any change and retry their own (another account's can't be sent as someone
 * else); the person who scanned may retry or discard their own; a Viewer, no one signed in, or an Inactive organization, nothing.
 */
export function canAct(
  subject: { actor_id?: string | null },
  ctx: { role: UserRole | undefined | null; me: string | null; inactive: boolean },
): { retry: boolean; discard: boolean } {
  const none = { retry: false, discard: false };
  if (!ctx.me || ctx.inactive || !ctx.role || ctx.role === 'Viewer') return none;
  const own = !!subject.actor_id && subject.actor_id === ctx.me;
  if (ctx.role === 'Admin') return { retry: own, discard: true };
  return own ? { retry: true, discard: true } : none;
}

const isScan = (item: OutboxItem) => item.type === 'INVENTORY_SCAN';

/** Give a change its tries back and send it now. */
export async function retryChange(item: OutboxItem): Promise<void> {
  await idbStore.updateOutboxItem({
    ...item, attempts: 0, failed: false, transport_failures: 0, next_attempt_at: undefined,
  });
  await offlineSyncService.processOutbox({ force: true });
}

/** Take the change off the phone, and its scan out of the phone's copy of the gig. Asked for by a person, after a confirmation. */
export async function discardChange(item: OutboxItem): Promise<void> {
  await idbStore.removeFromOutbox(item.id!);
  const gigId = item.payload?.gig_id as string | undefined;
  const clientId = item.payload?.client_id as string | undefined;
  if (!isScan(item) || !gigId || !clientId) return;
  const list = await idbStore.getPackingList(gigId);
  if (!list) return;
  await idbStore.putPackingList(gigId, { ...list, tracking: (list.tracking || []).filter((r: any) => r.client_id !== clientId) });
}

/**
 * Send a held scan again. One whose change gave up is retried through that change; one with no change is queued again under its
 * own client id (so the server drops it if it did arrive) and put back as waiting.
 */
export async function retryUnsent(gigId: string, held: UnsentRow, change?: OutboxItem): Promise<void> {
  if (held.outbox_id != null && change) {
    await retryChange(change);
    return;
  }
  const list = await idbStore.getPackingList(gigId);
  const { pending: _pending, ...payload } = held.row as any;
  // One id for the scan, on the queued change and on the local copy, so the server's row (which carries it) matches the copy and
  // the scan is never listed again or sent twice under another id.
  const stamped = { ...payload, client_id: payload.client_id ?? crypto.randomUUID() };
  // Queue first: if it can't be queued the scan stays where it is, held.
  await offlineSyncService.queueTrackingUpdate(stamped, 'INVENTORY_SCAN');
  if (list) {
    await idbStore.putPackingList(gigId, {
      ...list,
      unsent: (list.unsent || []).filter((u: UnsentRow) => heldKey(u.row) !== heldKey(held.row)),
      tracking: [{ ...held.row, client_id: stamped.client_id, pending: true }, ...(list.tracking || [])],
    });
  }
  await idbStore.removeHeldScans([held.row]);
  await offlineSyncService.processOutbox({ force: true });
}

/** Throw a held scan away (and its change, if it has one). Asked for by a person, after a confirmation. */
export async function discardUnsent(gigId: string, held: UnsentRow): Promise<void> {
  if (held.outbox_id != null) await idbStore.removeFromOutbox(held.outbox_id);
  await idbStore.removeHeldScans([held.row]);
  const list = await idbStore.getPackingList(gigId);
  if (!list) return;
  await idbStore.putPackingList(gigId, { ...list, unsent: (list.unsent || []).filter((u: UnsentRow) => heldKey(u.row) !== heldKey(held.row)) });
}
