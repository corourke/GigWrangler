import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getSignInRules, setSignInRules, listSignInRuleChanges, TWO_FACTOR_ROLE_LABELS } from './signInRules.service';
import { createClient } from '../utils/supabase/client';

vi.mock('../utils/supabase/client', () => ({ createClient: vi.fn() }));

describe('signInRules.service', () => {
  let rpc: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    rpc = vi.fn();
    (createClient as any).mockReturnValue({ rpc });
  });

  it('reads the rule through the moderator-only function', async () => {
    rpc.mockResolvedValue({ data: { two_factor_roles: 'admin', updated_at: null, updated_by_name: null }, error: null });
    await expect(getSignInRules()).resolves.toMatchObject({ two_factor_roles: 'admin' });
    expect(rpc).toHaveBeenCalledWith('get_sign_in_rules');
  });

  it('sets the rule with the reason (blank is sent as none)', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    await setSignInRules('none', '  testing  ');
    expect(rpc).toHaveBeenCalledWith('set_sign_in_rules', { p_two_factor_roles: 'none', p_reason: 'testing' });
    await setSignInRules('admin_manager');
    expect(rpc).toHaveBeenLastCalledWith('set_sign_in_rules', { p_two_factor_roles: 'admin_manager', p_reason: null });
  });

  it('passes the database\'s refusal on', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Say why this rule is covering fewer people' } });
    await expect(setSignInRules('none')).rejects.toThrow('Say why this rule is covering fewer people');
  });

  it('lists the recent changes', async () => {
    rpc.mockResolvedValue({ data: [{ changed_at: '2026-01-01T00:00:00Z', changed_by_name: 'Pat Mod', rule: 'two_factor_roles', old_value: 'admin', new_value: 'none', loosening: true, reason: 'x' }], error: null });
    const rows = await listSignInRuleChanges();
    expect(rows).toHaveLength(1);
    expect(rpc).toHaveBeenCalledWith('list_sign_in_rule_changes', { p_limit: 20 });
  });

  it('names each choice in plain words', () => {
    expect(TWO_FACTOR_ROLE_LABELS).toEqual({ admin: 'Admins', admin_manager: 'Admins and Managers', none: 'No one' });
  });
});
