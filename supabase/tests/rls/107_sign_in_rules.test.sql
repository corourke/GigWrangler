-- A platform moderator chooses which roles two-factor sign-in covers (Admin as today, Admin + Manager, or
-- None). Anyone with a verified authenticator is always covered. Changes are recorded; a change that covers
-- fewer people needs a reason and tells the other moderators. Checks read as:
-- rls_test.expect(label, <rows seen or affected, -1 = rejected>, expected).
UPDATE public.users SET platform_moderator = true WHERE id IN (rls_test.u('c_viewer'), rls_test.u('a_viewer'));

CREATE FUNCTION rls_test.n(p_sql text) RETURNS int LANGUAGE plpgsql AS $$
DECLARE v int;
BEGIN
  EXECUTE p_sql INTO v;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RETURN -1;
END $$;
-- Whether the server's check says this person must use two-factor now: 1 yes, 0 no.
CREATE FUNCTION rls_test.required(p_user text) RETURNS int LANGUAGE sql AS
  $$ SELECT public.mfa_required_for(rls_test.u(p_user))::int $$;
CREATE FUNCTION rls_test.grace_over(p_user text) RETURNS void LANGUAGE sql AS
  $$ UPDATE public.user_mfa_requirements SET required_after = now() - interval '1 day' WHERE user_id = rls_test.u(p_user) $$;
-- The rule as the actor sets it, KEEPING the change: 1 = it went through, -1 = refused.
CREATE FUNCTION rls_test.set_rule(p_actor text, p_value text, p_reason text DEFAULT NULL) RETURNS int LANGUAGE plpgsql AS $$
DECLARE v_actor uuid := rls_test.u(p_actor);
BEGIN
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', v_actor::text, true);
    SET LOCAL ROLE authenticated;
    PERFORM public.set_sign_in_rules(p_value, p_reason);
    RESET ROLE;
    RETURN 1;
  EXCEPTION WHEN OTHERS THEN
    RESET ROLE;
    RETURN -1;
  END;
END $$;
-- The rule as the moderator reads it.
CREATE FUNCTION rls_test.rule_now(p_actor text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v_actor uuid := rls_test.u(p_actor); r jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_actor::text, true);
  SET LOCAL ROLE authenticated;
  r := public.get_sign_in_rules();
  RESET ROLE;
  RETURN r ->> 'two_factor_roles';
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN NULL;
END $$;

