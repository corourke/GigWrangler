-- #513: the ledger of Google Calendar events made for off-span Prep entries (schedule_entry_sync_status).
-- A person reads only their own rows; nobody signed in can write (the edge function, as the service role, does); anon sees nothing.
-- Checks read as: rls_test.expect(label, <rows seen or affected, -1 = rejected>, expected).
INSERT INTO rls_test.ids VALUES
  ('pe_entry_a', '00000000-0000-0000-0000-0000000013a1'),
  ('pe_entry_b', '00000000-0000-0000-0000-0000000013a2');

-- 1 when the statement is refused (as the script's own role, so it is the table's constraints speaking), 0 when it goes through.
CREATE FUNCTION rls_test.refused(p_sql text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE p_sql; RETURN false; EXCEPTION WHEN OTHERS THEN RETURN true; END;
END $$;

-- As the service role (this script): one row for each of two people, on the shared gig.
INSERT INTO schedule_entry_sync_status (entry_id, gig_id, user_id, google_event_id, content_hash, sync_status) VALUES
  (rls_test.u('pe_entry_a'), rls_test.u('gig'), rls_test.u('a_admin'), 'prep00000000000000000000000013a1', 'h1', 'synced'),
  (rls_test.u('pe_entry_b'), rls_test.u('gig'), rls_test.u('b_admin'), 'prep00000000000000000000000013a2', 'h2', 'synced');

SELECT rls_test.expect('a person sees only their own ledger rows (A)', rls_test.visible(rls_test.u('a_admin'), 'public.schedule_entry_sync_status'), 1);
SELECT rls_test.expect('... (B)', rls_test.visible(rls_test.u('b_admin'), 'public.schedule_entry_sync_status'), 1);
SELECT rls_test.expect('A cannot see B''s row', rls_test.visible(rls_test.u('a_admin'), 'public.schedule_entry_sync_status',
  format('user_id = %L', rls_test.u('b_admin'))), 0);
SELECT rls_test.expect('a person with no row sees none', rls_test.visible(rls_test.u('c_admin'), 'public.schedule_entry_sync_status'), 0);
SELECT rls_test.expect('signed out sees nothing', rls_test.try_anon('SELECT * FROM public.schedule_entry_sync_status'), -1);

SELECT rls_test.expect('a signed-in person cannot add a row for themselves', rls_test.try(rls_test.u('a_admin'), format(
  'INSERT INTO schedule_entry_sync_status (entry_id, gig_id, user_id, google_event_id, sync_status) VALUES (%L, %L, %L, %L, %L)',
  gen_random_uuid(), rls_test.u('gig'), rls_test.u('a_admin'), 'prep00000000000000000000000099a1', 'synced')), -1);
SELECT rls_test.expect('... nor for someone else', rls_test.try(rls_test.u('a_admin'), format(
  'INSERT INTO schedule_entry_sync_status (entry_id, gig_id, user_id, google_event_id, sync_status) VALUES (%L, %L, %L, %L, %L)',
  gen_random_uuid(), rls_test.u('gig'), rls_test.u('b_admin'), 'prep00000000000000000000000099a2', 'synced')), -1);
SELECT rls_test.expect('... nor change their own row', rls_test.try(rls_test.u('a_admin'),
  'UPDATE schedule_entry_sync_status SET sync_status = ''failed'''), -1);
SELECT rls_test.expect('... nor delete it', rls_test.try(rls_test.u('a_admin'), 'DELETE FROM schedule_entry_sync_status'), -1);
SELECT rls_test.expect('the rows are untouched', (SELECT count(*)::int FROM schedule_entry_sync_status), 2);

-- A status outside synced, failed and pending is refused, and so is an event id Google would not accept (base32hex: a-v and 0-9; the column allows up to 255 characters).
SELECT rls_test.expect('a status outside synced, failed and pending is refused', CASE WHEN rls_test.refused(format(
    'INSERT INTO schedule_entry_sync_status (entry_id, gig_id, user_id, google_event_id, sync_status) VALUES (%L, %L, %L, %L, %L)',
    gen_random_uuid(), rls_test.u('gig'), rls_test.u('a_admin'), 'prep00000000000000000000000bad01', 'nonsense')) THEN 1 ELSE 0 END, 1);
SELECT rls_test.expect('an event id with a letter Google would refuse is refused', CASE WHEN rls_test.refused(format(
    'INSERT INTO schedule_entry_sync_status (entry_id, gig_id, user_id, google_event_id, sync_status) VALUES (%L, %L, %L, %L, %L)',
    gen_random_uuid(), rls_test.u('gig'), rls_test.u('a_admin'), 'gwprep000000000000000000000bad02', 'synced')) THEN 1 ELSE 0 END, 1);

-- The real id shape ("prep" + a uuid without hyphens) goes through as the service role.
SELECT rls_test.expect('an event id made the real way ("prep" + uuid without hyphens) is accepted', CASE WHEN rls_test.refused(format(
    'INSERT INTO schedule_entry_sync_status (entry_id, gig_id, user_id, google_event_id, sync_status) VALUES (%L, %L, %L, %L, %L)',
    gen_random_uuid(), rls_test.u('gig'), rls_test.u('c_admin'), 'prep' || replace(gen_random_uuid()::text, '-', ''), 'synced')) THEN 0 ELSE 1 END, 1);
DELETE FROM schedule_entry_sync_status WHERE user_id = rls_test.u('c_admin');

DELETE FROM gigs WHERE id = rls_test.u('gig');
SELECT rls_test.expect('deleting the gig removes its ledger rows', (SELECT count(*)::int FROM schedule_entry_sync_status), 0);
