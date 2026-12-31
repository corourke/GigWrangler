import { idbStore } from '../../utils/idb/store';
import { clearCachedAccount } from '../cachedAccount';

/**
 * The phone's offline copy (gigs, packing lists, staff assignments, kits and equipment, day-of-show
 * sheets, and changes waiting to sync) belongs to one signed-in person at a time. Claimed at sign-in: cleared first if
 * someone else had it (only the cached data if no owner was recorded). The cached data is cleared again at sign-out; queued changes never are.
 */
export const OFFLINE_OWNER_KEY = 'gw.offlineOwner';

function readOwner(): string | null {
  try {
    return localStorage.getItem(OFFLINE_OWNER_KEY);
  } catch {
    return null;
  }
}

function writeOwner(userId: string | null) {
  try {
    if (userId) localStorage.setItem(OFFLINE_OWNER_KEY, userId);
    else localStorage.removeItem(OFFLINE_OWNER_KEY);
  } catch {
    // Storage blocked: the store is cleared at every sign-in instead.
  }
}

export async function claimOfflineStore(userId: string): Promise<void> {
  const owner = readOwner();
  if (owner === userId) return;
  if (owner) {
    clearCachedAccount();
    // Someone else's cached data is none of this person's. Their queued changes are not deleted: they may be real work, and
    // they stay on the phone as "Another account" (never sent as this person) until their owner signs in again.
    await idbStore.clearCaches();
  } else {
    clearCachedAccount();
    // No owner recorded (the first sign-in after this update, or storage blocked): the cached data
    // goes. Queued changes stay: those that name no one were queued on this phone by the older app,
    // and are adopted by the person signed in now; any naming someone else are dropped when the
    // outbox is processed (offlineSyncService.processOutbox).
    await idbStore.clearCaches();
    await idbStore.adoptUnownedOutbox(userId);
  }
  writeOwner(userId);
}

export async function releaseOfflineStore(): Promise<void> {
  clearCachedAccount();
  // The cached data goes; queued changes stay, so a scan made offline survives signing out and is sent when its owner signs in.
  await idbStore.clearCaches();
  writeOwner(null);
}
