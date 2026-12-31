import type { OrganizationMembershipWithOrg, User } from '../utils/supabase/types';

/**
 * The last account loaded for the signed-in person, kept on the device so a reload while offline can open their screens (#634).
 * Only what the Home needs (ids, display name, role, organization names): no contact details, addresses or tokens. It is used
 * only when the account can't be fetched because the server can't be reached, only for the person whose session is stored, and
 * only for 14 days. Roles read from it only gate the screens: changes made offline are queued and the server decides whether to
 * accept them when they are sent. It is cleared at sign-out and when someone else signs in.
 */
export const CACHED_ACCOUNT_KEY = 'gw.cachedAccount';
export const CACHED_ACCOUNT_MAX_AGE_MS = 14 * 24 * 3600_000;

interface Saved {
  v: 1;
  user_id: string;
  saved_at: number;
  profile: Pick<User, 'id' | 'first_name' | 'last_name' | 'email'>;
  organizations: { user_id: string; organization_id: string; role: string; joined_at: string; organization: { id: string; name: string; roles?: string[]; claimed?: boolean } }[];
}

export function saveCachedAccount(userId: string, profile: User | null, organizations: OrganizationMembershipWithOrg[], now = Date.now()): void {
  if (!profile) return;
  const saved: Saved = {
    v: 1, user_id: userId, saved_at: now,
    profile: { id: profile.id, first_name: profile.first_name, last_name: profile.last_name, email: profile.email },
    organizations: (organizations || []).map((m) => ({
      user_id: m.user_id, organization_id: m.organization_id, role: m.role, joined_at: m.joined_at,
      organization: { id: m.organization?.id, name: m.organization?.name, roles: (m.organization as any)?.roles, claimed: (m.organization as any)?.claimed },
    })),
  };
  try {
    localStorage.setItem(CACHED_ACCOUNT_KEY, JSON.stringify(saved));
  } catch {
    // Storage blocked or full: offline reload just can't use it.
  }
}

export function readCachedAccount(sessionUserId: string, now = Date.now()): { profile: User; organizations: OrganizationMembershipWithOrg[] } | null {
  try {
    const raw = localStorage.getItem(CACHED_ACCOUNT_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Saved;
    if (saved?.v !== 1 || saved.user_id !== sessionUserId || saved.profile?.id !== sessionUserId) return null;
    if (!(now - saved.saved_at <= CACHED_ACCOUNT_MAX_AGE_MS)) return null;
    return { profile: saved.profile as unknown as User, organizations: (saved.organizations || []) as unknown as OrganizationMembershipWithOrg[] };
  } catch {
    return null;
  }
}

export function clearCachedAccount(): void {
  try {
    localStorage.removeItem(CACHED_ACCOUNT_KEY);
  } catch {
    // ignore
  }
}
