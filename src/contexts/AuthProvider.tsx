import React, { useState, useEffect, useCallback } from 'react';
import { createClient } from '../utils/supabase/client';
import { ACCOUNT_SETUP_REQUIRED_EVENT } from '../utils/api-error-utils';
import type { User, Organization, OrganizationMembership } from '../utils/supabase/types';
import { getCompleteUserData, createUserProfile } from '../services/user.service';
import { convertPendingToActive } from '../services/organization.service';
import { isTransportError } from '../services/mobile/offlineSync.service';
import { readCachedAccount, saveCachedAccount } from '../services/cachedAccount';
import { signOutDevice } from '../utils/supabase/signOutDevice';
import { claimOfflineStore, releaseOfflineStore } from '../services/mobile/offlineOwner';
import { claimQueryCache, releaseQueryCache } from '../lib/queryCacheOwner';
import { clearAllListViewState } from '../utils/listViewState';
import { releasePushOnSignOut } from '../services/push.service';
import { getTwoFactorStatus, reminderUntil } from '../services/twoFactor.service';
import { perfMark } from '../utils/perfMark';

/** Clearing the phone's offline copy must never block signing in or out. */
const quietly = (p: Promise<unknown>) => p.catch((err) => {
  if (import.meta.env.DEV) console.warn('[TRACE] AuthContext: offline store', err);
});
import { AuthContext } from './AuthContext';

