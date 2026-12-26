import { describe, it, expect } from 'vitest';
import { accountSetupPending, ACCOUNT_SETUP_REQUIRED } from './accountSetup';

// #533: an account that has not finished account setup is one whose password step is still pending.
describe('accountSetupPending', () => {
  it('is pending only when the flag is exactly true', () => {
    expect(accountSetupPending({ must_change_password: true })).toBe(true);
  });
  it.each([
    [{ must_change_password: false, password_chosen: true }],
    [{ password_chosen: true }],
    [{ provider: 'email' }],
    [{}],
    [null],
    [undefined],
    [{ must_change_password: 'true' }],
    [{ must_change_password: 1 }],
  ])('is not pending for %j (so nobody who exists today is affected)', (meta) => {
    expect(accountSetupPending(meta as never)).toBe(false);
  });
  it('says what to do, in neutral words', () => {
    expect(ACCOUNT_SETUP_REQUIRED).toBe('Finish setting up your account first.');
  });
});
