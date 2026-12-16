import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const updateUser = vi.fn();
const invoke = vi.fn();
vi.mock('../utils/supabase/client', () => ({ createClient: () => ({ auth: { updateUser }, functions: { invoke } }) }));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ refreshProfile: vi.fn(async () => {}) }) }));

import UserProfileCompletionScreen from './UserProfileCompletionScreen';
import type { User } from '../utils/supabase/types';

const user = { id: 'u-1', first_name: '', last_name: '', email: 'test@example.test' } as unknown as User;

// #506: someone who already has this password (set another way) must not be stopped by it.
describe('UserProfileCompletionScreen: a password the account already has', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invoke.mockResolvedValue({ data: { first_name: 'Ann', last_name: 'Lee' }, error: null });
  });

  const fill = () => {
    fireEvent.change(screen.getByLabelText(/First Name/i), { target: { value: 'Ann' } });
    fireEvent.change(screen.getByLabelText(/Last Name/i), { target: { value: 'Lee' } });
    fireEvent.change(screen.getByLabelText('Set Password'), { target: { value: 'a-long-password' } });
    fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: 'a-long-password' } });
    fireEvent.submit(screen.getByLabelText('Set Password').closest('form')!);
  };

  it('carries on when Supabase says the new password is the same as the current one', async () => {
    updateUser.mockResolvedValue({ error: Object.assign(new Error('New password should be different from the old password.'), { code: 'same_password' }) });
    const onProfileCompleted = vi.fn();
    render(<UserProfileCompletionScreen user={user} onProfileCompleted={onProfileCompleted} />);
    fill();
    await waitFor(() => expect(onProfileCompleted).toHaveBeenCalled());
    expect(screen.queryByText(/should be different/i)).not.toBeInTheDocument();
  });

  it('still stops on any other password error', async () => {
    updateUser.mockResolvedValue({ error: Object.assign(new Error('Password is too weak'), { code: 'weak_password' }) });
    const onProfileCompleted = vi.fn();
    render(<UserProfileCompletionScreen user={user} onProfileCompleted={onProfileCompleted} />);
    fill();
    expect(await screen.findByText(/Password is too weak/)).toBeInTheDocument();
    expect(onProfileCompleted).not.toHaveBeenCalled();
  });
});
