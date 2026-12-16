import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import InvitationErrorScreen from './InvitationErrorScreen';

// #506: an invitation link that was already used isn't a dead end: sign in, or reset the password.
describe('InvitationErrorScreen', () => {
  it('for a used or expired link, says what to do and offers sign in and forgot password', () => {
    const onBackToLogin = vi.fn();
    const onForgotPassword = vi.fn();
    render(<InvitationErrorScreen error="access_denied" onBackToLogin={onBackToLogin} onForgotPassword={onForgotPassword} />);
    expect(screen.getByText("This invitation link has already been used or has expired. If you've set a password, sign in. If not, reset your password with your email address.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(onBackToLogin).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password' }));
    expect(onForgotPassword).toHaveBeenCalled();
  });

  it('keeps the error\'s own description for other errors, with the same two ways forward', () => {
    render(<InvitationErrorScreen error="server_error" errorDescription="Something specific" onBackToLogin={vi.fn()} onForgotPassword={vi.fn()} />);
    expect(screen.getByText('Something specific')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Forgot password' })).toBeInTheDocument();
  });

  it('without a forgot-password handler, shows only the sign-in button', () => {
    render(<InvitationErrorScreen error="access_denied" onBackToLogin={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Forgot password' })).not.toBeInTheDocument();
  });
});
