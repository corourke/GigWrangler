-- #533, step 2: an account that was created or invited and has not yet chosen its own password
-- (auth app_metadata.must_change_password is still true) can read and change nothing but its own
-- profile until it has. Step 1 made the server function refuse it; this is the same rule in the
-- database, mirroring the two-factor rule (a restrictive policy on every table with row-level
-- security, and on stored files).
--
-- The flag is read from the account itself, so it is current the moment the password is chosen, not
-- when the sign-in token is next refreshed. An account with no flag (every account that exists today)
-- is unaffected.

-- 1. Whether the signed-in account has finished setting up. True with no signed-in user (signed out
--    and the service role are governed by the other policies, as before).
CREATE OR REPLACE FUNCTION public.account_setup_complete() RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN RETURN true; END IF;
  RETURN NOT coalesce(
    (SELECT u.raw_app_meta_data ->> 'must_change_password' = 'true' FROM auth.users u WHERE u.id = v_user),
    false);
END;
$$;
REVOKE ALL ON FUNCTION public.account_setup_complete() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.account_setup_complete() TO authenticated, service_role;

-- 2. The rule on every table with row-level security, and on stored files. Wrapped in a sub-select
--    so it is evaluated once per statement, not per row. The one exception is a person's own
--    profile row, which they can always read and change.
DO $$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT schemaname, tablename FROM pg_tables
    WHERE rowsecurity AND (schemaname = 'public' OR (schemaname = 'storage' AND tablename = 'objects'))
      AND NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = pg_tables.schemaname
                      AND p.tablename = pg_tables.tablename AND p.policyname = 'Account setup finished first')
  LOOP
    IF t.schemaname = 'public' AND t.tablename = 'users' THEN
      EXECUTE format(
        'CREATE POLICY %I ON %I.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.account_setup_complete()) OR id = (SELECT auth.uid())) WITH CHECK ((SELECT public.account_setup_complete()) OR id = (SELECT auth.uid()))',
        'Account setup finished first', t.schemaname, t.tablename);
    ELSE
      EXECUTE format(
        'CREATE POLICY %I ON %I.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.account_setup_complete())) WITH CHECK ((SELECT public.account_setup_complete()))',
        'Account setup finished first', t.schemaname, t.tablename);
    END IF;
  END LOOP;
END $$;

-- 3. The API's per-request check. Policies cover tables and files; functions the app calls that run
--    with elevated rights are not covered by them, so the API calls this before every request: an
--    account still to finish setup may only load its own data. Only a project that has the API's
--    pre-request setting gets it (the check is harmless without it, and the policies stand alone).
CREATE OR REPLACE FUNCTION public.account_setup_gate() RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_path text := current_setting('request.path', true);
BEGIN
  IF auth.uid() IS NULL OR public.account_setup_complete() THEN RETURN; END IF;
  IF v_path = ANY (ARRAY['/rpc/get_complete_user_data', '/rpc/get_user_profile_secure', '/rpc/two_factor_requirement']) THEN
    RETURN;
  END IF;
  RAISE EXCEPTION 'Finish setting up your account first.' USING ERRCODE = '42501';
END;
$$;
REVOKE ALL ON FUNCTION public.account_setup_gate() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.account_setup_gate() TO authenticated, anon, service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticator') THEN
    ALTER ROLE authenticator SET pgrst.db_pre_request = 'public.account_setup_gate';
    NOTIFY pgrst, 'reload config';
  END IF;
END $$;
