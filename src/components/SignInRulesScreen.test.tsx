import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderWithQuery as render } from '../test/renderWithQuery';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SignInRulesScreen from './SignInRulesScreen';
import * as service from '../services/signInRules.service';
import { getBackInHeaderSlot } from '../test/pageFrame';
import { toast } from 'sonner';

vi.mock('./AppHeader', () => ({ default: () => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../services/signInRules.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/signInRules.service')>()),
  getSignInRules: vi.fn(),
  setSignInRules: vi.fn(),
  listSignInRuleChanges: vi.fn(),
}));

const props = { user: { id: 'u1' } as any, onBack: vi.fn(), onLogout: vi.fn(), onEditProfile: vi.fn() };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(service.getSignInRules).mockResolvedValue({ two_factor_roles: 'admin', updated_at: '2026-01-02T10:00:00Z', updated_by_name: 'Pat Mod' });
  vi.mocked(service.setSignInRules).mockResolvedValue(undefined);
  vi.mocked(service.listSignInRuleChanges).mockResolvedValue([
    { changed_at: '2026-01-02T10:00:00Z', changed_by_name: 'Pat Mod', rule: 'two_factor_roles', old_value: 'none', new_value: 'admin', loosening: false, reason: null },
    { changed_at: '2026-01-01T10:00:00Z', changed_by_name: 'Sam Mod', rule: 'two_factor_roles', old_value: 'admin', new_value: 'none', loosening: true, reason: 'Testing the rule' },
  ]);
});

describe('Sign-in rules page', () => {
  it('has a way back, and says what the rule is', async () => {
    const ue = userEvent.setup();
    render(<SignInRulesScreen {...props} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Sign-in rules' })).toBeInTheDocument();
    await ue.click(getBackInHeaderSlot('Back'));
    expect(props.onBack).toHaveBeenCalled();
    expect(await screen.findByRole('radio', { name: 'Admins' })).toBeChecked();
    expect(screen.getByText(/Anyone who has set up an authenticator always needs the code/)).toBeInTheDocument();
  });

  it('shows who last changed it and the recent changes, with the reasons', async () => {
    render(<SignInRulesScreen {...props} />);
    expect(await screen.findByText(/Last changed by Pat Mod/)).toBeInTheDocument();
    expect(await screen.findByText('Testing the rule')).toBeInTheDocument();
    expect(screen.getByText(/Sam Mod/)).toBeInTheDocument();
  });

  it('can not save until another choice is picked', async () => {
    render(<SignInRulesScreen {...props} />);
    await screen.findByRole('radio', { name: 'Admins' });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('covering more people asks first, needs no reason, then saves', async () => {
    const ue = userEvent.setup();
    render(<SignInRulesScreen {...props} />);
    await ue.click(await screen.findByRole('radio', { name: 'Admins and Managers' }));
    await ue.click(screen.getByRole('button', { name: 'Save' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/covers Admins and Managers/)).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Reason')).not.toBeInTheDocument();
    expect(service.setSignInRules).not.toHaveBeenCalled();
    await ue.click(within(dialog).getByRole('button', { name: 'Change rule' }));
    await waitFor(() => expect(service.setSignInRules).toHaveBeenCalledWith('admin_manager', undefined));
    expect(toast.success).toHaveBeenCalled();
  });

  it('covering fewer people needs a reason before it can be confirmed', async () => {
    const ue = userEvent.setup();
    render(<SignInRulesScreen {...props} />);
    await ue.click(await screen.findByRole('radio', { name: 'No one' }));
    await ue.click(screen.getByRole('button', { name: 'Save' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/other platform moderators are told/i)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Change rule' })).toBeDisabled();
    await ue.type(within(dialog).getByLabelText('Reason'), 'Testing the rule');
    await ue.click(within(dialog).getByRole('button', { name: 'Change rule' }));
    await waitFor(() => expect(service.setSignInRules).toHaveBeenCalledWith('none', 'Testing the rule'));
  });

  it('saves nothing when the confirmation is cancelled', async () => {
    const ue = userEvent.setup();
    render(<SignInRulesScreen {...props} />);
    await ue.click(await screen.findByRole('radio', { name: 'No one' }));
    await ue.click(screen.getByRole('button', { name: 'Save' }));
    await ue.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Go back' }));
    expect(service.setSignInRules).not.toHaveBeenCalled();
  });

  it('shows why a refused change was refused', async () => {
    vi.mocked(service.setSignInRules).mockRejectedValue(new Error('Platform moderator access required'));
    const ue = userEvent.setup();
    render(<SignInRulesScreen {...props} />);
    await ue.click(await screen.findByRole('radio', { name: 'Admins and Managers' }));
    await ue.click(screen.getByRole('button', { name: 'Save' }));
    await ue.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Change rule' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Platform moderator access required'));
  });
});
