-- Removes exactly what seed-gigs.sql made on DEV: gigs tagged 'perf-seed-453' and the rows that hang off them. Safe to run twice.
BEGIN;
SET LOCAL session_replication_role = 'replica';
DELETE FROM public.gig_staff_assignments WHERE slot_id IN (SELECT s.id FROM public.gig_staff_slots s JOIN public.gigs g ON g.id = s.gig_id WHERE 'perf-seed-453' = ANY (g.tags));
DELETE FROM public.gig_staff_slots       WHERE gig_id IN (SELECT id FROM public.gigs WHERE 'perf-seed-453' = ANY (tags));
DELETE FROM public.gig_kit_assignments   WHERE gig_id IN (SELECT id FROM public.gigs WHERE 'perf-seed-453' = ANY (tags));
DELETE FROM public.gig_participants      WHERE gig_id IN (SELECT id FROM public.gigs WHERE 'perf-seed-453' = ANY (tags));
DELETE FROM public.gigs                  WHERE 'perf-seed-453' = ANY (tags) AND title LIKE 'Perf Gig %';
COMMIT;
-- Check: this should return 0 for every table.
SELECT (SELECT count(*) FROM public.gigs WHERE 'perf-seed-453' = ANY (tags)) AS gigs_left,
       (SELECT count(*) FROM public.gigs WHERE title LIKE 'Perf Gig %') AS titled_left;
