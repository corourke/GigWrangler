import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const updateUser = vi.fn();
const signOut = vi.fn();
const getUser = vi.fn();
const replaceTemporaryPassword = vi.fn();
vi.mock('../utils/supabase/client', () => ({ createClient: () => ({ auth: { updateUser, signOut, getUser } }) }));
vi.mock('../services/user.service', () => ({ replaceTemporaryPassword: (pw: string) => replaceTemporaryPassword(pw) }));

import ResetPasswordScreen from './ResetPasswordScreen';

// #506: a reset link proves control of the email, so it also ends a pending "choose your password".
describe('ResetPasswordScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updateUser.mockResolvedValue({ error: null });
    signOut.mockResolvedValue({});
    replaceTemporaryPassword.mockResolvedValue(undefined);
  });

  const submit = (pw = 'a-brand-new-password') => {
    fireEvent.change(screen.getByLabelText('New Password'), { target: { value: pw } });
    fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: pw } });
    fireEvent.click(screen.getByRole('button', { name: /reset password|update password|set password/i }));
  };

  it('sets the password as before for an ordinary account', async () => {
    getUser.mockResolvedValue({ data: { user: { app_metadata: {} } } });
    render(<ResetPasswordScreen onComplete={vi.fn()} />);
    submit();
    await waitFor(() => expect(updateUser).toHaveBeenCalledWith({ password: 'a-brand-new-password' }));
    expect(replaceTemporaryPassword).not.toHaveBeenCalled();
    expect(await screen.findByText(/password has been updated/i)).toBeInTheDocument();
  });

  it('for an account still waiting to choose a password, sets it through the server so the wait ends', async () => {
    getUser.mockResolvedValue({ data: { user: { app_metadata: { must_change_password: true } } } });
    render(<ResetPasswordScreen onComplete={vi.fn()} />);
    submit();
    await waitFor(() => expect(replaceTemporaryPassword).toHaveBeenCalledWith('a-brand-new-password'));
    expect(updateUser).not.toHaveBeenCalled();
    expect(await screen.findByText(/password has been updated/i)).toBeInTheDocument();
    expect(signOut).toHaveBeenCalled();
  });
});
