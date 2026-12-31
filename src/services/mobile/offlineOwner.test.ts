import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../utils/idb/store', () => ({ idbStore: { clearCaches: vi.fn().mockResolvedValue(undefined), adoptUnownedOutbox: vi.fn().mockResolvedValue(undefined) } }));

import { idbStore } from '../../utils/idb/store';
import { CACHED_ACCOUNT_KEY } from '../cachedAccount';
import { claimOfflineStore, releaseOfflineStore, OFFLINE_OWNER_KEY } from './offlineOwner';

// The phone's offline copy (gigs, packing lists, staff assignments, kits and equipment, and changes
// waiting to sync) belongs to one signed-in person at a time.
describe('offline store owner', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('the first time (no owner recorded, as after this update), clears the cached data but keeps queued changes', async () => {
    // Queued changes that aren't this person's are dropped when the outbox is processed.
    await claimOfflineStore('user-1');
    expect(idbStore.clearCaches).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(OFFLINE_OWNER_KEY)).toBe('user-1');
  });

  it('the first time, also adopts queued changes that name no one (queued by the older app on this phone)', async () => {
    await claimOfflineStore('user-1');
    expect(idbStore.adoptUnownedOutbox).toHaveBeenCalledWith('user-1');
  });

  it('never adopts anything once an owner is recorded', async () => {
    localStorage.setItem(OFFLINE_OWNER_KEY, 'user-1');
    await claimOfflineStore('user-2');
    await claimOfflineStore('user-2');
    expect(idbStore.adoptUnownedOutbox).not.toHaveBeenCalled();
  });

  it('keeps the store when the same person signs in again', async () => {
    localStorage.setItem(OFFLINE_OWNER_KEY, 'user-1');
    await claimOfflineStore('user-1');
    expect(idbStore.clearCaches).not.toHaveBeenCalled();
  });

  it("clears the cached data, never the queued changes, when someone else signs in (they may be real work; the other account's changes stay read-only)", async () => {
    localStorage.setItem(OFFLINE_OWNER_KEY, 'user-1');
    await claimOfflineStore('user-2');
    expect(idbStore.clearCaches).toHaveBeenCalledTimes(1);
    expect(Object.keys(idbStore)).not.toContain('clearAll');
    expect(localStorage.getItem(OFFLINE_OWNER_KEY)).toBe('user-2');
  });

  it('clears the cached data and forgets the owner on sign-out, but keeps the queued changes', async () => {
    localStorage.setItem(OFFLINE_OWNER_KEY, 'user-1');
    await releaseOfflineStore();
    expect(idbStore.clearCaches).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(OFFLINE_OWNER_KEY)).toBeNull();
  });

  it('still clears the cached data when the browser blocks storage', async () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    await claimOfflineStore('user-1');
    expect(idbStore.clearCaches).toHaveBeenCalledTimes(1);
    get.mockRestore();
  });

  it('sign out clears the saved account, so a signed-out phone has nothing to show', async () => {
    localStorage.setItem(CACHED_ACCOUNT_KEY, '{"user_id":"user-1"}');
    await releaseOfflineStore();
    expect(localStorage.getItem(CACHED_ACCOUNT_KEY)).toBeNull();
  });

  it('another person signing in clears the saved account; the same person keeps it', async () => {
    localStorage.setItem(OFFLINE_OWNER_KEY, 'user-1');
    localStorage.setItem(CACHED_ACCOUNT_KEY, '{"user_id":"user-1"}');
    await claimOfflineStore('user-1');
    expect(localStorage.getItem(CACHED_ACCOUNT_KEY)).not.toBeNull();
    await claimOfflineStore('user-2');
    expect(localStorage.getItem(CACHED_ACCOUNT_KEY)).toBeNull();
  });
});
