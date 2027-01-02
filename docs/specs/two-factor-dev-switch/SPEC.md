# Spec: a plain switch that skips the two-factor code step (for testing and demo videos)

**Status:** final direction from Cameron 2027-01-01 7:02 PM, treated as his go. Build after #676 (merged). This touches the sign-in rules, so it is reviewed line by line before merge. If something is not covered here, ask; do not improvise. **Neutral wording everywhere in code, tests, PR text and docs: this is a testing switch; describe what it does, nothing about how to abuse it.**

## 1. Cameron's words (via Forge)

- 6:41 PM: "We need a way to disable 2 factor authentication when running locally or a dev instance."
- 6:43 PM: "Just add a switch that works anywhere. It can be something in an `.env` file or really any config file." A plain config switch such as `DISABLE_2FA=true` that works in any environment, covers the server-side checks, **off by default**, documented in `docs/development/ENGINEERING_NOTES.md` and the setup guide. (The dev-only lock and the prod-refusal test are dropped.)
- 7:01 PM: "The app should run almost exactly like it does when 2-factor auth is on."
- 7:02 PM (final): "I don't want the screen to say that two-factor is switched off. The purposes of this is for testing and for making demo videos." **No visible notice anywhere, including the Security page.** The screens look exactly as they do with two-factor on and the code already entered. The switch applies to everyone, including accounts with an authenticator. The three safeguards stay, all invisible in the app: the CI check on migrations, the warning and pause in `deploy_prod.sh`, and the activity-log entry.

## 2. Behavior

With the switch on, every session acts as if the code was already entered: the code prompt never appears, the setup reminder never appears, every table, function call, stored file and server-function path that requires the code lets the session through, and the app's screens are otherwise unchanged (an account with an authenticator keeps its normal Security settings view; an account without one sees what it sees today). With the switch off or absent, behavior is exactly as today. Off by default.

## 3. Design (the engineer confirms in the plan, before code)

1. **One database setting** `app.disable_2fa`; exactly `true` means on. Absent or anything else means off. Never set by a migration.
2. **Where it is read:** one small function (stable, security definer, fixed search path, execute only for the roles that already call the two-factor functions). `mfa_satisfied()` returns true when it is on; `mfa_required_for` follows so the server function (which asks the database) passes too. `two_factor_requirement()` reports the session as satisfied, and otherwise reports what it reports today (so the app shows no prompt and no notice). **The plan must say exactly how the app decides to show the code prompt today** (it may also read the session's assurance level from the sign-in service, not only `two_factor_requirement()`), and make the app follow `satisfied` so it never prompts with the switch on. No new visible text in the app.
3. **Where you set it:** `DISABLE_2FA=true|false` in `.env.local`. `scripts/two-factor-switch.sh on|off|status` reads that value (or its argument) and applies it to the database the CLI is linked to, or to a local database, printing which project it is changing first; for a hosted project it asks for the project ref to be typed. `supabase db reset` applies the `.env.local` value locally.
4. **Invisible safeguards:** (a) a CI test that no migration file sets the setting; (b) `deploy_prod.sh` prints a warning and pauses 5 seconds when the setting is on at the target (it does not refuse); (c) flipping the switch through the script writes an activity-log entry (who, when, which project). None of these shows in the app.
5. **Tests:** SQL tests (rls suite) set the setting for one transaction and prove: on gives a satisfied session for an account with an enrolled factor, an account owing a code, and an account with no requirement; off or absent gives today's behavior including refusing a session that owes a code; a unit test for the app never prompting when the server says satisfied; the migration test in 4a; a script test with a fake CLI (project name printed, typed-ref prompt for a hosted project).

## 4. Out of scope

Who must use two-factor, grace periods, the Google sign-in rule, the platform sign-in rules screen.

## 5. Acceptance (what Forge checks, with the switch on, on dev)

Sign in as an Admin with an enrolled factor and as an account without one: no prompt, no reminder, every screen loads, **nothing on any screen says two-factor is off**, and the Security page looks as it does with the code entered. With the switch off: prompts and reminders return exactly as today. Tests in 3.5 pass in CI; no migration sets the setting.
