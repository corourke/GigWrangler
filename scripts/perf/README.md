# Gig list timing (#453)

Measures the Gigs list in a real browser against a build that talks to the **dev** Supabase project: how long until the first gig
shows, how long until every data request has finished (the conflict flags arrive last), how many data requests there were and how
many KB the gigs query returned. Desktop (1280 wide) and phone (390 wide; the phone also gets a warm run).

Nothing here touches production. Check it before measuring (step 2).

## Steps

1. **Two builds, in two folders.** `main` now, and the build from before both changes (#454 and #455) for the "before" column, `b0b5db60`:
   ```bash
   git clone <repo> perf-main   && (cd perf-main && git checkout main)
   git clone <repo> perf-before && (cd perf-before && git checkout b0b5db60)
   # in each: copy .env.development.local in, then
   npm ci && npx vite build --mode development
   ```
   (`--mode development` reads `.env.development.local`, which points at the dev project.)
2. **Check each build points at dev only:** `grep -c qcrzwsazasaojqoqxwnr dist/assets/*.js | grep -v ':0'` finds the dev project ref;
   `grep -l hqnnhtxcxedisasvtbqv dist/assets/*.js` must print nothing (that is the production ref).
3. **Serve each one:** `npx vite preview --port 4173` in perf-main, `--port 4174` in perf-before.
4. **Install Playwright once** in the folder you run the script from: `npm install --no-save playwright && npx playwright install chromium`.
5. **Seed the dev data** (the coordinator runs `seed-gigs.sql` for n = 20, 200, 1000 one at a time; each needs `cleanup-gigs.sql` before the next).
6. **Sign in once per build** with the dev demo login (secrets stay in the environment; the saved sign-in is git-ignored):
   ```bash
   EMAIL=... PASSWORD=... node scripts/perf/gig-list-timing.mjs login --base http://localhost:4173
   ```
   If it stops at an organization picker, run it again with `--headed` and pick the demo organization. For the phone view the app may ask
   to enrol the device: run `login --view phone --headed` once and do it.
7. **Measure** (5 runs, 150 ms added to every request, desktop and phone):
   ```bash
   node scripts/perf/gig-list-timing.mjs measure --base http://localhost:4173 --label main   --view both
   node scripts/perf/gig-list-timing.mjs measure --base http://localhost:4174 --label before --view both
   ```
   Repeat for each seed size (20, 200, 1000), changing `--label` (for example `main-200`). The script prints the table rows and saves all runs
   to `scripts/perf/results-<label>.json`.
8. **Clean up:** run `cleanup-gigs.sql`; its last query must show 0 and 0.

## Table to fill in (medians of 5)

| Gigs | Build | View | Load | List visible (ms) | Settled (ms) | Data requests | Gigs payload (KB) |
|---|---|---|---|---|---|---|---|
| 17 (seed) | before | desktop | cold | | | | |
| 17 (seed) | main | desktop | cold | | | | |
| 20 | before / main | desktop, phone | cold, warm | | | | |
| 200 | before / main | desktop, phone | cold, warm | | | | |
| 1000 | before / main | desktop, phone | cold, warm | | | | |

Targets (#453): desktop list visible under 1.5 s and conflict flags within 3 s after that; phone list visible under 1 s warm.
"List visible" is the first seeded gig title ("Perf Gig …") showing; "Settled" is the last data request finishing (never earlier than the list showing). A run that never goes quiet within 90 s is flagged and the script exits with status 2. The script also prints the first cold run's requests in order, with start and end times: that list is the critical path. With no seeded gigs,
pass `--gig-text` with the title of any gig you know is in the list.
