# Engineering notes

Written by the Engineering Lead so a fresh or compacted engineer can carry on. **Public repo: demo data only, no secrets, no real gig, client or people names, no amounts or personal information.** Cameron's decisions and the rules every agent follows are in [DECISIONS.md](../DECISIONS.md); the live board is [WORK_PLAN.md](../../WORK_PLAN.md); the user guide's notes are in [DOCS_NOTES.md](./DOCS_NOTES.md).

## How a change goes through

1. Plan first (what, where, risk, tests); start only after approval. Ask when something is unclear; do not improvise beyond a spec.
2. Branch from `main`. **Failing test first, in its own commit**, then the fix. Never edit a migration that is already applied anywhere (new file; the coordinator applies to dev, Cameron to prod; say which migrations a PR carries and which are already on dev).
3. Before every push: `npx eslint src`, `npx tsc --noEmit -p .`, `npx vitest run`, `npm run build`, `npm run check:bundle`; delete `dev-dist` after a build. CI (jobs `ci`, `edge`, `rls`) runs only on PRs targeting `main`. There is no Deno and no local Postgres here, so edge functions and SQL/rls tests run for the first time in CI.
4. PR body: what changes, the exact user-facing strings for the Docs Lead, a dev smoke list for Forge, manual deployment steps (migrations, function deploys), neutral wording. Send the Docs Lead the PR number, branch and strings **before** calling it green; their commit lands on your branch (pull before pushing; a code push after their commit means telling them). Re-read the PR head before posting "Ready for coordinator re-review: <full sha>" (only after CI is green on that final head) and send the coordinator the head.
5. Never merge (Forge merges after a dev test). Merge `main` into a branch for conflicts; never rebase, force-push, push empty commits, or close and reopen a PR to kick CI.
6. GitHub access is `gh api` REST only (no `gh pr`/`gh issue`). Scratch files go in `$TMPDIR`. Never print a token or secret value.
7. Public text (PR titles and bodies, commits, code comments, test names, issues): nothing exploitable and no description of how a gap could be abused; security findings go to Cameron privately. Use invented data (`example.test` emails, demo gigs).

## Who does what on dev and prod

