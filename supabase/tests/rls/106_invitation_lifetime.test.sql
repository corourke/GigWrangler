-- An invitation lasts 30 days: a new one and a re-sent one. Invitations already pending keep the
-- date they have. Checks read as: rls_test.expect(label, <rows seen or affected, -1 = rejected>, expected).
CREATE FUNCTION rls_test.invite(p_actor text, p_org text, p_email text, p_role text) RETURNS int
LANGUAGE plpgsql AS $$
DECLARE
  v_actor uuid := rls_test.u(p_actor);
  v_org uuid := rls_test.u(p_org);
BEGIN
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', v_actor::text, true);
    SET LOCAL ROLE authenticated;
    PERFORM public.invite_user_to_organization(v_org, p_email, p_role, NULL, NULL, NULL::uuid);
    RESET ROLE;
    RETURN 1;
  EXCEPTION WHEN OTHERS THEN
    RESET ROLE;
    RETURN -1;
  END;
END $$;
-- 1 when the pending invitation for that address expires about 30 days from now (a minute of slack each way).
CREATE FUNCTION rls_test.lasts_30_days(p_org text, p_email text) RETURNS int LANGUAGE sql AS $$
  SELECT count(*)::int FROM invitations
   WHERE organization_id = rls_test.u(p_org) AND email = p_email AND status = 'pending'
     AND expires_at BETWEEN now() + interval '30 days' - interval '1 minute' AND now() + interval '30 days' + interval '1 minute'
$$;

SELECT rls_test.expect('A new invitation is made', rls_test.invite('a_manager', 'org_a', 'newbie@example.test', 'Staff'), 1);
SELECT rls_test.expect('It lasts 30 days', rls_test.lasts_30_days('org_a', 'newbie@example.test'), 1);

-- A re-sent invitation gets a fresh 30 days, whatever date it had.
UPDATE invitations SET expires_at = now() + interval '1 day' WHERE organization_id = rls_test.u('org_a') AND email = 'newbie@example.test';
SELECT rls_test.expect('It is sent again', rls_test.invite('a_manager', 'org_a', 'newbie@example.test', 'Staff'), 1);
SELECT rls_test.expect('and lasts 30 days from the new send', rls_test.lasts_30_days('org_a', 'newbie@example.test'), 1);

-- An invitation made earlier keeps its own date: nothing here touches an invitation that is not re-sent.
INSERT INTO invitations (organization_id, email, role, status, invited_by, token, expires_at)
  VALUES (rls_test.u('org_a'), 'older@example.test', 'Viewer', 'pending', rls_test.u('a_admin'), 'tok-older', now() + interval '3 days');
SELECT rls_test.expect('Sending another person an invitation', rls_test.invite('a_manager', 'org_a', 'another@example.test', 'Viewer'), 1);
SELECT rls_test.expect('leaves an older pending invitation on its date',
  (SELECT count(*)::int FROM invitations WHERE email = 'older@example.test'
     AND expires_at BETWEEN now() + interval '3 days' - interval '1 minute' AND now() + interval '3 days' + interval '1 minute'), 1);
