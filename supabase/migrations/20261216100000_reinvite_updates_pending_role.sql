-- Re-inviting an address with a different role now changes the pending member's role too.
--
-- invite_user_to_organization refreshed a pending invitation's role but left the pending member row
-- as first created, and a new invitation after a cancel found that row and left it alone, so the
-- Team list and Pending Invitations disagreed (#509). Now the pending member (a person who has never
-- signed in: user_status 'pending') takes the latest invitation's role in both cases. An active
-- member is never changed (step 3 still refuses to invite them), and who may invite which role is
-- unchanged. A committed migration is not edited: this redefines the function, with only the two
-- UPDATEs marked below added to the definition in 20260929000000. Grants are kept by CREATE OR REPLACE.

CREATE OR REPLACE FUNCTION public.invite_user_to_organization(p_organization_id uuid, p_email text, p_role text, p_first_name text DEFAULT NULL::text, p_last_name text DEFAULT NULL::text, p_inviter_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_inviter_id UUID;
  v_user_id UUID;
  v_invitation_id UUID;
  v_new_user JSONB;
  v_invitation JSONB;
  v_is_resend BOOLEAN := FALSE;
BEGIN
  -- 1. Determine inviter ID (passed explicitly from Edge Function or from auth.uid())
  v_inviter_id := public.acting_user(p_inviter_id);
  
  IF v_inviter_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated: No inviter ID found';
  END IF;

  -- 2. Check if inviter has permission (Admin or Manager of the organization)
  IF NOT EXISTS (
    SELECT 1 FROM public.organization_members
    WHERE organization_id = p_organization_id
    AND user_id = v_inviter_id
    AND role IN ('Admin', 'Manager')
  ) THEN
    RAISE EXCEPTION 'Permission denied: Only Admins and Managers can invite users';
  END IF;

  -- Only an Admin may invite an Admin.
  IF p_role = 'Admin' AND public.member_role_in_org(p_organization_id, v_inviter_id) IS DISTINCT FROM 'Admin' THEN
    RAISE EXCEPTION 'Permission denied: Only Admins can invite an Admin';
  END IF;

  -- 3. Check for existing active user
  SELECT id INTO v_user_id FROM public.users WHERE email = p_email AND user_status = 'active';
  IF v_user_id IS NOT NULL THEN
    -- Check if they are already a member of this organization
    IF EXISTS (
      SELECT 1 FROM public.organization_members
      WHERE organization_id = p_organization_id
      AND user_id = v_user_id
    ) THEN
      RAISE EXCEPTION 'This user is already an active member of this organization.';
    END IF;
    
    RAISE EXCEPTION 'A user with this email already exists and is active in the system. Please use "Add Existing User" instead.';
  END IF;

  -- 4. Check for existing pending invitation
  SELECT id INTO v_invitation_id FROM public.invitations
    WHERE organization_id = p_organization_id
    AND email = p_email
    AND status = 'pending';
  
  IF v_invitation_id IS NOT NULL THEN
    -- Update existing invitation to refresh token and expiry
    UPDATE public.invitations
    SET token = gen_random_uuid()::text,
        expires_at = now() + interval '7 days',
        invited_by = v_inviter_id,
        role = p_role,
        updated_at = now()
    WHERE id = v_invitation_id
    RETURNING jsonb_build_object(
      'id', id,
      'organization_id', organization_id,
      'email', email,
      'role', role,
      'invited_by', invited_by,
      'status', status,
      'expires_at', expires_at
    ) INTO v_invitation;

    -- A person who has never signed in follows the latest invitation's role (never an active member).
    UPDATE public.organization_members om
    SET role = p_role::public.user_role
    FROM public.users u
    WHERE om.user_id = u.id
      AND om.organization_id = p_organization_id
      AND u.email = p_email
      AND u.user_status = 'pending'
      AND om.role IS DISTINCT FROM p_role::public.user_role;

    -- Get user data (they must exist if they have an invitation)
    SELECT jsonb_build_object(
      'id', id,
      'email', email,
      'first_name', first_name,
      'last_name', last_name,
      'user_status', user_status
    ) INTO v_new_user FROM public.users WHERE email = p_email;

    RETURN jsonb_build_object(
      'user', v_new_user,
      'invitation', v_invitation,
      'resend', true
    );
  END IF;

  -- 5. Create or get pending user (if no active user found in Step 3 and no pending invitation in Step 4)
  SELECT id INTO v_user_id FROM public.users WHERE email = p_email AND user_status = 'pending';
  
  IF v_user_id IS NULL THEN
    v_user_id := gen_random_uuid();
    INSERT INTO public.users (
      id, 
      email, 
      first_name, 
      last_name, 
      user_status
    ) VALUES (
      v_user_id,
      p_email,
      COALESCE(p_first_name, ''),
      COALESCE(p_last_name, ''),
      'pending'
    )
    RETURNING jsonb_build_object(
      'id', id,
      'email', email,
      'first_name', first_name,
      'last_name', last_name,
      'user_status', user_status
    ) INTO v_new_user;
  ELSE
    SELECT jsonb_build_object(
      'id', id,
      'email', email,
      'first_name', first_name,
      'last_name', last_name,
      'user_status', user_status
    ) INTO v_new_user FROM public.users WHERE id = v_user_id;
  END IF;

  -- 6. Add to organization_members if not already a member
  IF NOT EXISTS (
    SELECT 1 FROM public.organization_members
    WHERE organization_id = p_organization_id
    AND user_id = v_user_id
  ) THEN
    INSERT INTO public.organization_members (
      organization_id,
      user_id,
      role
    ) VALUES (
      p_organization_id,
      v_user_id,
      p_role::public.user_role
    );
  ELSE
    -- The pending person was already on the team (a cancelled invitation leaves them there):
    -- they take the role of this invitation. v_user_id is never an active user here (step 3).
    UPDATE public.organization_members
    SET role = p_role::public.user_role
    WHERE organization_id = p_organization_id
      AND user_id = v_user_id
      AND role IS DISTINCT FROM p_role::public.user_role;
  END IF;

  -- 7. Create invitation
  INSERT INTO public.invitations (
    organization_id,
    email,
    role,
    invited_by,
    token,
    expires_at,
    status
  ) VALUES (
    p_organization_id,
    p_email,
    p_role,
    v_inviter_id,
    gen_random_uuid()::text,
    now() + interval '7 days',
    'pending'
  )
  RETURNING jsonb_build_object(
    'id', id,
    'organization_id', organization_id,
    'email', email,
    'role', role,
    'invited_by', invited_by,
    'status', status,
    'expires_at', expires_at
  ) INTO v_invitation;

  -- 8. Return combined result
  RETURN jsonb_build_object(
    'user', v_new_user,
    'invitation', v_invitation,
    'resend', false
  );
END;
$function$;
