import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from './ui/dropdown-menu';
// src/test/setup.ts no-ops this for every screen test that renders AppHeader; this file tests the real one.
vi.unmock('./ModeratorQueueMenuItem');
const { default: ModeratorQueueMenuItem } = await import('./ModeratorQueueMenuItem');

const mockUseAuth = vi.fn();
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => mockUseAuth() }));
const nav = { toModeratorQueue: vi.fn(), toStarterCategories: vi.fn(), toSignInRules: vi.fn() };
vi.mock('../routes/useNav', () => ({ useNav: () => nav }));

async function openMenu() {
  const ue = userEvent.setup();
  render(
    <DropdownMenu>
      <DropdownMenuTrigger>menu</DropdownMenuTrigger>
      <DropdownMenuContent><ModeratorQueueMenuItem /></DropdownMenuContent>
    </DropdownMenu>,
  );
  await ue.click(screen.getByRole('button', { name: 'menu' }));
  await waitFor(() => expect(screen.getByRole('menu').style.pointerEvents).not.toBe('none'));
  return ue;
}

describe('ModeratorQueueMenuItem', () => {
  it('offers a platform moderator Access Requests, Starter categories and Sign-in rules', async () => {
    mockUseAuth.mockReturnValue({ user: { platform_moderator: true } });
    const ue = await openMenu();
    expect(await screen.findByText('Access Requests')).toBeInTheDocument();
    expect(screen.getByText('Starter categories')).toBeInTheDocument();
    await ue.click(screen.getByText('Sign-in rules'));
    expect(nav.toSignInRules).toHaveBeenCalled();
  });

  it('shows nothing to anyone else', async () => {
    mockUseAuth.mockReturnValue({ user: { platform_moderator: false } });
    await openMenu();
    expect(screen.queryByText('Sign-in rules')).not.toBeInTheDocument();
  });
});
