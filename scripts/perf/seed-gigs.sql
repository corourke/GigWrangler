-- #453 timing seed: N synthetic gigs in the DEMO organization, on the DEV project only. Never run this on production.
-- Every row it makes is either a gig tagged 'perf-seed-453' (title "Perf Gig 0001" ...) or hangs off such a gig (participants, staff
-- slots, staff assignments and kit assignments are deleted with it), so cleanup-gigs.sql removes exactly these and nothing else.
-- Fill in the five values below (the queries at the bottom of this comment find them), set n (20, 200 or 1000), run the whole file
-- once, measure, then run cleanup-gigs.sql.
--
--   select id, name from organizations order by name;                     -- demo_org, venue_org, act_org
--   select id, email from users where email like '%demo%';                -- admin_user (the demo admin)
--   select id, name from staff_roles limit 5;                             -- role_id
--   select id, name from kits where organization_id = '<demo_org>' limit 5;  -- kit_ids (optional: leave the array empty for none)
BEGIN;
SET LOCAL session_replication_role = 'replica';   -- no triggers (activity log, notifications) for the synthetic rows
DO $$
DECLARE
  n          int    := 200;
  demo_org   uuid   := '00000000-0000-0000-0000-000000000000';
  venue_org  uuid   := '00000000-0000-0000-0000-000000000000';
  act_org    uuid   := '00000000-0000-0000-0000-000000000000';
  admin_user uuid   := '00000000-0000-0000-0000-000000000000';
  role_id    uuid   := '00000000-0000-0000-0000-000000000000';
  kit_ids    uuid[] := ARRAY[]::uuid[];
  i int; g uuid; s uuid; starts timestamptz; k uuid;
BEGIN
  IF demo_org = '00000000-0000-0000-0000-000000000000' OR admin_user = '00000000-0000-0000-0000-000000000000' THEN
    RAISE EXCEPTION 'Fill in the values at the top first';
  END IF;
  IF EXISTS (SELECT 1 FROM public.gigs WHERE 'perf-seed-453' = ANY (tags)) THEN
    RAISE EXCEPTION 'Perf gigs already exist: run cleanup-gigs.sql first';
  END IF;
  FOR i IN 1..n LOOP
    g := gen_random_uuid();
    -- Half in the past and half ahead, spread over about ten months, four hours each.
    starts := date_trunc('hour', now()) + (CASE WHEN i % 2 = 0 THEN 1 ELSE -1 END * (1 + (i * 7) % 300)) * interval '1 day';
    INSERT INTO public.gigs (id, title, status, tags, start, "end", timezone, created_by, updated_by, owner_organization_id)
    VALUES (g, 'Perf Gig ' || lpad(i::text, 4, '0'), (CASE WHEN starts < now() THEN 'Completed' ELSE 'Booked' END)::public.gig_status,
            ARRAY['perf-seed-453'], starts, starts + interval '4 hours', 'America/New_York', admin_user, admin_user, demo_org);
    INSERT INTO public.gig_participants (gig_id, organization_id, role) VALUES
      (g, demo_org, 'Production'), (g, venue_org, 'Venue'), (g, act_org, 'Act');
    FOR k IN 1..2 LOOP
      s := gen_random_uuid();
      INSERT INTO public.gig_staff_slots (id, gig_id, staff_role_id, organization_id) VALUES (s, g, role_id, demo_org);
      INSERT INTO public.gig_staff_assignments (slot_id, user_id, status) VALUES (s, admin_user, 'Confirmed');
    END LOOP;
    IF array_length(kit_ids, 1) > 0 THEN
      INSERT INTO public.gig_kit_assignments (gig_id, kit_id, organization_id, assigned_by)
      VALUES (g, kit_ids[1 + (i % array_length(kit_ids, 1))], demo_org, admin_user);
    END IF;
  END LOOP;
END $$;
COMMIT;
