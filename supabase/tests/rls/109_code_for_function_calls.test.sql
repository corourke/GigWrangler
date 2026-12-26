-- The API's per-request check also asks for the two-factor code on database function calls (/rpc/...):
-- a session that still owes the code can call only two_factor_requirement. Table paths, signed-out
-- calls and sessions that don't owe a code are unchanged. Checks read as:
-- rls_test.expect(label, <rows seen or affected, -1 = rejected>, expected).

CREATE FUNCTION rls_test.n(p_sql text) RETURNS int LANGUAGE plpgsql AS $$
DECLARE v int;
BEGIN
  EXECUTE p_sql INTO v;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RETURN -1;
END $$;
CREATE FUNCTION rls_test.grace_over(p_user text) RETURNS void LANGUAGE sql AS
  $$ UPDATE public.user_mfa_requirements SET required_after = now() - interval '1 day' WHERE user_id = rls_test.u(p_user) $$;
-- The API's per-request check, as the account, with a path and a session's aal and sign-in method.
CREATE FUNCTION rls_test.gate(p_user text, p_path text, p_aal text DEFAULT 'aal1', p_method text DEFAULT 'password') RETURNS int LANGUAGE plpgsql AS $$
DECLARE r int;
BEGIN
  PERFORM set_config('request.jwt.claim.aal', p_aal, true);
  PERFORM set_config('request.jwt.claim.amr', format('[{"method":"%s"}]', p_method), true);
  r := rls_test.try(rls_test.u(p_user), format(
    'DO $d$ BEGIN PERFORM set_config(%L, %L, true); PERFORM public.account_setup_gate(); END $d$', 'request.path', p_path));
  PERFORM set_config('request.jwt.claim.aal', '', true);
  PERFORM set_config('request.jwt.claim.amr', '', true);
  RETURN r;
END $$;

-- 1. Nobody owes a code yet: every path passes ----------------------------------------------------------------------
SELECT rls_test.expect('Admin in grace: function calls pass', rls_test.gate('a_admin', '/rpc/get_complete_user_data'), 0);
SELECT rls_test.expect('Staff with no authenticator: function calls pass', rls_test.gate('a_staff', '/rpc/search_people'), 0);

-- 2. An Admin past the grace period, no code ----------------------------------------------------------------------------
SELECT rls_test.grace_over('a_admin');
SELECT rls_test.expect('Past grace, no code: a function call is refused', rls_test.gate('a_admin', '/rpc/get_complete_user_data'), -1);
SELECT rls_test.expect('...any function', rls_test.gate('a_admin', '/rpc/search_people'), -1);
SELECT rls_test.expect('...one that does not exist, too', rls_test.gate('a_admin', '/rpc/no_such_function'), -1);
SELECT rls_test.expect('...but the two-factor check is let through', rls_test.gate('a_admin', '/rpc/two_factor_requirement'), 0);
SELECT rls_test.expect('A table path is not this check''s business (the table rules apply)', rls_test.gate('a_admin', '/gigs'), 0);
SELECT rls_test.expect('A path with a similar start is not let through', rls_test.gate('a_admin', '/rpc/two_factor_requirement_x'), -1);
SELECT rls_test.expect('With the code: function calls pass', rls_test.gate('a_admin', '/rpc/search_people', 'aal2'), 0);
SELECT rls_test.expect('Google sign-in counts as satisfied', rls_test.gate('a_admin', '/rpc/search_people', 'aal1', 'oauth'), 0);

-- 3. Someone with a verified authenticator --------------------------------------------------------------------------------
INSERT INTO auth.mfa_factors (user_id, status) VALUES (rls_test.u('a_staff'), 'unverified');
SELECT rls_test.expect('An unfinished setup does not owe a code', rls_test.gate('a_staff', '/rpc/search_people'), 0);
INSERT INTO auth.mfa_factors (user_id, status) VALUES (rls_test.u('a_staff'), 'verified');
SELECT rls_test.expect('A verified authenticator, no code: a function call is refused', rls_test.gate('a_staff', '/rpc/search_people'), -1);
SELECT rls_test.expect('...the two-factor check is let through', rls_test.gate('a_staff', '/rpc/two_factor_requirement'), 0);
SELECT rls_test.expect('...with the code it passes', rls_test.gate('a_staff', '/rpc/search_people', 'aal2'), 0);

-- 4. Someone who is no longer an Admin is not held to it ----------------------------------------------------------------------
SELECT rls_test.grace_over('b_admin');
UPDATE public.organization_members SET role = 'Admin' WHERE user_id = rls_test.u('b_manager');
UPDATE public.organization_members SET role = 'Manager' WHERE user_id = rls_test.u('b_admin');
SELECT rls_test.expect('A former Admin past grace passes', rls_test.gate('b_admin', '/rpc/search_people'), 0);

-- 5. Signed out, and the account-setup rule, are as before ---------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT rls_test.expect('Signed out: the check does nothing',
  rls_test.n($$SELECT 1 FROM (SELECT set_config('request.path', '/rpc/search_people', true)) s, LATERAL (SELECT public.account_setup_gate()) g$$), 1);
UPDATE auth.users SET raw_app_meta_data = '{"must_change_password": true}'::jsonb WHERE id = rls_test.u('c_admin');
SELECT rls_test.expect('An account still to finish setup is still refused other function calls', rls_test.gate('c_admin', '/rpc/search_people'), -1);
SELECT rls_test.expect('...and still allowed its own data', rls_test.gate('c_admin', '/rpc/get_complete_user_data'), 0);
