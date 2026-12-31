import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Ends this device's session. The server is asked first (so every device is signed out); when it can't be reached, the library
 * gives up on both the normal and the local sign-out and leaves the stored session in place, so it is removed here.
 */
export async function signOutDevice(supabase: Pick<SupabaseClient, 'auth'>): Promise<void> {
  let ended = false;
  try {
    ended = !(await supabase.auth.signOut()).error;
  } catch {
    ended = false;
  }
  if (ended) return;
  try {
    ended = !(await supabase.auth.signOut({ scope: 'local' })).error;
  } catch {
    ended = false;
  }
  if (ended) return;
  removeStoredSession((supabase.auth as any).storageKey);
}

function removeStoredSession(storageKey: unknown) {
  try {
    const keys = typeof storageKey === 'string' && storageKey
      ? [storageKey]
      : Object.keys(localStorage).filter((k) => /^sb-.+-auth-token$/.test(k));
    for (const key of keys) {
      for (const suffix of ['', '-user', '-code-verifier']) localStorage.removeItem(key + suffix);
    }
  } catch (error) {
    console.error('Could not remove the stored session:', error);
  }
}
