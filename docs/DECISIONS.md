# Decisions and standing rules

**The durable memory of the project.** What Cameron has decided, in his words where it matters, and the rules every agent follows. It exists so a session can be replaced or compacted without losing what he asked for. **Read this and [WORK_PLAN.md](../WORK_PLAN.md) before starting work; when Cameron decides something, add it here the same day.** Older history: [WORK_LOG.md](../WORK_LOG.md) ("Settled decisions and closed threads"). Specs: [docs/specs/](./specs/).

**Public repo: no tax-return figures, prod amounts, client or gig names, payment details, real email addresses or personal information in anything committed; demo data only.**

## Standing rules

- **Models (Cameron, 2027-01-01 2:08 PM):** engineering (the Engineering Lead and every feature engineer) runs on **Opus at default effort, not high**. Start new engineers with `model: opus` and no effort override. One engineer at a time, briefed spec-first to cut rework rounds; watch the five-hour usage limits and tell Cameron in #assistants before a limit is about to stop work.
- **Spec first (from 2027-01-01).** Each feature has one spec in Cameron's words plus the mockup under `docs/specs/<feature>/`. The PR cites it and lists anything it does beyond the spec. If the spec does not cover something, ask before improvising. Forge tests against the spec, not only the PR's claims, and sends Cameron phone screenshots before any UI change merges.
- **One fresh engineer per feature**, started from a short brief (the spec, the mockup, the acceptance tests), one engineer at a time so usage stays spread across each 5-hour window; dropped when the PR merges. Coordinator, Engineering Lead and Docs Lead save their standing rules, decisions and open work to the repo and compact weekly or when a session gets large.
- Plan approval before code; a failing test before a fix; never edit a committed migration (new migration files only).
- Ask Cameron with the question prompt, one question at a time. A decision he types in chat is not asked again.
- **Prod is read-only by default.** Writes and deploys only with Cameron's explicit OK. Cameron runs `./deploy_prod.sh` himself and types "deploy" himself; a relayed message does not count. No skipped tests or gates, no empty commits to get green.
- Never print a token or secret value (logs, commits, PRs, issue comments); report status codes only.
- Security findings are reported to Cameron privately, not in public issues, PRs or commits.
- Docs merge with code: the Docs Lead's commit is on the PR branch before it is called green.
- A head is posted to Forge only when CI is green on that final head.
- Only start persistent sessions on Cameron's command.
- **Engineering rules and traps** (how a change goes through, what is not obvious from the code, who does what on dev and prod): [development/ENGINEERING_NOTES.md](./development/ENGINEERING_NOTES.md).

## Cameron's product decisions (newest first)

