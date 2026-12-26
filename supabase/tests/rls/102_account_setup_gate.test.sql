-- #533 step 2: an account that has not finished account setup (its password step is still pending) can
-- read and change nothing but its own profile, until it does. Checks read as:
-- rls_test.expect(label, <rows seen or affected, -1 = rejected>, expected).

-- The account's own record: flag it as still to finish setup, or clear it.
CREATE FUNCTION rls_test.set_setup(p_user text, p_pending boolean) RETURNS void LANGUAGE sql AS
  $$ UPDATE auth.users SET raw_app_meta_data = CASE WHEN p_pending THEN '{"must_change_password": true}'::jsonb
                                                    ELSE '{"must_change_password": false, "password_chosen": true}'::jsonb END
      WHERE id = rls_test.u(p_user) $$;
-- The API's per-request check, called as the account with a request path.
CREATE FUNCTION rls_test.gate(p_user text, p_path text) RETURNS int LANGUAGE sql AS
  $$ SELECT rls_test.try(rls_test.u(p_user), format(
       'DO $d$ BEGIN PERFORM set_config(%L, %L, true); PERFORM public.account_setup_gate(); END $d$', 'request.path', p_path)) $$;

CREATE FUNCTION rls_test.n(p_sql text) RETURNS int LANGUAGE plpgsql AS $$
DECLARE v int;
BEGIN
  EXECUTE p_sql INTO v;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RETURN -1;
END $$;

-- 1. Before: an Admin sees their organization and its gig, and their own and others' profiles.
SELECT rls_test.expect('An Admin sees their organization', rls_test.visible(rls_test.u('a_admin'), 'organizations', format('id = %L', rls_test.u('org_a'))), 1);
SELECT rls_test.expect('...and sees its members', (SELECT CASE WHEN rls_test.visible(rls_test.u('a_admin'), 'organization_members', 'true') > 1 THEN 1 ELSE 0 END), 1);
SELECT rls_test.expect('...and other people''s profiles', (SELECT CASE WHEN rls_test.visible(rls_test.u('a_admin'), 'users', format('id <> %L', rls_test.u('a_admin'))) > 0 THEN 1 ELSE 0 END), 1);

-- 2. An account that still has to finish setting up
SELECT rls_test.set_setup('a_admin', true);
SELECT rls_test.expect('sees nothing of its organization', rls_test.visible(rls_test.u('a_admin'), 'organizations', format('id = %L', rls_test.u('org_a'))), 0);
SELECT rls_test.expect('sees no memberships', rls_test.visible(rls_test.u('a_admin'), 'organization_members', 'true'), 0);
SELECT rls_test.expect('sees no gigs', rls_test.visible(rls_test.u('a_admin'), 'gigs', 'true'), 0);
SELECT rls_test.expect('still reads its own profile', rls_test.visible(rls_test.u('a_admin'), 'users', format('id = %L', rls_test.u('a_admin'))), 1);
SELECT rls_test.expect('does not read anyone else''s', rls_test.visible(rls_test.u('a_admin'), 'users', format('id <> %L', rls_test.u('a_admin'))), 0);
SELECT rls_test.expect('can''t change its organization', rls_test.try(rls_test.u('a_admin'), format(
  'UPDATE organizations SET name = name WHERE id = %L', rls_test.u('org_a'))), 0);
SELECT rls_test.expect('can''t add a member', rls_test.try(rls_test.u('a_admin'), format(
  'INSERT INTO organization_members (organization_id, user_id, role) VALUES (%L, %L, %L)', rls_test.u('org_a'), rls_test.u('b_viewer'), 'Viewer')), -1);
SELECT rls_test.expect('can still change its own profile', rls_test.try(rls_test.u('a_admin'), format(
  'UPDATE users SET first_name = first_name WHERE id = %L', rls_test.u('a_admin'))), 1);

-- 3. The API's per-request check lets only the setup calls through
SELECT rls_test.expect('loading its own data is allowed', rls_test.gate('a_admin', '/rpc/get_complete_user_data'), 0);
SELECT rls_test.expect('so is the two-factor check', rls_test.gate('a_admin', '/rpc/two_factor_requirement'), 0);
SELECT rls_test.expect('anything else is refused', rls_test.gate('a_admin', '/rpc/search_people'), -1);
SELECT rls_test.expect('a table read is refused', rls_test.gate('a_admin', '/gigs'), -1);
SELECT rls_test.expect('an unknown path is refused', rls_test.gate('a_admin', NULL), -1);

-- 4. Everyone else is untouched, and finishing setup lets the account through at once
SELECT rls_test.expect('another account is unaffected', rls_test.visible(rls_test.u('b_admin'), 'organizations', format('id = %L', rls_test.u('org_b'))), 1);
SELECT rls_test.expect('...and passes the per-request check', rls_test.gate('b_admin', '/rpc/search_people'), 0);
SELECT rls_test.expect('signed out has no effect on the check', rls_test.try_anon('SELECT public.account_setup_complete()'), -1);
SELECT rls_test.set_setup('a_admin', false);
SELECT rls_test.expect('once the password is chosen it sees its organization again', rls_test.visible(rls_test.u('a_admin'), 'organizations', format('id = %L', rls_test.u('org_a'))), 1);
SELECT rls_test.expect('...and passes the per-request check', rls_test.gate('a_admin', '/rpc/search_people'), 0);
UPDATE auth.users SET raw_app_meta_data = '{}'::jsonb WHERE id = rls_test.u('a_manager');
SELECT rls_test.expect('an account with no flag at all (every account today) is unaffected', rls_test.visible(rls_test.u('a_manager'), 'organizations', format('id = %L', rls_test.u('org_a'))), 1);

-- 5. Every table with row-level security has the rule, so a new one can't be missed.
SELECT rls_test.expect('No RLS table lacks the account-setup rule', rls_test.n($$
  SELECT count(*)::int FROM pg_tables t
  WHERE t.rowsecurity AND (t.schemaname = 'public' OR (t.schemaname = 'storage' AND t.tablename = 'objects'))
    AND NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = t.schemaname AND p.tablename = t.tablename
                    AND p.policyname = 'Account setup finished first' AND p.permissive = 'RESTRICTIVE')$$), 0);
