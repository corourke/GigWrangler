# User guide: working notes

How the user guide (`website/docs/`) is kept in step with the app. Written by the Docs Lead so a fresh or compacted session can carry on. Standing rules for everyone are in [DECISIONS.md](../DECISIONS.md); style rules are in [website/docs/STYLE.md](../../website/docs/STYLE.md); screenshot tooling is in [scripts/screenshots/README.md](../../scripts/screenshots/README.md).

**Public repo:** demo data only in pages, screenshots, examples, commits and board rows. No real gig, client or people names, amounts, payment details or tax figures. Security pages describe only what a user sees, never how a gap could be used.

## Who owns what

- The Docs Lead owns every page under `website/docs/src/content/docs/`, its screenshots, and in [WORK_PLAN.md](../../WORK_PLAN.md) the §4 user-docs table rows plus the docs clause of the "Last updated" line. The coordinator owns the status line; nobody else edits the guide rows.
- `WORK_LOG.md` is not the Docs Lead's to edit.
- `docs/` technical docs belong to the code PRs; the guide belongs to the Docs Lead.

## Docs merge with code

1. The feature's engineer sends the PR number, branch and user-facing strings before calling the PR green (the PR body's "User-facing strings" section).
2. Fetch the branch, check the strings against the code on that head, edit the page, build and link-check.
3. Push one docs commit onto the same branch: pull first, fast-forward only, never force. If the push is refused because the engineer pushed meanwhile, rebase only your own unpushed commit and push again.
4. Tell both the engineer and the coordinator "docs pushed" with the full head, or "no docs change needed" with the reason.
5. No separate docs PR for a code PR. The exception: a code PR that merged without its docs gets a small docs PR afterwards (as #606 and #614 did), with "Ready for coordinator re-review: <sha>" as its last comment.

Stacked PRs: push to the lowest branch the text belongs to, dry-run the merge into the branches above (`git merge --no-commit --no-ff`, then abort), and ask the engineer to merge upward.

## Checking strings (traps seen so far)

- Quote the app, not the message: grep the PR head for each label. Examples of slips caught this way: the button is **Sync All Gigs**, not "Sync all"; "(whole box)" appears only for a container, not for every kit; the guide spells the steps **Load-In** and **Load-Out**.
- Describe only what the code does. If a note and the code differ, ask the engineer; don't guess (for example whether scanning an Inactive tag still prompts).
- Examples must match the demo data: the Full Band Sound Package holds 29 pieces to check off, so a kit example reads "5 of 29", not an invented total.
- Two different "oldest first" rules exist: the Items list's Kits-column estimate (`equipment/overview.md`) and the phone's lot order (most at home first). Don't merge them.
- When behaviour depends on a migration, tell the coordinator the guide goes live with the deploy that applies it.
- Prod claims can be checked against the public live JS bundle; never against prod data.

## Build and checks

```sh
cd website/docs && npm ci && npm run build      # 49 pages today
```

Then run a link check over `dist/` that checks page links, anchors on other pages and same-page `#anchors` (a missed same-page anchor once reached a PR). A short Python pass is enough: collect every `id="…"` per page, then check each `href="/path/#anchor"` and `href="#anchor"` against them.

## Screenshots

- Take them with `scripts/screenshots/shoot.mjs --only <id>` from the demo organization on dev, with `SHOT_ANCHOR` equal to the seed's anchor (currently `2026-12-15`). The app must be running on port 3000; a dev server started in an earlier turn may have stopped, so check it first.
- Look at every new image before committing: demo names only, nothing personal. Update the image's alt text to the values it shows.
- When a PR changes a screen a shot shows, retake the shot in the docs commit; when a screen goes away, delete the PNG and its `shots.mjs` and `taken.json` entries.
- No phone screenshots in the guide. Screenshots only for Cameron go in an untracked folder, never in a commit.

## After a prod deploy

When the coordinator reports prod at a commit:
1. Pull main and confirm each docs commit from the shipped PRs is there.
2. Update the §4 rows of the touched pages: "Last verified" as `YYYY-MM-DD (Docs Lead, PR #…; matches prod <sha>)`, and append a short note to "Still wrong / next".
3. Extend the docs clause of the "Last updated" line (which PRs carried the guide, which needed none).
4. Commit the board change on main and tell the coordinator the head.

## Open work (snapshot 2027-01-01)

- **Exceptions in every mode** ([spec](../specs/exceptions-every-mode/SPEC.md)): the guide's phone scanning page will be rewritten when the feature's engineer sends the strings (same four options in every mode, tap the line, no quantity dialog with Exceptions off, Missing in every mode). Nothing drafted; the current "Taking out only some" and "When not everything came back" sections describe what is on prod.
- The §4 rows are current to prod 44c33ef; PRs merged since then get their rows at the next deploy sweep.
