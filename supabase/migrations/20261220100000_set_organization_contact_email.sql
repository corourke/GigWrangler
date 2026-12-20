-- Add, change or clear the email of a contact who has no login.
--
-- Same permission as the other contact fields (user_can_manage_org_contacts). A person who has a login
-- is refused here, whatever the caller sends: that email belongs to their account, not to the contact
-- list. The email must look like one, and may not already be on another person (compared without
-- regard to case, as sign-up compares). Each change is logged for the organization, without the
-- addresses.
CREATE OR REPLACE FUNCTION public.set_organization_contact_email(p_member_id uuid, p_email text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_org uuid;
  v_user uuid;
  v_old text;
  v_status text;
  v_name text;
  v_new text := NULLIF(btrim(p_email), '');
  v_change text;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '28000';
  END IF;

  SELECT organization_id, user_id INTO v_org, v_user FROM public.organization_members WHERE id = p_member_id;
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'Member not found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.user_can_manage_org_contacts(v_org, v_actor) THEN
    RAISE EXCEPTION 'Permission denied: Only Admins and Managers of this organization, or of a gig it participates in, can edit contacts'
      USING ERRCODE = '42501';
  END IF;

  SELECT email, user_status, btrim(first_name || ' ' || last_name) INTO v_old, v_status, v_name
    FROM public.users WHERE id = v_user FOR UPDATE;

  IF v_status IS DISTINCT FROM 'contact' OR EXISTS (SELECT 1 FROM auth.users WHERE id = v_user) THEN
    RAISE EXCEPTION 'Only the email of a contact with no login can be changed here' USING ERRCODE = '42501';
  END IF;

  IF v_new IS NOT NULL AND v_new !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Enter a valid email address' USING ERRCODE = '22023';
  END IF;

  IF v_new IS NOT DISTINCT FROM v_old THEN
    RETURN;
  END IF;

  IF v_new IS NOT NULL AND EXISTS (SELECT 1 FROM public.users WHERE lower(email) = lower(v_new) AND id <> v_user) THEN
    RAISE EXCEPTION 'A person with this email already exists -- search for them and add them as an existing person instead.'
      USING ERRCODE = '23505';
  END IF;

  BEGIN
    UPDATE public.users SET email = v_new WHERE id = v_user;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'A person with this email already exists -- search for them and add them as an existing person instead.'
      USING ERRCODE = '23505';
  END;

  v_change := CASE WHEN v_new IS NULL THEN 'removed' WHEN v_old IS NULL THEN 'added' ELSE 'changed' END;
  INSERT INTO public.activity_log (organization_id, actor_id, event_type, entity_type, entity_id, gig_id, context)
  SELECT v_org, v_actor, 'contact.email_changed', 'contact', v_user, NULL,
         jsonb_build_object(
           'context_version', 1,
           'actor_display_name', COALESCE(NULLIF(btrim(concat_ws(' ', a.first_name, a.last_name)), ''), a.email, ''),
           'actor_org_name', COALESCE((SELECT name FROM public.organizations WHERE id = v_org), ''),
           'contact_name', v_name,
           'change', v_change)
    FROM (SELECT 1) one LEFT JOIN public.users a ON a.id = v_actor;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_organization_contact_email(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_organization_contact_email(uuid, text) TO authenticated;
