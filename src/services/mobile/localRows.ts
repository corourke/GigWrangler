import { heldKey, scanInstant } from '../../utils/heldKey';
import type { OutboxItem } from '../../utils/idb/store';

type Row = {
  id?: string; gig_id: string; kit_id: string | null; asset_id: string | null; status: string; scanned_at: string;
  client_id?: string | null; pending?: boolean; synced?: boolean; [field: string]: unknown;
};

export type UnsentReason = 'failed' | 'orphan' | 'other-account';
/** A scan on the phone that the server doesn't have and that isn't going to get there by itself. Held, never deleted. */
export interface UnsentRow { reason: UnsentReason; row: Row; outbox_id?: number }

const keyOf = (r: { kit_id?: string | null; asset_id?: string | null; scanned_at?: string; status?: string }) =>
  `${r.kit_id ?? ''}|${r.asset_id ?? ''}|${scanInstant(r.scanned_at)}|${r.status}`;

const actorOf = (item: OutboxItem): string | null => item.actor_id ?? item.payload?.scanned_by ?? item.payload?.assigned_by ?? null;

/**
 * Which rows on the phone without a server id are real. A scan the phone made is a row here and a change in the outbox; it is the
 * gig's status only while that change is waiting to send (`pending`, shown as done with a small cloud). A row whose change gave up
 * (failed), belongs to another account, or has no change at all (an orphan) is not the status: it is held apart in `unsent` so
 * it can be looked at, resent or discarded by a person, and is never deleted here. A row the server already has (same client id,
 * or the same scan by gig, kit, record, time and status) is dropped as a duplicate.
 */
export function reconcileLocalRows(
  tracking: readonly Row[],
  outbox: readonly OutboxItem[],
  me?: string | null,
  held: readonly UnsentRow[] = [],
): { tracking: Row[]; unsent: UnsentRow[] } {
  const scans = outbox.filter((i) => i.type === 'INVENTORY_SCAN');
  const serverClientIds = new Set(tracking.filter((r) => r.id && r.client_id).map((r) => r.client_id as string));
  const serverKeys = new Set(tracking.filter((r) => r.id).map(keyOf));
  const kept: Row[] = [];
  const unsent: UnsentRow[] = [];

  for (const row of tracking) {
    if (row.id) { kept.push(row); continue; }
    // Sent: the server has it, and its row will replace this one at the next fetch. Until then this row is the truth, as done.
    if (row.synced) { if (!serverKeys.has(keyOf(row)) && !(row.client_id && serverClientIds.has(row.client_id))) kept.push(row); continue; }
    if ((row.client_id && serverClientIds.has(row.client_id)) || serverKeys.has(keyOf(row))) continue;
    const entry = scans.find((i) => i.payload?.gig_id === row.gig_id && (row.client_id
      ? i.payload?.client_id === row.client_id
      : !i.payload?.client_id && keyOf(i.payload) === keyOf(row)));
    if (!entry) { unsent.push({ reason: 'orphan', row }); continue; }
    if (me && actorOf(entry) !== me) { unsent.push({ reason: 'other-account', row, outbox_id: entry.id }); continue; }
    if (entry.failed) { unsent.push({ reason: 'failed', row, outbox_id: entry.id }); continue; }
    kept.push({ ...row, pending: true });
  }
  // What was held before stays held until a person deals with it, unless the server has it now.
  for (const h of held) {
    const r = h.row;
    if ((r.client_id && serverClientIds.has(r.client_id)) || serverKeys.has(keyOf(r))) continue;
    if (!unsent.some((u) => heldKey(u.row) === heldKey(r)) && !kept.some((k) => heldKey(k) === heldKey(r))) unsent.push(h);
  }
  return { tracking: kept, unsent };
}
