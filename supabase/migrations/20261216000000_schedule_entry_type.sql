-- Typed schedule entries (#503): each entry keeps its free-text name (activity_type) and gets a
-- type. The type alone decides whether the entry stretches the gig's start and end (Prep never
-- does). Existing rows are 'other' through the default, so nothing changes for existing gigs.
--
-- A CHECK rather than an enum: this table's name column already moved from an enum to text
-- (20260926000000) so the list is easy to change; changing a CHECK is one migration.

ALTER TABLE public.gig_schedule_entries
  ADD COLUMN entry_type text NOT NULL DEFAULT 'other',
  ADD CONSTRAINT gig_schedule_entries_entry_type_check
    CHECK (entry_type IN ('prep', 'travel', 'load_in', 'soundcheck', 'show', 'load_out', 'other'));

-- For the availability checks, which look up Prep entries by time.
CREATE INDEX idx_gig_schedule_entries_prep_start
  ON public.gig_schedule_entries (start_time)
  WHERE entry_type = 'prep';