**2027-01-01: Phone Inventory Mode header (#676): Option 1, "Tidy toolbar"** (mockup/header/option1.png, spec docs/specs/exceptions-every-mode/mockup/header/RATIONALE.md). The gig name is the title; Scan and + beside it; Edit List in a menu (44 px target); mode buttons unchanged; "Inventory Mode" words dropped (screen readers still get the title). Also: the indent of unit/lot lines under a kit is cut to about half of today's (Cameron, 6:15 PM). Then (7:00 PM): the + (Add item) moves into the menu too, above Edit List, so Scan is the only header button beside the menu; Staff get the menu with Add item only (shown only when it has an item).

**2027-01-01: "N maintenance" on a line.** An Any line shows all of the item's pieces in Maintenance (any gig), the same number as the sheet's floor. Cameron first chose "only this gig's", then, told it needs a database change to record which gig sent a piece, chose "keep showing the total".

**2027-01-01: New gig button.** Staff do not see a New gig button (phone gig list, and anywhere else it shows). Brief for a fresh engineer: hide the control for roles that cannot create gigs, and make sure the route behind it agrees with the same role rule (test first, demo data, neutral PR text).

**2027-01-01: single tagged unit in Exceptions.** With Exceptions on, a single tagged unit opens the same sheet (Take, Missing, Maintenance, Remain of 1), like every other line.

**2027-01-01: Exceptions in every phone inventory mode** (spec: [specs/exceptions-every-mode](./specs/exceptions-every-mode/SPEC.md))
- No "Finish unload". "Problems" becomes "Exceptions", in every inventory mode, on the same row as the Location box with tight padding.
- Sheet counters in every mode: "Take, Missing, Maintenance, Remain". A line is complete when taken, missing and maintenance reach its quantity.
- "The same four options in every inventory mode … the same highlighted, tap-the-line behavior as Unload. Exceptions off means a plain check that moves the whole line."

**2027-01-01: Cancelled gigs.** Hidden from payments due, payment reminders, Gig Accounting's Needs attention, and the due/overdue wording on the gig's own Financials.

**2027-01-01: Inactive equipment** is left out of phone totals and lists (phone and server agree).

**2027-01-01: Reports year.** Last year until 15 April, then this year.

**2026-12-31: Prep entries outside a gig's span** sync to the person's connected Google Calendar as their own events labelled with the gig and entry names; edit updates, delete removes.

**Performance targets for the gig list (#453):** desktop list under 1.5 s and warm phone list under 1 s at +150 ms per request; conflict flags within 3 s after the list.

## Open questions for Cameron

See [WORK_PLAN.md](../WORK_PLAN.md) §2 and the spec's section 6. Today: the Remain caption outside Pack-Out; whether Unload's labels change; the first counter's label per mode; pieces out at two gigs; the notes rename on equipment items; the year used by the tax-years estimate inputs.

## Open work (snapshot 2027-01-01; WORK_PLAN.md is the live board)

**Queue after #676 (one fresh Opus engineer at a time, in this order unless Cameron reorders):**
1. Two-factor switch (spec: specs/two-factor-dev-switch/SPEC.md, needs Cameron's OK first).
2. Demo data refresh, one PR to `scripts/seed-demo.sql` (and `seed-demo.sh` if needed), no spec (Cameron, 6:56 PM): dates around today (a few past and settled, one today or tomorrow, several upcoming), computed from the run date so they do not go stale; numbers consistent (crew, kits and gear counts, invoices and payments, tax-year figures); matches the current schema and features (Gear and Kit changes, loose items, Exceptions, Prep schedule entries); no orphan rows; every gig title season-neutral (no holiday or time-of-year names, also check venues, notes and kit names); keep the four demo logins and the org name. Note: the user-guide screenshot script freezes the browser clock to the seed's anchor date, so keep the anchor argument and make the default "today"; the coordinator re-runs the seed on dev after merge.
3. Gig list speed (specs/gig-list-speed/SPEC.md): F1, F2, G.
4. The gig's own calendar event when a gig is deleted; hide New gig from Staff; the sign-in screen's pending-to-active call; the equipment notes rename.

**In flight (18:15 UTC):** one fresh engineer owns the Exceptions feature (plan approved; decided beyond the spec, listed in its PR: a barcode scan of a lot with Exceptions off moves the whole line and with it on opens the sheet; a kit or box header checkbox keeps the plain whole-kit move). It supersedes PR #668 (which has the Missing counter and the already-applied dev migration `20261228300000`; prod lacks it). The Engineering Lead finishes #662 only. Next fresh-engineer briefs, one at a time: the gig's own calendar event when a gig is deleted; hold the phone's Today-sheet pre-saving until the list has drawn (#453); the sign-in screen's pending-to-active call; hide New gig from Staff; lean gig columns (#453 D); the equipment notes rename. Held: starting the gigs request from the saved organization at boot (#453 B; needs written conditions first).

Exceptions in every mode (spec above; includes the write-off log read and undo fix, PR #668); Prep entries on Google Calendar (#662, #513); gig list speed (#453: steps in flight); the gig's own calendar event when a gig is deleted; a held-scans banner; the equipment notes rename.