-- What the app asks before loading anything, as that person.
CREATE FUNCTION rls_test.requirement(p_user text, p_key text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', rls_test.u(p_user)::text, true);
  SET LOCAL ROLE authenticated;
  r := public.two_factor_requirement();
  RESET ROLE;
  RETURN r ->> p_key;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN NULL;
END $$;

-- 1. The default is today's behavior -----------------------------------------------------------------
SELECT rls_test.expect('The rule starts as Admin only', (rls_test.rule_now('c_viewer') = 'admin')::int, 1);
SELECT rls_test.grace_over('a_admin');
SELECT rls_test.expect('An Admin past grace is required', rls_test.required('a_admin'), 1);
SELECT rls_test.expect('A Manager is not', rls_test.required('a_manager'), 0);
SELECT rls_test.expect('Staff are not', rls_test.required('a_staff'), 0);
INSERT INTO auth.mfa_factors (user_id, status) VALUES (rls_test.u('a_staff'), 'verified');
SELECT rls_test.expect('Staff with an authenticator are', rls_test.required('a_staff'), 1);
SELECT rls_test.expect('The app is told a Manager is not covered', (rls_test.requirement('a_manager', 'required') = 'false')::int, 1);

-- 2. Who can read and change it ------------------------------------------------------------------------
SELECT rls_test.expect('An Admin who is not a moderator can not read the rule', rls_test.try(rls_test.u('a_admin'), 'SELECT public.get_sign_in_rules()'), -1);
SELECT rls_test.expect('...nor change it', rls_test.try(rls_test.u('a_admin'), $$SELECT public.set_sign_in_rules('none', 'because')$$), -1);
SELECT rls_test.expect('...nor read the changes', rls_test.try(rls_test.u('a_admin'), 'SELECT * FROM public.list_sign_in_rule_changes()'), -1);
SELECT rls_test.expect('Nobody signed in can', rls_test.try_anon($$SELECT public.set_sign_in_rules('none', 'because')$$), -1);
SELECT rls_test.expect('The table itself is not readable', rls_test.try(rls_test.u('c_viewer'), 'SELECT * FROM public.platform_sign_in_rules'), -1);
SELECT rls_test.expect('...nor the record of changes', rls_test.try(rls_test.u('c_viewer'), 'SELECT * FROM public.sign_in_rule_changes'), -1);
SELECT rls_test.expect('...nor writable', rls_test.try(rls_test.u('c_viewer'), $$UPDATE public.platform_sign_in_rules SET two_factor_roles = 'none'$$), -1);
SELECT rls_test.expect('A value that is not a rule is refused', rls_test.set_rule('c_viewer', 'everyone', 'x'), -1);

-- 3. Covering more people needs no reason; newly covered people get 14 days -------------------------------
CREATE TEMP TABLE t_before AS SELECT required_after FROM public.user_mfa_requirements WHERE user_id = rls_test.u('a_admin');
SELECT rls_test.expect('A moderator widens it to Admin + Manager, no reason needed', rls_test.set_rule('c_viewer', 'admin_manager'), 1);
SELECT rls_test.expect('The rule reads back', (rls_test.rule_now('c_viewer') = 'admin_manager')::int, 1);
SELECT rls_test.expect('A Manager now has a date 14 days out',
  rls_test.n($$SELECT count(*)::int FROM public.user_mfa_requirements WHERE user_id = rls_test.u('a_manager') AND required_after BETWEEN now() + interval '13 days' AND now() + interval '15 days'$$), 1);
SELECT rls_test.expect('...so is not required yet', rls_test.required('a_manager'), 0);
SELECT rls_test.expect('An Admin already covered keeps their own date',
  rls_test.n($$SELECT count(*)::int FROM public.user_mfa_requirements r, t_before b WHERE r.user_id = rls_test.u('a_admin') AND r.required_after = b.required_after$$), 1);
SELECT rls_test.grace_over('a_manager');
SELECT rls_test.expect('After the 14 days a Manager is required', rls_test.required('a_manager'), 1);
SELECT rls_test.expect('Staff are still not (no authenticator)', rls_test.required('a_viewer'), 0);
SELECT rls_test.expect('The app is told a Manager is covered', (rls_test.requirement('a_manager', 'required') = 'true')::int, 1);

-- 4. Covering fewer people needs a reason, is recorded, and tells the other moderators -----------------------
SELECT rls_test.expect('Narrowing it with no reason is refused', rls_test.set_rule('c_viewer', 'admin'), -1);
SELECT rls_test.expect('...a blank reason too', rls_test.set_rule('c_viewer', 'admin', '   '), -1);
SELECT rls_test.expect('The rule is unchanged', (rls_test.rule_now('c_viewer') = 'admin_manager')::int, 1);
SELECT rls_test.expect('With a reason it goes through', rls_test.set_rule('c_viewer', 'admin', 'Managers are not handling anything sensitive'), 1);
SELECT rls_test.expect('A Manager is no longer required, whatever their date', rls_test.required('a_manager'), 0);
SELECT rls_test.expect('An Admin still is', rls_test.required('a_admin'), 1);
SELECT rls_test.expect('The other moderator is told',
  (SELECT count(*)::int FROM public.notifications WHERE recipient_id = rls_test.u('a_viewer') AND type = 'sign_in_rule.loosened'), 1);
SELECT rls_test.expect('The one who made the change is not',
  (SELECT count(*)::int FROM public.notifications WHERE recipient_id = rls_test.u('c_viewer') AND type = 'sign_in_rule.loosened'), 0);
SELECT rls_test.expect('Widening told no one',
  (SELECT count(*)::int FROM public.notifications WHERE type = 'sign_in_rule.loosened' AND payload ->> 'to' = 'admin_manager'), 0);

-- 5. None: only people with an authenticator are covered -----------------------------------------------------
SELECT rls_test.expect('None needs a reason', rls_test.set_rule('c_viewer', 'none'), -1);
SELECT rls_test.expect('None with a reason', rls_test.set_rule('c_viewer', 'none', 'Testing the rule'), 1);
SELECT rls_test.expect('An Admin past grace is not required', rls_test.required('a_admin'), 0);
SELECT rls_test.expect('Staff with an authenticator still are', rls_test.required('a_staff'), 1);

-- 6. Covering people again starts their 14 days afresh -----------------------------------------------------------
SELECT rls_test.expect('Back to Admin', rls_test.set_rule('a_viewer', 'admin'), 1);
SELECT rls_test.expect('An Admin whose old date had passed has 14 days again',
  rls_test.n($$SELECT count(*)::int FROM public.user_mfa_requirements WHERE user_id = rls_test.u('a_admin') AND required_after BETWEEN now() + interval '13 days' AND now() + interval '15 days'$$), 1);
SELECT rls_test.expect('...so is not required yet', rls_test.required('a_admin'), 0);

-- 7. The record -------------------------------------------------------------------------------------------------------
SELECT rls_test.expect('Every change is recorded',
  (SELECT count(*)::int FROM public.sign_in_rule_changes WHERE rule = 'two_factor_roles'), 4);
SELECT rls_test.expect('...the ones that cover fewer people are marked, and keep their reason',
  (SELECT count(*)::int FROM public.sign_in_rule_changes WHERE loosening AND btrim(coalesce(reason, '')) <> ''), 2);
SELECT rls_test.expect('...with who changed it, and from and to',
  (SELECT count(*)::int FROM public.sign_in_rule_changes WHERE changed_by = rls_test.u('c_viewer') AND old_value = 'admin_manager' AND new_value = 'admin'), 1);
SELECT rls_test.expect('A moderator reads them', rls_test.try(rls_test.u('c_viewer'), 'SELECT * FROM public.list_sign_in_rule_changes()'), 4);
SELECT rls_test.expect('Changing nothing records nothing', rls_test.set_rule('c_viewer', 'admin'), 1);
SELECT rls_test.expect('...still four', (SELECT count(*)::int FROM public.sign_in_rule_changes), 4);

-- 8. A session that still owes the code can't use the screen's functions ----------------------------------------------
-- They bypass the table policies (security definer), so each asks for the code itself.
INSERT INTO auth.mfa_factors (user_id, status) VALUES (rls_test.u('a_viewer'), 'verified');
SELECT set_config('request.jwt.claim.aal', 'aal1', true);
SELECT rls_test.expect('Without the code: reading the rule is refused',
  rls_test.try(rls_test.u('a_viewer'), 'SELECT public.get_sign_in_rules()'), -1);
SELECT rls_test.expect('Without the code: the list of changes is refused',
  rls_test.try(rls_test.u('a_viewer'), 'SELECT * FROM public.list_sign_in_rule_changes()'), -1);
SELECT rls_test.expect('Without the code: changing the rule is refused',
  rls_test.set_rule('a_viewer', 'admin_manager'), -1);
SELECT set_config('request.jwt.claim.aal', 'aal2', true);
SELECT rls_test.expect('With the code: reading the rule works',
  rls_test.try(rls_test.u('a_viewer'), 'SELECT public.get_sign_in_rules()'), 1);
SELECT rls_test.expect('With the code: changing the rule works', rls_test.set_rule('a_viewer', 'admin_manager'), 1);
SELECT rls_test.expect('...and it changed', (rls_test.rule_now('a_viewer') = 'admin_manager')::int, 1);
SELECT set_config('request.jwt.claim.aal', '', true);
