import { getSupabase } from './base/dataAccess';
import { handleApiError } from '../utils/api-error-utils';

/** Which roles two-factor sign-in covers (#554). Anyone with a verified authenticator is always covered. */
export type TwoFactorRoles = 'admin' | 'admin_manager' | 'none';

export const TWO_FACTOR_ROLE_LABELS: Record<TwoFactorRoles, string> = {
  admin: 'Admins',
  admin_manager: 'Admins and Managers',
  none: 'No one',
};

/** How many people each choice covers, widest last: a change to a lower number covers fewer people. */
export const TWO_FACTOR_ROLE_RANK: Record<TwoFactorRoles, number> = { none: 0, admin: 1, admin_manager: 2 };

export interface SignInRules {
  two_factor_roles: TwoFactorRoles;
  updated_at: string | null;
  updated_by_name: string | null;
}

export interface SignInRuleChange {
  changed_at: string;
  changed_by_name: string | null;
  rule: string;
  old_value: string;
  new_value: string;
  loosening: boolean;
  reason: string | null;
}

/** The rule now in force. Platform moderators only: the database refuses anyone else. */
export async function getSignInRules(): Promise<SignInRules> {
  try {
    const { data, error } = await getSupabase().rpc('get_sign_in_rules');
    if (error) throw error;
    return data as unknown as SignInRules;
  } catch (err) {
    return handleApiError(err, 'load the sign-in rules');
  }
}

/** Sets the rule. A change that covers fewer people needs a reason; the database says so if it is missing. */
export async function setSignInRules(twoFactorRoles: TwoFactorRoles, reason?: string): Promise<void> {
  try {
    const { error } = await getSupabase().rpc('set_sign_in_rules', {
      p_two_factor_roles: twoFactorRoles,
      p_reason: reason?.trim() ? reason.trim() : null,
    });
    if (error) throw error;
  } catch (err) {
    return handleApiError(err, 'save the sign-in rules');
  }
}

/** The most recent changes, newest first. */
export async function listSignInRuleChanges(limit = 20): Promise<SignInRuleChange[]> {
  try {
    const { data, error } = await getSupabase().rpc('list_sign_in_rule_changes', { p_limit: limit });
    if (error) throw error;
    return (data ?? []) as SignInRuleChange[];
  } catch (err) {
    return handleApiError(err, 'load the sign-in rule changes');
  }
}
