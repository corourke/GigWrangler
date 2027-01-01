import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import React from 'react';
import { useAuth } from './AuthContext';
import { AuthProvider } from './AuthProvider';
import { createClient } from '../utils/supabase/client';
import * as userService from '../services/user.service';
import { saveCachedAccount, CACHED_ACCOUNT_KEY } from '../services/cachedAccount';

// Faster sign-in load (#453): the person's data is asked for together with the two-factor check instead of after it. The
// answer is used only once the check lets the person through; every outcome is what it was when the requests ran one after another.

vi.mock('../utils/supabase/client', () => ({ createClient: vi.fn() }));
vi.mock('../services/mobile/offlineOwner', () => ({
  claimOfflineStore: vi.fn().mockResolvedValue(undefined),
  releaseOfflineStore: vi.fn().mockResolvedValue(undefined),
}));
import { claimOfflineStore } from '../services/mobile/offlineOwner';
vi.mock('../services/push.service', () => ({ releasePushOnSignOut: vi.fn().mockResolvedValue(undefined) }));

const getTwoFactorStatus = vi.fn();
vi.mock('../services/twoFactor.service', async (importOriginal) => ({
  reminderUntil: (await importOriginal<typeof import('../services/twoFactor.service')>()).reminderUntil,
  getTwoFactorStatus: (...a: unknown[]) => getTwoFactorStatus(...a),
}));
vi.mock('../services/user.service', () => ({
  getUserProfile: vi.fn(), getUserOrganizations: vi.fn(), getCompleteUserData: vi.fn(), createUserProfile: vi.fn(),
}));
const convertPendingToActive = vi.fn();
vi.mock('../services/organization.service', () => ({ convertPendingToActive: (...a: unknown[]) => convertPendingToActive(...a) }));

const ALLOWED = { factors: [], needsCode: false, signedInWithGoogle: false, required: false, requiredAfter: null, setupRequired: false };
const org = { id: 'org-1', name: 'Org One' };
const data = (name: string, status = 'active') => ({
  profile: { id: 'user-1', email: 'sam@example.test', first_name: name, user_status: status },
  organizations: [{ user_id: 'user-1', organization_id: 'org-1', role: 'Admin', joined_at: 'x', organization: org }],
});
const getData = userService.getCompleteUserData as unknown as ReturnType<typeof vi.fn>;
const SESSION = { user: { id: 'user-1', email: 'sam@example.test' } };

let authChangeHandler: any;
const wrapper = ({ children }: { children: React.ReactNode }) => <AuthProvider>{children}</AuthProvider>;
const deferred = <T,>() => { let resolve!: (v: T) => void; let reject!: (e: unknown) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const signIn = async () => {
  const hook = renderHook(() => useAuth(), { wrapper });
  await act(async () => { authChangeHandler('SIGNED_IN', SESSION); });
  return hook;
};
const settled = (hook: ReturnType<typeof renderHook<ReturnType<typeof useAuth>, unknown>>) => vi.waitFor(() => expect(hook.result.current.isLoading).toBe(false), { timeout: 1000 });

beforeEach(() => {
  vi.clearAllMocks();
  // Queued one-off answers must not leak from a test that never used them.
  for (const fn of [getTwoFactorStatus, convertPendingToActive, getData, userService.createUserProfile as any]) fn.mockReset();
  localStorage.clear();
  getTwoFactorStatus.mockResolvedValue(ALLOWED);
  convertPendingToActive.mockResolvedValue({ id: 'user-1' });
  getData.mockResolvedValue(data('Sam'));
  (createClient as any).mockReturnValue({
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      signOut: vi.fn().mockResolvedValue({ error: null }),
      onAuthStateChange: vi.fn().mockImplementation((handler: any) => { authChangeHandler = handler; return { data: { subscription: { unsubscribe: vi.fn() } } }; }),
    },
    channel: vi.fn().mockReturnValue({ on: vi.fn().mockReturnThis(), subscribe: vi.fn().mockReturnThis() }),
    removeChannel: vi.fn().mockResolvedValue({}),
  });
});

