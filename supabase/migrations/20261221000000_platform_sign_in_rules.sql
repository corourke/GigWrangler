-- A platform moderator chooses which roles two-factor sign-in covers (#554, plan approved by Cameron).
--
--   admin          Admins (today's rule, and the default)
--   admin_manager  Admins and Managers
--   none           no role: only people who have set up an authenticator
--
-- Anyone with a verified authenticator always needs the code, whatever the rule. The grace period (14 days),
-- the Google sign-in rule and the account-setup rule are fixed and not part of this. A change that covers
-- fewer people needs a reason and tells the other platform moderators; every change is recorded.
-- Defaults reproduce today's behavior: nothing changes until a moderator changes it.

-- 1. The rule: one row, readable and writable only through the functions below -----------------------------
CREATE TABLE public.platform_sign_in_rules (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  two_factor_roles text NOT NULL DEFAULT 'admin' CHECK (two_factor_roles IN ('admin', 'admin_manager', 'none')),
  updated_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.platform_sign_in_rules DEFAULT VALUES;

CREATE TABLE public.sign_in_rule_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  changed_at timestamptz NOT NULL DEFAULT now(),
  changed_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  rule text NOT NULL,
  old_value text NOT NULL,
  new_value text NOT NULL,
  loosening boolean NOT NULL,
  reason text
);
CREATE INDEX idx_platform_sign_in_rules_updated_by ON public.platform_sign_in_rules (updated_by);
CREATE INDEX idx_sign_in_rule_changes_changed_by ON public.sign_in_rule_changes (changed_by);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['platform_sign_in_rules', 'sign_in_rule_changes'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    -- The rules every table with row-level security carries (two-factor sign-in, finished account setup).
    EXECUTE format(
      'CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.mfa_satisfied())) WITH CHECK ((SELECT public.mfa_satisfied()))',
      'Two-factor sign-in when required', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.account_setup_complete())) WITH CHECK ((SELECT public.account_setup_complete()))',
      'Account setup finished first', t);
  END LOOP;
END $$;

COMMENT ON TABLE public.platform_sign_in_rules IS
  'The app''s own sign-in rules a platform moderator can set (#554). One row. Changed only by set_sign_in_rules.';
COMMENT ON TABLE public.sign_in_rule_changes IS
  'Every change to a sign-in rule: who, from, to, and why. Append-only; read through list_sign_in_rule_changes.';

-- 2. Which roles a rule covers ------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.two_factor_roles_of(p_rule text) RETURNS text[]
LANGUAGE sql IMMUTABLE
AS $$ SELECT CASE p_rule WHEN 'admin' THEN ARRAY['Admin'] WHEN 'admin_manager' THEN ARRAY['Admin', 'Manager'] ELSE ARRAY[]::text[] END $$;
REVOKE ALL ON FUNCTION public.two_factor_roles_of(text) FROM PUBLIC, anon, authenticated;

-- Whether the rule now in force covers a role.
CREATE OR REPLACE FUNCTION public.two_factor_covers_role(p_role text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$ SELECT p_role = ANY (public.two_factor_roles_of((SELECT r.two_factor_roles FROM public.platform_sign_in_rules r))) $$;
REVOKE ALL ON FUNCTION public.two_factor_covers_role(text) FROM PUBLIC, anon, authenticated;

-- 3. The gate functions read the rule (Admin only gives today's answers) -------------------------------------------
CREATE OR REPLACE FUNCTION public.mfa_required_for(p_user_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = p_user_id AND f.status::text = 'verified')
      OR EXISTS (
           SELECT 1 FROM public.user_mfa_requirements r
           WHERE r.user_id = p_user_id AND r.required_after <= now()
             AND EXISTS (SELECT 1 FROM public.organization_members m
                          WHERE m.user_id = p_user_id AND public.two_factor_covers_role(m.role::text))
         )
$$;

CREATE OR REPLACE FUNCTION public.start_mfa_grace() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
BEGIN
  IF public.two_factor_covers_role(NEW.role::text) AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = NEW.user_id) THEN
    INSERT INTO public.user_mfa_requirements (user_id, required_after)
    VALUES (NEW.user_id, now() + interval '14 days')
    ON CONFLICT (user_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.two_factor_requirement() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT jsonb_build_object(
    'required', EXISTS (SELECT 1 FROM public.organization_members m WHERE m.user_id = auth.uid() AND public.two_factor_covers_role(m.role::text)),
    'required_after', (SELECT r.required_after FROM public.user_mfa_requirements r WHERE r.user_id = auth.uid()),
    'satisfied', public.mfa_satisfied()
  )
$$;

-- 4. Reading and changing the rule (platform moderators only) -------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_sign_in_rules() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  -- These bypass the table policies (security definer), so they ask for the sign-in code themselves.
  IF NOT public.mfa_satisfied() THEN
    RAISE EXCEPTION 'Two-factor sign-in required' USING ERRCODE = '42501';
  END IF;
  IF NOT public.is_platform_moderator() THEN
    RAISE EXCEPTION 'Platform moderator access required' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT jsonb_build_object(
    'two_factor_roles', r.two_factor_roles,
    'updated_at', r.updated_at,
    'updated_by_name', (SELECT NULLIF(btrim(u.first_name || ' ' || u.last_name), '') FROM public.users u WHERE u.id = r.updated_by))
    FROM public.platform_sign_in_rules r);
END $$;

CREATE OR REPLACE FUNCTION public.list_sign_in_rule_changes(p_limit integer DEFAULT 20)
RETURNS TABLE (changed_at timestamptz, changed_by_name text, rule text, old_value text, new_value text, loosening boolean, reason text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  -- These bypass the table policies (security definer), so they ask for the sign-in code themselves.
  IF NOT public.mfa_satisfied() THEN
    RAISE EXCEPTION 'Two-factor sign-in required' USING ERRCODE = '42501';
  END IF;
  IF NOT public.is_platform_moderator() THEN
    RAISE EXCEPTION 'Platform moderator access required' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT c.changed_at, NULLIF(btrim(u.first_name || ' ' || u.last_name), ''), c.rule, c.old_value, c.new_value, c.loosening, c.reason
      FROM public.sign_in_rule_changes c LEFT JOIN public.users u ON u.id = c.changed_by
     ORDER BY c.changed_at DESC, c.id
     LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 20), 100));
