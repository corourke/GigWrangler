-- Inviting an address again with another role: the pending person's role follows the latest
-- invitation (a person who has never signed in), and an active member's role is never changed.
-- Runs the invitation as the actor and KEEPS its effects (rls_test.try rolls them back), so the next
-- step sees them: 1 when it went through, -1 when it was refused.
CREATE FUNCTION rls_test.invite(p_actor text, p_org text, p_email text, p_role text) RETURNS int
LANGUAGE plpgsql AS $$
DECLARE
  -- Looked up first: the signed-in role can't read the test's id table.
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
-- How many member rows of that person in that org have that role (1 = it is that role).
CREATE FUNCTION rls_test.member_has_role(p_org text, p_email text, p_role text) RETURNS int
LANGUAGE sql AS $$
  SELECT count(*)::int FROM organization_members om JOIN public.users u ON u.id = om.user_id
   WHERE om.organization_id = rls_test.u(p_org) AND u.email = p_email AND om.role = p_role::public.user_role
$$;
CREATE FUNCTION rls_test.invitation_has_role(p_org text, p_email text, p_role text) RETURNS int
LANGUAGE sql AS $$
  SELECT count(*)::int FROM invitations
   WHERE organization_id = rls_test.u(p_org) AND email = p_email AND status = 'pending' AND role = p_role
$$;

-- A first invitation makes a pending member with that role.
SELECT rls_test.expect('A manager invites Staff', rls_test.invite('a_manager', 'org_a', 'newbie@example.test', 'Staff'), 1);
SELECT rls_test.expect('the pending member is Staff', rls_test.member_has_role('org_a', 'newbie@example.test', 'Staff'), 1);

-- Inviting again while the invitation is pending refreshes it AND the member's role.
SELECT rls_test.expect('A manager re-invites as Viewer', rls_test.invite('a_manager', 'org_a', 'newbie@example.test', 'Viewer'), 1);
SELECT rls_test.expect('the invitation is Viewer', rls_test.invitation_has_role('org_a', 'newbie@example.test', 'Viewer'), 1);
SELECT rls_test.expect('the pending member is now Viewer', rls_test.member_has_role('org_a', 'newbie@example.test', 'Viewer'), 1);
SELECT rls_test.expect('the pending member is no longer Staff', rls_test.member_has_role('org_a', 'newbie@example.test', 'Staff'), 0);

-- After cancelling the invitation (only the invitation row goes), a new invitation sets the role too.
DELETE FROM invitations WHERE organization_id = rls_test.u('org_a') AND email = 'newbie@example.test';
SELECT rls_test.expect('A manager invites again after a cancel, as Staff', rls_test.invite('a_manager', 'org_a', 'newbie@example.test', 'Staff'), 1);
SELECT rls_test.expect('the new invitation is Staff', rls_test.invitation_has_role('org_a', 'newbie@example.test', 'Staff'), 1);
SELECT rls_test.expect('the pending member is Staff again', rls_test.member_has_role('org_a', 'newbie@example.test', 'Staff'), 1);

-- Who may invite which role is unchanged: a Manager still can't make a pending person an Admin.
SELECT rls_test.expect('A manager re-invites as Admin', rls_test.invite('a_manager', 'org_a', 'newbie@example.test', 'Admin'), -1);
SELECT rls_test.expect('the pending member is still Staff', rls_test.member_has_role('org_a', 'newbie@example.test', 'Staff'), 1);
SELECT rls_test.expect('an Admin re-invites as Admin', rls_test.invite('a_admin', 'org_a', 'newbie@example.test', 'Admin'), 1);
SELECT rls_test.expect('the pending member is Admin', rls_test.member_has_role('org_a', 'newbie@example.test', 'Admin'), 1);

-- The membership guard still applies: a Manager can't change an Admin's pending role by re-inviting.
SELECT rls_test.expect('A manager re-invites a pending Admin as Staff', rls_test.invite('a_manager', 'org_a', 'newbie@example.test', 'Staff'), -1);
SELECT rls_test.expect('the pending Admin is unchanged', rls_test.member_has_role('org_a', 'newbie@example.test', 'Admin'), 1);

-- A person invited to another organization keeps that organization's role.
SELECT rls_test.expect('B admin invites the same address as Viewer', rls_test.invite('b_admin', 'org_b', 'newbie@example.test', 'Viewer'), 1);
SELECT rls_test.expect('A admin re-invites as Manager', rls_test.invite('a_admin', 'org_a', 'newbie@example.test', 'Manager'), 1);
SELECT rls_test.expect('org B''s pending member stays Viewer', rls_test.member_has_role('org_b', 'newbie@example.test', 'Viewer'), 1);
SELECT rls_test.expect('org A''s pending member is Manager', rls_test.member_has_role('org_a', 'newbie@example.test', 'Manager'), 1);

-- An active member is never changed by inviting (the invitation is refused, as before).
SELECT rls_test.expect('A admin invites an active member as Admin', rls_test.invite('a_admin', 'org_a', 'a_staff@example.test', 'Admin'), -1);
SELECT rls_test.expect('the active member is still Staff', rls_test.member_has_role('org_a', 'a_staff@example.test', 'Staff'), 1);
