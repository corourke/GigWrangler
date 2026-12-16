import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getCompleteUserData, replaceTemporaryPassword } from './user.service';
import { createClient } from '../utils/supabase/client';

vi.mock('../utils/supabase/client', () => ({
  createClient: vi.fn(),
}));

describe('getCompleteUserData (#94)', () => {
  const rpc = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    (createClient as any).mockReturnValue({ rpc });
  });

  it('throws when the RPC fails, instead of reporting a user with no profile', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Failed to fetch' } });
    await expect(getCompleteUserData('user-1')).rejects.toMatchObject({ message: 'Failed to fetch' });
  });

  it('throws when the request itself rejects', async () => {
    rpc.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(getCompleteUserData('user-1')).rejects.toThrow('Failed to fetch');
  });

  it('returns a null profile for a genuinely new user', async () => {
    rpc.mockResolvedValue({ data: { profile: null, organizations: [] }, error: null });
    await expect(getCompleteUserData('user-1')).resolves.toEqual({ profile: null, organizations: [] });
  });

  it('maps the profile and memberships', async () => {
    const organization = { id: 'org-1', name: 'Org One' };
    rpc.mockResolvedValue({
      data: {
        profile: { id: 'user-1' },
        organizations: [{ user_id: 'user-1', organization_id: 'org-1', role: 'Admin', created_at: '2026-01-01', organization }],
      },
      error: null,
    });
    const result = await getCompleteUserData('user-1');
    expect(result.profile).toEqual({ id: 'user-1' });
    expect(result.organizations).toEqual([
      { user_id: 'user-1', organization_id: 'org-1', role: 'Admin', joined_at: '2026-01-01', organization },
    ]);
  });
});

describe('replaceTemporaryPassword: the session after the password is set', () => {
  const invoke = vi.fn();
  const getSession = vi.fn();
  const refreshSession = vi.fn();
  const signInWithPassword = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    invoke.mockResolvedValue({ data: { success: true }, error: null });
    getSession.mockResolvedValue({ data: { session: { user: { email: 'invitee@example.test' } } } });
    refreshSession.mockResolvedValue({ data: { session: { user: {} } }, error: null });
    signInWithPassword.mockResolvedValue({ data: { session: { user: {} } }, error: null });
    (createClient as any).mockReturnValue({ functions: { invoke }, auth: { getSession, refreshSession, signInWithPassword } });
  });

  it('refreshes the session and does not sign in again when the refresh works', async () => {
    await replaceTemporaryPassword('a-new-password');
    expect(refreshSession).toHaveBeenCalled();
    expect(signInWithPassword).not.toHaveBeenCalled();
  });

  it('signs in with the new password when the refresh fails after the password was set', async () => {
    refreshSession.mockResolvedValue({ data: { session: null }, error: { message: 'Invalid Refresh Token' } });
    await expect(replaceTemporaryPassword('a-new-password')).resolves.toBeUndefined();
    expect(signInWithPassword).toHaveBeenCalledWith({ email: 'invitee@example.test', password: 'a-new-password' });
  });

  it('also signs in again when the refresh itself throws', async () => {
    refreshSession.mockRejectedValue(new Error('Failed to fetch'));
    await replaceTemporaryPassword('a-new-password');
    expect(signInWithPassword).toHaveBeenCalledWith({ email: 'invitee@example.test', password: 'a-new-password' });
  });

  it('reports it when neither the refresh nor the new sign-in works', async () => {
    refreshSession.mockResolvedValue({ data: { session: null }, error: { message: 'Invalid Refresh Token' } });
    signInWithPassword.mockResolvedValue({ data: { session: null }, error: { message: 'nope' } });
    await expect(replaceTemporaryPassword('a-new-password')).rejects.toThrow(/sign in/i);
  });

  it('does not try to refresh when the password was not set', async () => {
    invoke.mockResolvedValue({ data: null, error: { message: 'boom' } });
    await expect(replaceTemporaryPassword('a-new-password')).rejects.toBeTruthy();
    expect(refreshSession).not.toHaveBeenCalled();
    expect(signInWithPassword).not.toHaveBeenCalled();
  });
});
