import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { signOutDevice } from './signOutDevice';

// The real auth client, with every request failing as it does offline (no Supabase mock): the library gives up on both the normal
// and the local sign-out without removing the stored session, so the app must (#623 follow-up).
const KEY = 'sb-test-auth-token';
const session = () => JSON.stringify({
  access_token: 'a.b.c', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
  user: { id: 'u1', aud: 'authenticated', email: 'staff@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
});
const offlineClient = () => createClient('https://example.test', 'anon', {
  auth: { storageKey: KEY, autoRefreshToken: false, persistSession: true },
  global: { fetch: vi.fn().mockRejectedValue(new TypeError('Failed to fetch')) as any },
});

describe('sign out clears the local session when the server can\'t be reached', () => {
  beforeEach(() => { localStorage.clear(); });

  it('removes the stored session, so nothing is signed in afterwards', async () => {
    localStorage.setItem(KEY, session());
    const client = offlineClient();
    await signOutDevice(client);
    expect(localStorage.getItem(KEY)).toBeNull();
    expect((await client.auth.getSession()).data.session).toBeNull();
  });

  it('removes the stored user and code verifier too', async () => {
    localStorage.setItem(KEY, session());
    localStorage.setItem(`${KEY}-user`, '{}');
    localStorage.setItem(`${KEY}-code-verifier`, 'x');
    await signOutDevice(offlineClient());
    expect(localStorage.getItem(`${KEY}-user`)).toBeNull();
    expect(localStorage.getItem(`${KEY}-code-verifier`)).toBeNull();
  });

  it('leaves everything else on the phone alone (queued changes live elsewhere)', async () => {
    localStorage.setItem(KEY, session());
    localStorage.setItem('gw.offlineOwner', 'u1');
    await signOutDevice(offlineClient());
    expect(localStorage.getItem('gw.offlineOwner')).toBe('u1');
  });
});
