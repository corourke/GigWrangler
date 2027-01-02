# Spec: switch off two-factor sign-in on local and dev (never on prod)

**Status:** written 2027-01-01 by the coordinator from Cameron's request; **waiting for Cameron's OK** before any code. Queued after #676. This touches the sign-in rules, so it is reviewed line by line before merge. If something is not covered here, ask; do not improvise.

## 1. Cameron's words (via Forge, 2027-01-01 6:41 PM)

"We need a way to disable 2 factor authentication when running locally or a dev instance."
Requirements relayed with it: no second-factor prompt at sign-in and no setup reminder when running locally (`npm run dev`) or against the dev Supabase project; **impossible on prod** (a prod build or a prod database must ignore any flag, and the server-side checks must refuse it on prod, proved by a test); on by default for local and dev, easy to turn off so two-factor itself can still be tested on dev; documented in `docs/development/ENGINEERING_NOTES.md` and the setup guide.

## 2. Design (one switch, decided in the database, followed by everything else)

The database already decides two-factor for every path: table rules, function calls, stored files and the server function all go through `mfa_required_for` and `mfa_satisfied`, and the app reads `two_factor_requirement()` to decide what to show. So the switch lives in **one place, the database**, and the browser needs no flag of its own.

1. **Two settings, both database-level, both set by hand on dev and local only, never by a migration:** `app.environment` (must equal `dev` exactly) and `app.skip_two_factor` (must equal `on` exactly). The skip applies only when **both** hold. Absent, empty, `prod`, `off` or anything else means two-factor works as it does today. Neither setting exists on prod.
2. **Where it is read:** a small function `two_factor_dev_skip()` (stable, security definer, fixed search path, execute only for the database roles that already call the two-factor functions) returns true only under both settings. `mfa_required_for` returns false and `two_factor_requirement()` reports `required: false` and `bypassed: true` when it is true. `mfa_satisfied()` needs no other change; the server function asks the database, so it follows.
3. **Client:** shows no code prompt and no setup reminder when `two_factor_requirement()` says `bypassed`. Nothing is read from the build environment, so a prod build has no flag to honor. The settings page shows a visible "Two-factor sign-in is switched off on this environment" notice so nobody forgets on dev.
4. **Turning it on and off:** `scripts/dev-two-factor.sh on|off|status` runs the `ALTER DATABASE ... SET` for the two settings, **only after reading the project ref from `supabase/.temp/project-ref` and refusing anything but the dev ref or a local database**. Local: `supabase/seed.sql` sets both settings (seed runs only on local `db reset`). Dev: set once to start (default on), `off` to test two-factor.
5. **Prod guards (three, independent):**
   a. No migration file may contain `app.environment`, `app.skip_two_factor` or `ALTER DATABASE` (a CI test greps the migrations), so a deploy can never set them.
   b. `deploy_prod.sh` refuses to run if it finds either setting on the target database (read-only query, before anything is applied).
   c. The function requires the **exact** value `dev`: there is no value that means "anything but prod".
6. **Tests:** SQL tests (rls suite) set the two settings for one transaction and prove: both set gives no requirement and satisfied; only one set gives today's behavior; `app.environment` = `prod` with skip on gives today's behavior; an account that owes a code is refused as today when neither is set. A unit test for the client reading `bypassed`. A CI test for 5a. A test that `scripts/dev-two-factor.sh` refuses a prod ref.

## 3. Out of scope

Any change to who must use two-factor, grace periods, the Google sign-in rule, or the platform sign-in rules screen. Production behavior does not change in any way.

## 4. Acceptance (what Forge checks)

- Dev with the switch on: sign in as an Admin with and without an enrolled factor: no code prompt, no reminder, all screens load; the notice shows on the security page.
- Dev with the switch off: prompts and reminders return exactly as today.
- Prod (read-only check): the two settings are absent; sign-in unchanged.
- The tests in section 2.6 pass in CI.

## 5. Open questions for Cameron

- Q1. On dev, should the switch also apply to accounts that already have an enrolled factor (default yes: the switch wins, and you turn it off to test the code)?
- Q2. Is `scripts/dev-two-factor.sh` (run by the coordinator or you) the right way to flip it, or do you want a visible toggle in the dev build?
