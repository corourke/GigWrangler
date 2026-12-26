import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderWithQuery as render } from '../../test/renderWithQuery';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import EditOrganizationContactDialog from './EditOrganizationContactDialog';
import type { OrganizationContact } from './useOrganizationContacts';
import * as organizationService from '../../services/organization.service';
import { toast } from 'sonner';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../services/organization.service', () => ({
  getOrganizationContacts: vi.fn(),
  addOrganizationContact: vi.fn(),
  linkExistingPersonToOrganization: vi.fn(),
  updateOrganizationContact: vi.fn().mockResolvedValue({ success: true }),
  setOrganizationContactEmail: vi.fn().mockResolvedValue({ success: true }),
  setOrganizationPrimaryContact: vi.fn(),
  unsetOrganizationPrimaryContact: vi.fn(),
  removeOrganizationContact: vi.fn(),
}));

// All emails here are made up.
const contact = (over: { email?: string | null; user_status?: string } = {}): OrganizationContact => ({
  id: 'member-1', organization_id: 'org-1', user_id: 'user-1', role: 'Viewer', contact_title: null, is_primary_contact: false, created_at: '2026-01-01',
  user: { id: 'user-1', first_name: 'Pat', last_name: 'Contact', email: 'email' in over ? over.email! : null, phone: null, user_status: over.user_status ?? 'contact' } as any,
});

function open(c: OrganizationContact) {
  return render(<EditOrganizationContactDialog open onOpenChange={vi.fn()} orgId="org-1" contact={c} />);
}
const save = () => userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

beforeEach(() => vi.clearAllMocks());

describe('EditOrganizationContactDialog: email', () => {
  it('says "Update this contact", not "Update null", when there is no email', () => {
    open(contact());
    expect(screen.getByText('Update this contact')).toBeInTheDocument();
    expect(screen.queryByText(/null/)).not.toBeInTheDocument();
  });

  it('still names the email when there is one', () => {
    open(contact({ email: 'pat@example.test' }));
    expect(screen.getByText('Update pat@example.test')).toBeInTheDocument();
  });

  it('offers an Email field for a contact with no login, empty when it has none', () => {
    open(contact());
    expect(screen.getByLabelText('Email')).toHaveValue('');
  });

  it('shows a contact with a login\'s email as text only: no field to change it', () => {
    open(contact({ email: 'login@example.test', user_status: 'active' }));
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument();
    expect(screen.getAllByText('login@example.test').length).toBeGreaterThan(0);
  });

  it('adds an email only after the person confirms what it means', async () => {
    const ue = userEvent.setup();
    open(contact());
    await ue.type(screen.getByLabelText('Email'), 'pat@example.test');
    await ue.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(await screen.findByText(/takes over this contact/i)).toBeInTheDocument();
    expect(organizationService.setOrganizationContactEmail).not.toHaveBeenCalled();
    await ue.click(screen.getByRole('button', { name: 'Save email' }));
    await waitFor(() => expect(organizationService.setOrganizationContactEmail).toHaveBeenCalledWith('member-1', 'pat@example.test'));
    expect(organizationService.updateOrganizationContact).toHaveBeenCalled();
  });

  it('saves nothing when the confirmation is cancelled', async () => {
    const ue = userEvent.setup();
    open(contact());
    await ue.type(screen.getByLabelText('Email'), 'pat@example.test');
    await ue.click(screen.getByRole('button', { name: 'Save Changes' }));
    await ue.click(await screen.findByRole('button', { name: 'Go back' }));
    expect(organizationService.setOrganizationContactEmail).not.toHaveBeenCalled();
    expect(organizationService.updateOrganizationContact).not.toHaveBeenCalled();
  });

  it('confirms a changed email too', async () => {
    const ue = userEvent.setup();
    open(contact({ email: 'old@example.test' }));
    const field = screen.getByLabelText('Email');
    await ue.clear(field);
    await ue.type(field, 'new@example.test');
    await save();
    expect(await screen.findByText(/takes over this contact/i)).toBeInTheDocument();
  });

  it('clears an email with no confirmation', async () => {
    const ue = userEvent.setup();
    open(contact({ email: 'old@example.test' }));
    await ue.clear(screen.getByLabelText('Email'));
    await save();
    await waitFor(() => expect(organizationService.setOrganizationContactEmail).toHaveBeenCalledWith('member-1', ''));
    expect(screen.queryByText(/takes over this contact/i)).not.toBeInTheDocument();
  });

  it('leaves the email alone when it was not touched', async () => {
    open(contact({ email: 'same@example.test' }));
    await save();
    await waitFor(() => expect(organizationService.updateOrganizationContact).toHaveBeenCalled());
    expect(organizationService.setOrganizationContactEmail).not.toHaveBeenCalled();
  });

  it('refuses an address that is not one, and says so', async () => {
    const ue = userEvent.setup();
    open(contact());
    await ue.type(screen.getByLabelText('Email'), 'not-an-address');
    await save();
    expect(toast.error).toHaveBeenCalledWith('Enter a valid email address');
    expect(organizationService.setOrganizationContactEmail).not.toHaveBeenCalled();
    expect(organizationService.updateOrganizationContact).not.toHaveBeenCalled();
  });

  it('shows why the database refused it, and saves nothing else', async () => {
    vi.mocked(organizationService.setOrganizationContactEmail).mockRejectedValueOnce(new Error('A person with this email already exists'));
    const ue = userEvent.setup();
    open(contact());
    await ue.type(screen.getByLabelText('Email'), 'pat@example.test');
    await save();
    await ue.click(await screen.findByRole('button', { name: 'Save email' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('already exists')));
    expect(organizationService.updateOrganizationContact).not.toHaveBeenCalled();
  });
});
