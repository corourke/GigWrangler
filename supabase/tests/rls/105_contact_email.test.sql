-- A contact with no login can have an email added, changed or cleared by someone who may edit the
-- organization's contacts; a person with a login never can. Checks read as:
-- rls_test.expect(label, <rows seen or affected, -1 = rejected>, expected).
INSERT INTO rls_test.ids VALUES
  ('kc1',    '00000000-0000-0000-0000-0000000011a1'),  -- a contact in org A, no email, no login
  ('kc2',    '00000000-0000-0000-0000-0000000011a2'),  -- a contact in org A with an email, no login
  ('kc_b',   '00000000-0000-0000-0000-0000000011a3'),  -- a contact in org B
  ('orphan', '00000000-0000-0000-0000-0000000011a4');  -- an active profile in org A with no login
INSERT INTO public.users (id, email, first_name, last_name, user_status) VALUES
  (rls_test.u('kc1'), NULL, 'Kay', 'One', 'contact'),
  (rls_test.u('kc2'), 'taken@example.test', 'Kay', 'Two', 'contact'),
  (rls_test.u('kc_b'), NULL, 'Kay', 'Bee', 'contact'),
  (rls_test.u('orphan'), 'orphan@example.test', 'Or', 'Phan', 'active');
INSERT INTO organization_members (organization_id, user_id, role) VALUES
  (rls_test.u('org_a'), rls_test.u('kc1'), 'Viewer'),
  (rls_test.u('org_a'), rls_test.u('kc2'), 'Viewer'),
  (rls_test.u('org_a'), rls_test.u('orphan'), 'Viewer'),
  (rls_test.u('org_b'), rls_test.u('kc_b'), 'Viewer');

CREATE FUNCTION rls_test.member_of(p_org text, p_person text) RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT id FROM organization_members WHERE organization_id = rls_test.u(p_org) AND user_id = rls_test.u(p_person) $$;
-- As the actor, rolled back: rows affected, or -1 if refused.
CREATE FUNCTION rls_test.try_email(p_actor text, p_org text, p_person text, p_email text) RETURNS int LANGUAGE sql AS
  $$ SELECT rls_test.try(rls_test.u(p_actor), format('SELECT public.set_organization_contact_email(%L, %L)',
       rls_test.member_of(p_org, p_person), p_email)) $$;
-- As the actor, KEEPING the change: 1 = it went through, -1 = refused.
CREATE FUNCTION rls_test.set_email(p_actor text, p_org text, p_person text, p_email text) RETURNS int LANGUAGE plpgsql AS $$
DECLARE v_actor uuid := rls_test.u(p_actor); v_member uuid := rls_test.member_of(p_org, p_person);
BEGIN
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', v_actor::text, true);
    SET LOCAL ROLE authenticated;
    PERFORM public.set_organization_contact_email(v_member, p_email);
    RESET ROLE;
    RETURN 1;
  EXCEPTION WHEN OTHERS THEN
    RESET ROLE;
    RETURN -1;
  END;
END $$;

-- Who may
SELECT rls_test.expect('A Manager of the organization adds an email to a contact with no login', rls_test.try_email('a_manager', 'org_a', 'kc1', 'new1@example.test'), 1);
SELECT rls_test.expect('An Admin may too', rls_test.try_email('a_admin', 'org_a', 'kc1', 'new1@example.test'), 1);
SELECT rls_test.expect('Staff may not', rls_test.try_email('a_staff', 'org_a', 'kc1', 'new1@example.test'), -1);
SELECT rls_test.expect('A Viewer may not', rls_test.try_email('a_viewer', 'org_a', 'kc1', 'new1@example.test'), -1);
SELECT rls_test.expect('An unrelated organization''s Admin may not', rls_test.try_email('c_admin', 'org_a', 'kc1', 'new1@example.test'), -1);
SELECT rls_test.expect('An organization on a shared gig may, as for the other contact fields', rls_test.try_email('b_admin', 'org_a', 'kc1', 'new1@example.test'), 1);
SELECT rls_test.expect('An unrelated organization''s Admin can not reach B''s contact either', rls_test.try_email('c_admin', 'org_b', 'kc_b', 'new1@example.test'), -1);
SELECT rls_test.expect('Nobody signed in may not', rls_test.try_anon(format('SELECT public.set_organization_contact_email(%L, %L)', rls_test.member_of('org_a', 'kc1'), 'new1@example.test')), -1);

-- Who it is for
SELECT rls_test.expect('A person with a login can not have their email changed this way', rls_test.try_email('a_admin', 'org_a', 'a_viewer', 'other@example.test'), -1);
SELECT rls_test.expect('...not even by blanking it', rls_test.try_email('a_admin', 'org_a', 'a_viewer', ''), -1);
SELECT rls_test.expect('A profile that is active but has no login is not a contact either', rls_test.try_email('a_admin', 'org_a', 'orphan', 'other@example.test'), -1);

-- What it accepts
SELECT rls_test.expect('A made-up address is refused', rls_test.try_email('a_manager', 'org_a', 'kc1', 'not-an-address'), -1);
SELECT rls_test.expect('...so is one with a space', rls_test.try_email('a_manager', 'org_a', 'kc1', 'a b@example.test'), -1);
SELECT rls_test.expect('...and one with no dot after the @', rls_test.try_email('a_manager', 'org_a', 'kc1', 'a@example'), -1);
SELECT rls_test.expect('An email already on another person is refused, whatever its case', rls_test.try_email('a_manager', 'org_a', 'kc1', 'TAKEN@Example.test'), -1);
SELECT rls_test.expect('A contact keeping its own email is fine', rls_test.try_email('a_manager', 'org_a', 'kc2', 'taken@example.test'), 1);

-- What it does
SELECT rls_test.expect('Adding keeps the email, trimmed', rls_test.set_email('a_manager', 'org_a', 'kc1', '  New1@Example.test '), 1);
SELECT rls_test.expect('...stored', (SELECT count(*)::int FROM users WHERE id = rls_test.u('kc1') AND email = 'New1@Example.test'), 1);
SELECT rls_test.expect('Changing it works', rls_test.set_email('a_manager', 'org_a', 'kc2', 'changed2@example.test'), 1);
SELECT rls_test.expect('...stored', (SELECT count(*)::int FROM users WHERE id = rls_test.u('kc2') AND email = 'changed2@example.test'), 1);
SELECT rls_test.expect('Blank clears it', rls_test.set_email('a_manager', 'org_a', 'kc2', '   '), 1);
SELECT rls_test.expect('...to none', (SELECT count(*)::int FROM users WHERE id = rls_test.u('kc2') AND email IS NULL), 1);
SELECT rls_test.expect('Nothing else about the contact changed',
  (SELECT count(*)::int FROM users WHERE id = rls_test.u('kc1') AND first_name = 'Kay' AND last_name = 'One' AND user_status = 'contact'), 1);

-- The change is logged for the organization, without the addresses
SELECT rls_test.expect('Each change is logged for the organization',
  (SELECT count(*)::int FROM activity_log WHERE organization_id = rls_test.u('org_a') AND event_type = 'contact.email_changed' AND entity_id = rls_test.u('kc1')), 1);
SELECT rls_test.expect('...as added, changed or removed',
  (SELECT count(*)::int FROM activity_log WHERE event_type = 'contact.email_changed' AND context->>'change' IN ('added', 'changed', 'removed')), 3);
SELECT rls_test.expect('...with no address in it',
  (SELECT count(*)::int FROM activity_log WHERE event_type = 'contact.email_changed' AND context::text ~* 'example\.test'), 0);