// Persisted across reloads so a deep link doesn't bounce a multi-org user to
// the org picker just because in-memory state reset (see issue #26).
const SELECTED_ORG_STORAGE_KEY = 'selectedOrganizationId';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [organizations, setOrganizations] = useState<OrganizationMembership[]>([]);
  const [selectedOrganization, setSelectedOrganizationState] = useState<Organization | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [profileLoadError, setProfileLoadError] = useState<string | null>(null);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [passwordChosen, setPasswordChosen] = useState(false);
  const [twoFactorPending, setTwoFactorPending] = useState(false);
  const [twoFactorSetupRequired, setTwoFactorSetupRequired] = useState(false);
  const [twoFactorReminderUntil, setTwoFactorReminderUntil] = useState<string | null>(null);

  const selectOrganization = useCallback((org: Organization | null) => {
    setSelectedOrganizationState(org);
    try {
      if (org) {
        localStorage.setItem(SELECTED_ORG_STORAGE_KEY, org.id);
      } else {
        localStorage.removeItem(SELECTED_ORG_STORAGE_KEY);
      }
    } catch {
      // localStorage unavailable (private browsing, etc.) - selection still works in-memory
    }
  }, []);

  const userRole = React.useMemo(() => {
    if (!selectedOrganization) return undefined;
    const membership = organizations.find(
      (m) => m.organization.id === selectedOrganization.id
    );
    return membership?.role;
  }, [selectedOrganization, organizations]);

  const isRefreshing = React.useRef(false);
  // Whether an account is already loaded: a failed refresh then keeps it, and the saved account is for a cold load only.
  const userLoaded = React.useRef(false);
  userLoaded.current = !!user;

  const refreshProfile = useCallback(async (providedSession?: any) => {
    if (isRefreshing.current) {
      if (import.meta.env.DEV) console.log('[TRACE] AuthContext: refreshProfile already in progress, skipping');
      return;
    }
    
    if (import.meta.env.DEV) console.log('[TRACE] AuthContext: refreshProfile starting');
    isRefreshing.current = true;
    perfMark('refresh:start');
    
    const supabase = createClient();
    
    try {
      const session = providedSession || (await supabase.auth.getSession()).data.session;
      
      perfMark('session:got');
      if (session?.user) {
        if (import.meta.env.DEV) console.log('[TRACE] AuthContext: Session found for user', session.user.id);
        // Nothing cached for someone else survives into this person's screens.
        claimQueryCache(session.user.id);
        
        setMustChangePassword((session.user as any).app_metadata?.must_change_password === true);
        setPasswordChosen((session.user as any).app_metadata?.password_chosen === true);

        // Faster sign-in load (#453): the person's data is asked for together with the two-factor check, not after it. What comes
        // back is used only once the check lets this person through; until then it is neither shown, saved nor claimed, and if
        // a code or setup is needed it is thrown away.
        type UserData = Awaited<ReturnType<typeof getCompleteUserData>>;

        // Two-factor sign-in (#361): a session that hasn't entered the code, or an Admin past the
        // grace period with no authenticator, does that first. Until then the database returns
        // nothing to this session, so nothing else is loaded. The check goes out first; the data request right behind it.
        const twoFactorRequest = getTwoFactorStatus();
        twoFactorRequest.catch(() => {}); // read below
        const early: Promise<UserData> = getCompleteUserData(session.user.id);
        early.catch(() => {}); // a refusal here is read below, only when the answer is used

        let allowedThrough = false;
        try {
          const twoFactor = await twoFactorRequest;
          perfMark('twofactor:done');
          setTwoFactorPending(twoFactor.needsCode);
          setTwoFactorSetupRequired(twoFactor.setupRequired);
          setTwoFactorReminderUntil(reminderUntil(twoFactor));
          if (twoFactor.needsCode || twoFactor.setupRequired) return;
          allowedThrough = true;
        } catch (e) {
          if (import.meta.env.DEV) console.warn('[TRACE] AuthContext: Error reading two-factor status:', e);
        }

        // Only an answer that came after a clear two-factor check is used; otherwise the data is asked for again below, as before.
        let earlyData: UserData | null = null;
        let earlyError: unknown = null;
        let earlyFailed = false;
        if (allowedThrough) {
          try { earlyData = await early; } catch (e) { earlyFailed = true; earlyError = e; }
          perfMark('early:done');
        }
        // Someone already active needs no conversion (it would change nothing), so their data is already the answer.
        const reuseEarly = earlyData?.profile?.user_status === 'active';

        // Ensure pending user is converted to active (e.g. after accepting invitation)
        if (!reuseEarly && session.user.email) {
          try {
            await convertPendingToActive(session.user.email, session.user.id);
          } catch (e) {
            if (import.meta.env.DEV) console.warn('[TRACE] AuthContext: Error converting pending user:', e);
          }
        }

        // The phone's offline copy is this person's: cleared first if someone else had it.
        perfMark('convert:done');
        await quietly(claimOfflineStore(session.user.id));
        perfMark('claim:done');

        // Fetch complete user data in one single secure RPC call
        if (import.meta.env.DEV) console.log('[TRACE] AuthContext: Fetching complete user data...');
        let completeUserData: UserData;
        let fromSaved = false;
        try {
          if (reuseEarly) {
            completeUserData = earlyData as UserData;
          } else if (earlyFailed) {
            throw earlyError; // the one request failed: as it did when it was asked for after the check
          } else {
            // A converted person's data is read again; so is any answer not used above.
            completeUserData = await getCompleteUserData(session.user.id);
          }
        } catch (loadError: any) {
          // A failed request is not a new user (#94): keep whatever is loaded,
          // don't create a profile, and let RequireAuth offer a retry.
          if (import.meta.env.DEV) console.error('[TRACE] AuthContext: Could not load user data:', loadError);
          // The server couldn't be reached: the last saved account for this same person opens the screens (#634).
          const saved = !userLoaded.current && isTransportError(loadError) ? readCachedAccount(session.user.id) : null;
          if (!saved) {
            setProfileLoadError(loadError?.message || 'Could not load your account');
            return;
          }
          completeUserData = saved;
          fromSaved = true;
        }
        perfMark('data:done');
        setProfileLoadError(null);
        const { profile, organizations: orgs } = completeUserData;
        if (!fromSaved) saveCachedAccount(session.user.id, profile, orgs);
        
        if (import.meta.env.DEV) console.log('[TRACE] AuthContext: Complete user data fetch finished', { 
          hasProfile: !!profile, 
          orgCount: orgs?.length 
        });

        if (profile) {
          setUser(profile);
          setOrganizations(orgs);
          
          // Auto-select organization if appropriate
          if (!selectedOrganization) {
            if (orgs.length === 1) {
              selectOrganization(orgs[0].organization);
            } else {
              // Restore the last-selected org (e.g. after a hard refresh or
              // direct URL load) so RequireOrg doesn't bounce the user to
              // the picker while this state is still resetting.
              let storedOrgId: string | null = null;
              try {
                storedOrgId = localStorage.getItem(SELECTED_ORG_STORAGE_KEY);
              } catch {
                // ignore - fall through to no restoration
              }
              const restored = storedOrgId
                ? orgs.find(m => m.organization.id === storedOrgId)
                : undefined;
              if (restored) {
                selectOrganization(restored.organization);
              }
            }
          } else {
            const stillMember = orgs.find(m => m.organization.id === selectedOrganization.id);
            if (!stillMember) {
              selectOrganization(orgs.length === 1 ? orgs[0].organization : null);
            }
          }
        } else {
          if (import.meta.env.DEV) console.warn('[TRACE] AuthContext: No profile found for authenticated user, creating one...');
          // Create a new profile using Auth data if possible
          const newProfile = await createUserProfile({
            id: session.user.id,
            email: session.user.email || '',
            first_name: session.user.user_metadata?.first_name || '',
            last_name: session.user.user_metadata?.last_name || '',
          });
          setUser(newProfile);
          setOrganizations([]);
        }
      } else {
        if (import.meta.env.DEV) console.log('[TRACE] AuthContext: No session found in refreshProfile');
        setProfileLoadError(null);
        setUser(null);
        setOrganizations([]);
        selectOrganization(null);
      }
    } catch (error) {
      if (import.meta.env.DEV) console.error('[TRACE] AuthContext: Error refreshing profile:', error);
    } finally {
      if (import.meta.env.DEV) console.log('[TRACE] AuthContext: refreshProfile complete, setting isLoading=false');
      perfMark('refresh:end');
      setIsLoading(false);
      isRefreshing.current = false;
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- re-created only when the selected organization changes, as before
  }, [selectedOrganization]);

  const refreshProfileRef = React.useRef(refreshProfile);
  refreshProfileRef.current = refreshProfile;

  // The server refuses an account that still has to finish setting up and says so (#533): show that step.
  useEffect(() => {
    const onRefused = () => setMustChangePassword(true);
    window.addEventListener(ACCOUNT_SETUP_REQUIRED_EVENT, onRefused);
    return () => window.removeEventListener(ACCOUNT_SETUP_REQUIRED_EVENT, onRefused);
  }, []);

  useEffect(() => {
    const supabase = createClient();
    let mounted = true;
    
    if (import.meta.env.DEV) console.log('[TRACE] AuthContext: Initializing onAuthStateChange listener');
    
    // Listen for auth changes - this also handles the initial session check
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (!mounted) {
          if (import.meta.env.DEV) console.log(`[TRACE] AuthContext: onAuthStateChange event ${event} ignored - unmounted`);
          return;
        }
        
        if (import.meta.env.DEV) console.log(`[TRACE] AuthContext: onAuthStateChange event: ${event} for user: ${session?.user?.id}`);
        
        if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'INITIAL_SESSION') && session) {
          if (import.meta.env.DEV) console.log(`[TRACE] AuthContext: Scheduling refreshProfile for ${event}`);
          // Use setTimeout to break the call stack and avoid deadlocking the Supabase client initialization
          setTimeout(() => {
            if (mounted) {
              refreshProfileRef.current(session).catch(err => {
                if (import.meta.env.DEV) console.error(`[TRACE] AuthContext: Error in scheduled refreshProfile for ${event}:`, err);
              });
            }
          }, 0);
        } else if (event === 'SIGNED_OUT' || (event === 'INITIAL_SESSION' && !session)) {
          if (import.meta.env.DEV) console.log(`[TRACE] AuthContext: Handling ${event} (no session)`);
          if (event === 'SIGNED_OUT') {
            void quietly(releaseOfflineStore());
            // Signed out elsewhere: the server call is no longer allowed, but the browser lets go.
            void releasePushOnSignOut();
            releaseQueryCache();
            clearAllListViewState();
          }
          setProfileLoadError(null);
          setUser(null);
          setOrganizations([]);
          selectOrganization(null);
          setIsLoading(false);
          isRefreshing.current = false;
        }
      }
    );

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- subscribes once; the current refreshProfile is read through refreshProfileRef
  }, []);

  // Real-time listener for profile and membership changes
  useEffect(() => {
    const userId = user?.id;
    if (!userId) return;

    const supabase = createClient();
    
    if (import.meta.env.DEV) console.log(`[TRACE] AuthContext: Setting up real-time subscriptions for user ${userId}`);

    const channel = supabase
      .channel(`user-updates-${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'users',
          filter: `id=eq.${userId}`,
        },
        (payload) => {
          if (import.meta.env.DEV) console.log('[TRACE] AuthContext: Real-time user profile update detected', payload);
          refreshProfileRef.current();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'organization_members',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          if (import.meta.env.DEV) console.log('[TRACE] AuthContext: Real-time organization membership update detected', payload);
          refreshProfileRef.current();
        }
      )
      .subscribe((status) => {
        if (import.meta.env.DEV) console.log(`[TRACE] AuthContext: Real-time subscription status for user ${userId}: ${status}`);
      });

    return () => {
      if (import.meta.env.DEV) console.log(`[TRACE] AuthContext: Cleaning up real-time subscriptions for user ${userId}`);
      supabase.removeChannel(channel);
    };
  }, [user?.id]);

  const login = (userData: User, userOrgs: OrganizationMembership[]) => {
    setUser(userData);
    setOrganizations(userOrgs);
    if (userOrgs.length === 1) {
      selectOrganization(userOrgs[0].organization);
    }
  };

  const logout = async () => {
    const supabase = createClient();
    await quietly(releaseOfflineStore());
    // While still signed in, so the server removes this device (a shared phone stops getting
    // the last person's notifications).
    await releasePushOnSignOut();
    await signOutDevice(supabase);
    releaseQueryCache();
    clearAllListViewState();
    setMustChangePassword(false);
    setPasswordChosen(false);
    setTwoFactorPending(false);
    setTwoFactorSetupRequired(false);
    setTwoFactorReminderUntil(null);
    setUser(null);
    setOrganizations([]);
    selectOrganization(null);
    // Clear persisted navigation state
    localStorage.removeItem('currentRoute');
    localStorage.removeItem('selectedGigId');
    localStorage.removeItem('selectedAssetId');
    localStorage.removeItem('selectedKitId');
    localStorage.removeItem('selectedMemberId');
  };

  const value = {
    user,
    organizations,
    selectedOrganization,
    isLoading,
    profileLoadError,
    userRole,
    login,
    logout,
    selectOrganization,
    refreshProfile,
    setOrganizations,
    setUser,
    mustChangePassword,
    passwordChosen,
    passwordChanged: () => { setMustChangePassword(false); setPasswordChosen(true); },
    twoFactorPending,
    twoFactorSetupRequired,
    twoFactorReminderUntil,
    // The code is in: the client's session is now aal2 (challengeAndVerify stores it), so
    // refreshProfile reads it and loads what this session couldn't before.
    twoFactorVerified: () => {
      setTwoFactorPending(false);
      setTwoFactorSetupRequired(false);
      void refreshProfile();
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
