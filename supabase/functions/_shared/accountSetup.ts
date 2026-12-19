// Account setup on the server (#533): an account that was created or invited and has not yet chosen
// its own password (app_metadata.must_change_password is still true) may only finish setting up.
// Free of Deno imports so Vitest can test it.

export const ACCOUNT_SETUP_REQUIRED = 'Finish setting up your account first.';

/**
 * Whether the account still has its password step to finish. Only the flag being exactly true counts,
 * so every account that exists today (no flag, or a cleared one) is unaffected.
 */
export function accountSetupPending(appMetadata: { must_change_password?: unknown } | null | undefined): boolean {
  return appMetadata?.must_change_password === true;
}