- **You (an engineer):** code, tests, PR, migration files. You never apply a migration, deploy a function or touch prod. Dev (`qcrzwsazasaojqoqxwnr`) is read-only/test for you.
- **Coordinator:** applies a migration to dev from a green PR head (and diffs it against what dev has), verifies it, **deploys the `server` edge function to dev when a PR changes it** (`supabase functions deploy server --project-ref <dev ref> --use-api` from a checkout of the PR head; Forge's box has no Supabase token), and posts the green head to Forge. Also runs the seed/cleanup SQL on dev for the timing kit and deletes Forge's listed test rows. A migration is never edited once it is on dev; a change is a new file.
- **Forge:** runs the PR's dev smoke list and the timing kit, merges after a pass, and lists the test rows he made.
- **Cameron:** only Cameron runs `./deploy_prod.sh` (he types "deploy" himself; a relayed message does not count) (gates, backups, migrations, functions, frontend, smoke check) and applies prod migrations. Google Calendar cannot be smoke-tested on dev (no Google connection): mocked tests carry it.
- How to run the checks: see "How a change goes through" (the five commands). A docs-only PR (`docs/` paths) skips the `ci` and `docs` jobs; a change under `website/docs/` runs the docs job; anything else runs `ci`, and `supabase/` changes also run `edge` and `rls`.

## Things that are not obvious from the code

**Tests and CI**
- `mockResolvedValueOnce` / `mockRejectedValueOnce` queues leak into later tests; `mockReset` them in `beforeEach`.
- Date-proof tests: `TEST_NOW` (in `src/test/setup.ts`) fakes only `Date`; never pin a test to a real calendar date.
- rls suite rules (`supabase/tests/rls`): every table with RLS needs both restrictive policies, "Two-factor sign-in when required" and "Account setup finished first"; every foreign key needs an index that starts with the FK column. A CHECK with a regex repetition count over 255 fails at run time in Postgres.
- `check:bundle` measures the entry chunk with a dummy Sentry DSN (about 72 KB more than a local build): limit 880,000 bytes; script files max 120 (`scripts/bundleSize.mjs`). A `vite.config.ts` change (`experimentalMinChunkSize`, `manualChunks`) moves both numbers; measure them the way CI builds (`VITE_SENTRY_DSN=... npm run build`).
- `const load = cond ? import('./A') : import('./B')` makes the bundler give both branches one merged preload list; write one import statement per screen (see `src/routes/prefetch.ts`).
- The service worker (Workbox precache) holds every built file after the first visit, so chunk work only helps a first visit and the first load after a deploy.

**Database and edge functions**
- Migrations are in `supabase/migrations`, applied by the coordinator to dev, by Cameron (`./deploy_prod.sh`) to prod; check `supabase/.temp/project-ref` before any remote command. Dev is `qcrzwsazasaojqoqxwnr`; prod is never touched by an engineer.
- New SQL functions must not take an actor argument: use `auth.uid()`. (Older helpers that take a user argument are a known, decided exception.)
- `activity_log` rows for a gig are readable by any member of the row's organization; a phone read should select only the numbers and ids it needs.
- PostgREST: an aliased embed can carry the filter (`mine:gig_participants!inner(organization_id)` with `.eq('mine.organization_id', id)`); this is how the gig list loads in one request.
- Google Calendar: a client-chosen event id must be base32hex (`a-v`, `0-9`); a deleted event keeps its id, so a create that meets 409 is written again as confirmed. The app's `deleteCalendarEvent(userId, eventId)` acts on the **caller's** calendar only (the server route ignores `userId`); anything that must reach other people's calendars runs on the server with each person's own connection (`remove-gig-prep-events` is the model: `removePrepEventsForAllUsers` in `supabase/functions/server/lib/pure/prepCalendarEvents.ts`).

**Phone inventory (`src/services/mobile/inventoryTracking.service.ts`, `src/components/mobile/inventory/`)**
- Tracking rows are append-only, newest wins; a container is one row on checkout modes (cascade); Unload keeps line-level rows. Lot order is `pickLots`: most pieces at home first, older lot on a tie (Cameron's rule, on purpose).
- The Exceptions feature is owned by its own spec, [specs/exceptions-every-mode](../specs/exceptions-every-mode/SPEC.md). Traps learned: Unload is excluded from every "maintenance/missing counts toward done" rule; the sheet's own Take total is planned against what is taken (`planAnyFills(..., { countMaintenance: false })`), only the whole-line tick subtracts maintenance; a tick over a lot line records the line less what is in maintenance; maintenance alone never completes a line; Missing is online-only and re-reads the list.
- The offline store, saved account and query cache belong to one person (`claimOfflineStore`, `claimQueryCache`); nothing of another person survives into a new sign-in.

**Sign-in and the gig list (#453)**
- The sign-in chain is: two-factor status → account data (`get_complete_user_data`) → conversion and a second read only for a profile that is not yet `active`. A parallel request ahead of the two-factor check was tried (#665) and measured within noise with no cold-load gain, so it was dropped: the cold cost was the list's script files, not the network chain. Start-of-boot prefetch of the list's files (`prefetchForUrl`) and the chunk merge (`vite.config.ts`) are what moved it.
- A sign-in path change needs a test per branch, including a failing request, and nothing from the account data may be shown, stored or claimed before the two-factor check lets the person through.
- Measure with `scripts/perf` (Forge runs it; the coordinator runs the seed/cleanup SQL on dev).

## Open work I leave (the live list is WORK_PLAN.md)

- **#662 (Prep entries to Google Calendar, #513):** green, in review. Follow-up brief: when a gig is deleted, remove the gig's **own** event from every connected person's calendar, not only the caller's (same server loop as `remove-gig-prep-events`, rows in `gig_sync_status`; tests first with mocked Google: two people, a revoked one does not block).
- **#673 (#453):** the phone saves today's day sheets after the screen has drawn (`useAfterFirstPaint`); in review.
- **#453 held or next:** B (start the gigs request from the saved organization at boot; needs written conditions first: nothing shown, stored or cached before the two-factor check allows it, organization confirmed as the person's, in-memory cache only, dropped on any difference, a test per branch); D (lean gig columns: audit per consumer: desktop list, phone list, `useGigNeighbours`, `useTrackingTabData`, `DaySheetGigPicker`, a test per consumer). E (render cached data before the two-factor check) is decided **no**.
- Other briefs queued by the coordinator: hide New gig from Staff; the sign-in screen's pending-to-active call; the equipment notes rename (`equipment_items.description` to `notes`, a later migration).
