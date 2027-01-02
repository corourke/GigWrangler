# Spec: a plain switch to turn off two-factor sign-in (for local and dev work)

**Status:** revised 2027-01-01 (replaces the first draft, which locked the switch to dev). **Waiting for Cameron's OK** before any code; queued after #676. This touches the sign-in rules, so it is reviewed line by line before merge. If something is not covered here, ask; do not improvise.

## 1. Cameron's words (via Forge)

- 6:41 PM: "We need a way to disable 2 factor authentication when running locally or a dev instance."
- 6:43 PM (replaces the 6:41 brief): "Just add a switch that works anywhere. It can be something in an `.env` file or really any config file." Relayed: drop the dev-only lock and the prod-refusal test; a plain config switch such as `DISABLE_2FA=true` that works in any environment; it must cover the server-side checks too; **off by default**; documented in `docs/development/ENGINEERING_NOTES.md` and the setup guide.

## 2. Design

The database already decides two-factor for every path (table rules, function calls, stored files, the server function all go through `mfa_required_for` and `mfa_satisfied`; the app reads `two_factor_requirement()`). So the switch is **one database setting** that all of them follow, and the app needs no flag of its own.

1. **The setting:** the database setting `app.disable_2fa`. Exactly `true` turns the requirement off. Absent or any other value means two-factor works as today. It is **off by default** and is never set by a migration.
2. **Where it is read:** a small function `two_factor_switched_off()` (stable, security definer, fixed search path, execute only for the roles that already call the two-factor functions). `mfa_required_for` returns false and `two_factor_requirement()` reports `required: false` and `bypassed: true` when it is on. Nothing else in the two-factor code changes; the server function asks the database, so it follows.
3. **Where you set it (the ".env" part):** `DISABLE_2FA=true` in the environment file (`.env.local`), or `DISABLE_2FA=false`. `scripts/two-factor-switch.sh on|off|status` reads that value (or its argument) and applies it to the database the CLI is linked to, or to a local database, printing **which project it is changing** first. Local `supabase db reset` applies `.env.local`'s value through `supabase/seed.sql`'s companion step. Changing the value on a hosted project is a deliberate run of the script (the person running it sees the project name; it asks for the project ref to be typed when the target is a hosted project).
4. **The app:** no code prompt and no setup reminder when `two_factor_requirement()` says `bypassed`. While the switch is on, the security page and the sign-in screen show a plain notice "Two-factor sign-in is switched off on this server" so it cannot be forgotten.
5. **Kept even though the lock is gone (cheap, none of it blocks use):** (a) a CI test that no migration file sets the setting, so a deploy can never turn it on by itself; (b) `deploy_prod.sh` prints a loud warning and a 5-second pause if the switch is on at the target (it does not refuse); (c) turning it on or off writes a row to the activity log (who, when, which project).
6. **Tests:** SQL tests (rls suite) set the setting for one transaction and prove: on gives no requirement and a satisfied session; off or absent gives today's behavior including an account that owes a code being refused; a unit test for the app reading `bypassed` and showing the notice; the migration test in 5a; a script test with a fake CLI (the printed project name, the typed-ref prompt for a hosted project).

## 3. Risk, in one line

This is a switch that can turn the second step off anywhere it is applied, prod included, by someone who can run the script against that project. It is off by default and visible when on. Cameron's call; the coordinator raises any further safeguard privately, not in this file.

## 4. Out of scope

Who must use two-factor, grace periods, the Google sign-in rule, the platform sign-in rules screen.

## 5. Acceptance (what Forge checks)

- Switch on (dev): sign in as an Admin with and without an enrolled factor: no prompt, no reminder, everything loads; the notice shows.
- Switch off (dev): prompts and reminders return exactly as today.
- The tests in 2.6 pass in CI; no migration sets the setting.

## 6. Open questions for Cameron

- Q1. With the switch on, should it also apply to accounts that already have an enrolled factor (default yes: the switch wins)?
- Q2. Are the three extras in 2.5 (warning at deploy, notice in the app, log entry) OK, or do you want any removed?
