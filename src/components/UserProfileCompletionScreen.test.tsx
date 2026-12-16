import { render, screen, fireEvent } from '@testing-library/react';
import { vi, describe, it, expect, afterEach } from 'vitest';
import UserProfileCompletionScreen from './UserProfileCompletionScreen';
import type { User } from '../utils/supabase/types';

vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ refreshProfile: vi.fn() }) }));

const user = (email: string | null) => ({ id: 'u-1', first_name: 'Sam', last_name: 'Roadie', email }) as unknown as User;

describe('UserProfileCompletionScreen — read-only email (#325)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows the email', () => {
    render(<UserProfileCompletionScreen user={user('sam@example.com')} onProfileCompleted={vi.fn()} />);
    expect(screen.getByLabelText('Email')).toHaveValue('sam@example.com');
  });

  it('shows a blank field, without a React warning, when there is no email', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<UserProfileCompletionScreen user={user(null)} onProfileCompleted={vi.fn()} />);
    expect(screen.getByLabelText('Email')).toHaveValue('');
    expect(consoleError).not.toHaveBeenCalled();
  });
});

describe('UserProfileCompletionScreen — password', () => {
  it('refuses a password under 10 characters', async () => {
    render(<UserProfileCompletionScreen user={user('sam@example.com')} onProfileCompleted={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Set Password'), { target: { value: 'hunter222' } });
    fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: 'hunter222' } });
    fireEvent.submit(screen.getByLabelText('Set Password').closest('form')!);
    expect(await screen.findByText('Password must be at least 10 characters')).toBeInTheDocument();
  });
});

describe('UserProfileCompletionScreen — password already chosen (#506)', () => {
  it('leaves out the password fields and says only the name is needed', () => {
    render(<UserProfileCompletionScreen user={user('sam@example.com')} onProfileCompleted={vi.fn()} askPassword={false} />);
    expect(screen.queryByLabelText('Set Password')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Confirm Password')).not.toBeInTheDocument();
    expect(screen.getByText(/provide your name to complete your account setup/i)).toBeInTheDocument();
  });

  it('still asks for the password by default', () => {
    render(<UserProfileCompletionScreen user={user('sam@example.com')} onProfileCompleted={vi.fn()} />);
    expect(screen.getByLabelText('Set Password')).toBeInTheDocument();
  });
});

