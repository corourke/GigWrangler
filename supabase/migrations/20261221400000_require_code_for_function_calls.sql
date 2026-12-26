-- Database function calls (/rpc/...) ask for the two-factor sign-in code the way table access already does.
--
-- Tables and stored files carry a rule that refuses a session which still owes its code. Functions
-- the app calls run with elevated rights and are not covered by those rules, so the API's
-- per-request check (account_setup_gate, set as the API role's pre-request setting by
-- 20261217200000) now applies it to them too, in one place. A session that still owes the code may
-- call only two_factor_requirement, which the sign-in screens need before the code is entered.
--
-- Unchanged: table and file access (their own rules), signed-out and service-role requests (no
-- signed-in user, so nothing is checked), and any session that does not owe a code. Paths that are
-- not function calls cost nothing extra; for a function call, a session that has entered its code
-- (or signed in with Google) is let through on its token alone, without a lookup.

CREATE OR REPLACE FUNCTION public.account_setup_gate() RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_path text := current_setting('request.path', true);
BEGIN
  IF auth.uid() IS NULL THEN RETURN; END IF;

  -- A function call from a session that still owes the sign-in code.
  IF v_path LIKE '/rpc/%' AND v_path <> '/rpc/two_factor_requirement' AND NOT public.mfa_satisfied() THEN
    RAISE EXCEPTION 'Two-factor sign-in required' USING ERRCODE = '42501';
  END IF;

  -- An account that has not finished setting up may only load its own data.
  IF public.account_setup_complete() THEN RETURN; END IF;
  IF v_path = ANY (ARRAY['/rpc/get_complete_user_data', '/rpc/get_user_profile_secure', '/rpc/two_factor_requirement']) THEN
    RETURN;
  END IF;
  RAISE EXCEPTION 'Finish setting up your account first.' USING ERRCODE = '42501';
END;
$$;
REVOKE ALL ON FUNCTION public.account_setup_gate() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.account_setup_gate() TO authenticated, anon, service_role;