describe('faster sign-in load (#453)', () => {
  it('asks for the person\'s data while the two-factor check is still out', async () => {
    const check = deferred<typeof ALLOWED>();
    getTwoFactorStatus.mockReturnValueOnce(check.promise);
    await signIn();
    await vi.waitFor(() => expect(getTwoFactorStatus).toHaveBeenCalled());
    await vi.waitFor(() => expect(getData).toHaveBeenCalledTimes(1));
    await act(async () => { check.resolve(ALLOWED); });
  });

  // Forge's cold-load measurement: the sign-in check goes out FIRST, the data request right behind it, and a person who is already
  // set up makes no conversion request at all, so a cold load is never longer than when they ran one after another.
  it('request order: the sign-in check first, then the data request, and nothing else for an already active person', async () => {
    const hook = await signIn();
    await settled(hook);
    const order = (fn: { mock: { invocationCallOrder: number[] } }) => fn.mock.invocationCallOrder[0];
    expect(order(getTwoFactorStatus)).toBeLessThan(order(getData));
    expect(convertPendingToActive).not.toHaveBeenCalled();
    expect(getData).toHaveBeenCalledTimes(1);
  });

  it('request order for a pending person: check, data, then conversion, then the data again', async () => {
    getData.mockResolvedValueOnce({ profile: null, organizations: [] }).mockResolvedValueOnce(data('Converted'));
    const hook = await signIn();
    await settled(hook);
    expect(getTwoFactorStatus.mock.invocationCallOrder[0]).toBeLessThan(getData.mock.invocationCallOrder[0]);
    expect(getData.mock.invocationCallOrder[0]).toBeLessThan(convertPendingToActive.mock.invocationCallOrder[0]);
    expect(convertPendingToActive.mock.invocationCallOrder[0]).toBeLessThan(getData.mock.invocationCallOrder[1]);
  });

  it('an allowed, already active person: loaded once, with the same result, the account saved, the offline copy claimed; nothing to convert', async () => {
    const hook = await signIn();
    await settled(hook);
    expect(getData).toHaveBeenCalledTimes(1);
    expect(convertPendingToActive).not.toHaveBeenCalled();
    expect(hook.result.current.user).toEqual(expect.objectContaining({ first_name: 'Sam' }));
    expect(hook.result.current.selectedOrganization?.id).toBe('org-1');
    expect(claimOfflineStore).toHaveBeenCalledWith('user-1');
    expect(localStorage.getItem(CACHED_ACCOUNT_KEY)).toContain('org-1');
  });

  it('nothing from it is shown, saved or claimed while the check is out', async () => {
    const check = deferred<typeof ALLOWED>();
    getTwoFactorStatus.mockReturnValueOnce(check.promise);
    const hook = await signIn();
    await vi.waitFor(() => expect(getData).toHaveBeenCalled());
    await act(async () => { await Promise.resolve(); });
    expect(hook.result.current.user).toBeNull();
    expect(claimOfflineStore).not.toHaveBeenCalled();
    expect(localStorage.getItem(CACHED_ACCOUNT_KEY)).toBeNull();
    await act(async () => { check.resolve(ALLOWED); });
    await settled(hook);
    expect(hook.result.current.user).not.toBeNull();
  });

  it('needs a code: the answer is thrown away: nothing shown, saved or claimed, and nothing else is asked', async () => {
    getTwoFactorStatus.mockResolvedValueOnce({ ...ALLOWED, factors: [{ id: 'f1' }], needsCode: true });
    const hook = await signIn();
    await settled(hook);
    expect(hook.result.current.twoFactorPending).toBe(true);
    expect(hook.result.current.user).toBeNull();
    expect(hook.result.current.organizations).toEqual([]);
    expect(claimOfflineStore).not.toHaveBeenCalled();
    expect(convertPendingToActive).not.toHaveBeenCalled();
    expect(localStorage.getItem(CACHED_ACCOUNT_KEY)).toBeNull();
  });

  it('needs setup: the same', async () => {
    getTwoFactorStatus.mockResolvedValueOnce({ ...ALLOWED, required: true, requiredAfter: '2026-11-01T00:00:00Z', setupRequired: true });
    const hook = await signIn();
    await settled(hook);
    expect(hook.result.current.twoFactorSetupRequired).toBe(true);
    expect(hook.result.current.user).toBeNull();
    expect(claimOfflineStore).not.toHaveBeenCalled();
    expect(convertPendingToActive).not.toHaveBeenCalled();
    expect(localStorage.getItem(CACHED_ACCOUNT_KEY)).toBeNull();
  });

  it('a refused data request while a code is needed is not an error the person sees', async () => {
    getTwoFactorStatus.mockResolvedValueOnce({ ...ALLOWED, factors: [{ id: 'f1' }], needsCode: true });
    getData.mockRejectedValueOnce(Object.assign(new Error('permission denied'), { code: '42501' }));
    const hook = await signIn();
    await settled(hook);
    expect(hook.result.current.twoFactorPending).toBe(true);
    expect(hook.result.current.profileLoadError).toBeNull();
  });

  it('grace period: loads, with the reminder', async () => {
    const until = new Date(Date.now() + 10 * 86_400_000).toISOString();
    getTwoFactorStatus.mockResolvedValueOnce({ ...ALLOWED, required: true, requiredAfter: until });
    const hook = await signIn();
    await settled(hook);
    expect(hook.result.current.twoFactorReminderUntil).toBe(until);
    expect(hook.result.current.user).not.toBeNull();
    expect(getData).toHaveBeenCalledTimes(1);
  });

  it('a person who was pending is converted first and their data is read again afterwards', async () => {
    getData.mockResolvedValueOnce({ profile: null, organizations: [] }).mockResolvedValueOnce(data('Converted'));
    const hook = await signIn();
    await settled(hook);
    expect(convertPendingToActive).toHaveBeenCalledTimes(1);
    expect(getData).toHaveBeenCalledTimes(2);
    expect(userService.createUserProfile).not.toHaveBeenCalled();
    expect(hook.result.current.user).toEqual(expect.objectContaining({ first_name: 'Converted' }));
  });

  it('a profile that is not active yet is read again after the conversion too', async () => {
    getData.mockResolvedValueOnce(data('Early', 'pending')).mockResolvedValueOnce(data('Converted'));
    const hook = await signIn();
    await settled(hook);
    expect(getData).toHaveBeenCalledTimes(2);
    expect(hook.result.current.user).toEqual(expect.objectContaining({ first_name: 'Converted' }));
  });

  it('a genuinely new person still gets a profile made', async () => {
    getData.mockResolvedValue({ profile: null, organizations: [] });
    (userService.createUserProfile as any).mockResolvedValue({ id: 'user-1', email: 'sam@example.test' });
    const hook = await signIn();
    await settled(hook);
    expect(userService.createUserProfile).toHaveBeenCalled();
  });

  it('the check itself failing: the data is asked for again on its own, as before, and loads', async () => {
    getTwoFactorStatus.mockRejectedValueOnce(new Error('boom'));
    getData.mockResolvedValueOnce(data('Discarded')).mockResolvedValueOnce(data('Sam'));
    const hook = await signIn();
    await settled(hook);
    expect(getData).toHaveBeenCalledTimes(2);
    expect(hook.result.current.user).toEqual(expect.objectContaining({ first_name: 'Sam' }));
  });

  it('the data request failing (server refused): Retry is offered, nothing is made up', async () => {
    getData.mockRejectedValueOnce(Object.assign(new Error('permission denied'), { code: '42501' }));
    const hook = await signIn();
    await settled(hook);
    expect(hook.result.current.profileLoadError).toBeTruthy();
    expect(hook.result.current.user).toBeNull();
    expect(userService.createUserProfile).not.toHaveBeenCalled();
  });

  it('the data request failing because the server can\'t be reached: the saved account for the same person opens', async () => {
    saveCachedAccount('user-1', { id: 'user-1', first_name: 'Saved', last_name: 'Lee', email: 'sam@example.test' } as any,
      [{ user_id: 'user-1', organization_id: 'org-1', role: 'Staff', joined_at: 'x', organization: org }] as any, Date.now());
    getData.mockRejectedValueOnce(new Error('Failed to fetch'));
    const hook = await signIn();
    await settled(hook);
    expect(hook.result.current.profileLoadError).toBeNull();
    expect(hook.result.current.user).toEqual(expect.objectContaining({ first_name: 'Saved' }));
  });

  it('a person with no session asks for nothing', async () => {
    const hook = renderHook(() => useAuth(), { wrapper });
    await act(async () => { authChangeHandler('SIGNED_OUT', null); });
    await settled(hook);
    expect(getData).not.toHaveBeenCalled();
    expect(getTwoFactorStatus).not.toHaveBeenCalled();
  });
});