END $$;

-- Sets which roles two-factor sign-in covers. A change that covers fewer people needs a reason.
-- People newly covered get 14 days from now, whatever date they had stored before (they were not covered
-- then); people no longer covered simply stop being checked. Authenticator holders are unaffected.
CREATE OR REPLACE FUNCTION public.set_sign_in_rules(p_two_factor_roles text, p_reason text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_old text;
  v_rank constant jsonb := '{"none": 0, "admin": 1, "admin_manager": 2}';
  v_loosening boolean;
  v_reason text := NULLIF(btrim(p_reason), '');
BEGIN
  -- These bypass the table policies (security definer), so they ask for the sign-in code themselves.
  IF NOT public.mfa_satisfied() THEN
    RAISE EXCEPTION 'Two-factor sign-in required' USING ERRCODE = '42501';
  END IF;
  IF NOT public.is_platform_moderator() THEN
    RAISE EXCEPTION 'Platform moderator access required' USING ERRCODE = '42501';
  END IF;
  IF p_two_factor_roles IS NULL OR NOT (v_rank ? p_two_factor_roles) THEN
    RAISE EXCEPTION 'Choose Admin, Admin and Manager, or None' USING ERRCODE = '22023';
  END IF;

  SELECT two_factor_roles INTO v_old FROM public.platform_sign_in_rules FOR UPDATE;
  IF v_old = p_two_factor_roles THEN
    RETURN;
  END IF;

  v_loosening := (v_rank ->> p_two_factor_roles)::int < (v_rank ->> v_old)::int;
  IF v_loosening AND v_reason IS NULL THEN
    RAISE EXCEPTION 'Say why this rule is covering fewer people' USING ERRCODE = '22023';
  END IF;

  -- Newly covered: a role the new rule covers and the old one did not (for a person who held no covered role).
  INSERT INTO public.user_mfa_requirements (user_id, required_after)
  SELECT DISTINCT m.user_id, now() + interval '14 days'
    FROM public.organization_members m
    JOIN public.users u ON u.id = m.user_id
   WHERE m.role::text = ANY (public.two_factor_roles_of(p_two_factor_roles))
     AND NOT EXISTS (SELECT 1 FROM public.organization_members o
                      WHERE o.user_id = m.user_id AND o.role::text = ANY (public.two_factor_roles_of(v_old)))
  ON CONFLICT (user_id) DO UPDATE SET required_after = EXCLUDED.required_after;

  UPDATE public.platform_sign_in_rules SET two_factor_roles = p_two_factor_roles, updated_by = v_actor, updated_at = now() WHERE id;

  INSERT INTO public.sign_in_rule_changes (changed_by, rule, old_value, new_value, loosening, reason)
  VALUES (v_actor, 'two_factor_roles', v_old, p_two_factor_roles, v_loosening, v_reason);

  IF v_loosening THEN
    INSERT INTO public.notifications (recipient_id, type, payload)
    SELECT m.id, 'sign_in_rule.loosened',
           jsonb_build_object('rule', 'two_factor_roles', 'from', v_old, 'to', p_two_factor_roles,
             'changed_by_name', COALESCE((SELECT NULLIF(btrim(a.first_name || ' ' || a.last_name), '') FROM public.users a WHERE a.id = v_actor), 'A moderator'))
      FROM public.users m
     WHERE m.platform_moderator AND m.id <> v_actor;
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.get_sign_in_rules() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_sign_in_rule_changes(integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_sign_in_rules(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_sign_in_rules() TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_sign_in_rule_changes(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_sign_in_rules(text, text) TO authenticated;
