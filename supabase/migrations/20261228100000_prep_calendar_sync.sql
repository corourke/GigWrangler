-- Google Calendar events for off-span Prep entries (#513): the ledger of which event was written for which entry and person.
-- One row per (entry, person). There is deliberately NO foreign key on entry_id: when an entry is deleted its row must survive, so the
-- next sync can delete the Google event (a gig's delete cascades the rows, and the app removes that person's events first, as it
-- does for the gig's own event, #175). Only the edge function (service role) writes; a person reads only their own rows.
-- Google takes client-chosen event ids of base32hex only (a-v and 0-9; Google allows 5 to 1024 characters, ours are 36): the id is "prep" + the entry's uuid
-- without hyphens, and the check below keeps anything else out.
CREATE TABLE public.schedule_entry_sync_status (
  entry_id        uuid        NOT NULL,
  gig_id          uuid        NOT NULL REFERENCES public.gigs(id) ON DELETE CASCADE,
  user_id         uuid        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  google_event_id text        NOT NULL CHECK (google_event_id ~ '^[a-v0-9]{5,255}$'),
  content_hash    text,
  sync_status     text        NOT NULL DEFAULT 'pending' CHECK (sync_status IN ('synced', 'failed', 'pending')),
  sync_error      text,
  last_synced_at  timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (entry_id, user_id)
);

-- Each foreign key column leads an index (the gig's delete cascade, the person's delete cascade, and the per-gig sync lookups).
CREATE INDEX schedule_entry_sync_status_gig_user ON public.schedule_entry_sync_status (gig_id, user_id);
CREATE INDEX schedule_entry_sync_status_user_gig ON public.schedule_entry_sync_status (user_id, gig_id);

COMMENT ON TABLE public.schedule_entry_sync_status IS
  'Google Calendar events written for off-span Prep entries, one per entry and person. Written by the calendar edge function only.';

ALTER TABLE public.schedule_entry_sync_status ENABLE ROW LEVEL SECURITY;

CREATE POLICY "People read their own prep event rows" ON public.schedule_entry_sync_status
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

-- The two rules every table with row-level security carries (two-factor sign-in, and account setup finished first).
CREATE POLICY "Two-factor sign-in when required" ON public.schedule_entry_sync_status AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.mfa_satisfied())) WITH CHECK ((SELECT public.mfa_satisfied()));
CREATE POLICY "Account setup finished first" ON public.schedule_entry_sync_status AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.account_setup_complete())) WITH CHECK ((SELECT public.account_setup_complete()));

-- No policy allows a write, and the privileges go too, so a signed-in person cannot write even by mistake.
REVOKE ALL ON public.schedule_entry_sync_status FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.schedule_entry_sync_status TO authenticated;
GRANT ALL ON public.schedule_entry_sync_status TO service_role;
