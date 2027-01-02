# Spec: gig list speed (#453)

**Status:** open; the targets below are not met yet. **Rule for whoever builds a step:** one step per PR, tests first, measured with the timing kit (`scripts/perf/`, run by Forge), numbers in the PR. If this spec does not cover something, ask the coordinator.

## 1. The target (Cameron's, approved 2026-11-11)

- **Desktop:** the list is visible in under 1.5 s on dev; conflict flags within 3 s after that.
- **Phone:** the list is visible in under 1 s on a warm connection.
- Flags for the visible gigs are identical to today. Measured on dev with 200 invented gigs in the demo organization, 150 ms added to every request, medians of 5 runs.

## 2. What has been done (on main)

List first, conflicts after with a 7-day look-back (#454); lean organization embed (#455); the gig list in one request (#664); far fewer script files (#670: 207 to 98); the list's files start at boot, phone and desktop separately (#669); no pending-to-active conversion call for an active profile (#671); day-sheet requests in parallel (#672). Dropped on measurement: parallel sign-in (#665), pre-saving day sheets after the list draws (#673).

## 3. Latest numbers (after #671, list visible / settled, ms)

| View | Load | Before #671 | After #671 |
| --- | --- | --- | --- |
| Desktop | cold | 2042 / 4332 | 1990 / 3919 |
| Phone | cold | 1766 / 2595 | 1728 / 2478 |
| Phone | warm | 1414 / 1836 | 1412 / 1633 |

After #672 (phone, day sheets in parallel): cold settled 2188 to 1881, warm 1537 to 1361. **Targets still missed** (desktop list 1.99 s vs 1.5 s; warm phone 1.41 s vs 1.0 s).

## 4. Next step: find the critical path before building anything

Each request costs 150 ms in the test setup, so a chain of N requests has a floor of N x 150 ms plus the work. Before any further code, Forge records for main (desktop cold and phone warm) the **request waterfall up to "list visible"**: each request's start, end, and what waits on it. The next step targets whatever sits on that path. Deliverable: a table in this issue, no code.

## 4a. The waterfall (Forge, 2027-01-01, main c0e00d88, 200 gigs, +150 ms, 5 runs; times in ms from navigation)

**Desktop cold: list visible at 1611 (settled 3488).**

| Start-end | Request |
| --- | --- |
| 406-586 | auth user |
| 588-742 | two-factor requirement |
| 746-899 | complete user data |
| (idle, about 310) | nothing runs between 899 and 1212 |
| 1212-1381 | gig participants |
| 1212-1384 | gigs |
| 1385-1611 | gig financials (starts only after gigs; **the list shows the same millisecond it ends**, in all 5 runs) |

**Phone warm: list visible at 1402.** About seven serial stages of roughly 155 ms: auth user (107-261), two-factor requirement (263-416), complete user data (420-573), user devices (589-743), gigs x2 (753-908), then about 100 ms idle, then participant contacts, attachments and gigs (1009-1193), then crew arrivals and roster (1195-1350; the list does not wait on these). The last 50 ms is browser time.

## 4b. Briefs from the waterfall (one engineer, one PR each, in this order)

- **F1, desktop: do not make the list wait on gig financials.** Fetch gig financials in parallel with the gigs request, or draw the list before they arrive and fill the money columns in when they do (no layout jump; a failure leaves the list intact with a quiet message). Tests first: the list renders before the financials resolve; financials failing does not hide the list; the values shown are identical to today. Expected gain: about 226 ms on desktop.
- **F2, desktop: the roughly 310 ms idle gap between the user data and the first gig request.** Find what the gig requests wait for (a lazy file, a state update, the organization choice, a timer) and remove the wait. Report what it was in the PR. Must not change what is shown before the two-factor check allows it.
- **G, phone: user devices off the critical path.** The device registration check (user devices) must not sit between user data and the gig requests. The gigs requests are not to start before the two-factor check has allowed it; only independent work can move. Tests per branch. The roughly 100 ms idle before the second gig request is in scope if it has a simple cause.
- Re-measure after each (Forge). Do not parallelize the two-factor requirement with user data: that was tried (#665) and measured as a regression.

## 5. Candidate steps (choose from the waterfall, one at a time)

- **D, lean gig columns.** Select only the columns the list shows. Audit per consumer first (desktop list, phone list, `useGigNeighbours`, `useTrackingTabData`, `DaySheetGigPicker`), a test per consumer. Reduces payload, not round trips.
- **B, start the gigs request from the saved organization at boot.** Held until these written conditions are met: nothing is shown, stored or cached before the two-factor check allows it; the organization is confirmed to be the person's own before anything is used; the cache is in memory only; anything that differs from the confirmed organization is dropped; a test per branch, including a failing request and a different person signing in.
- **Anything else the waterfall shows** (a request that can start earlier or be removed), written up as a short brief first.
- **Not allowed:** showing saved data before the two-factor check (decided no).

## 6. Open question for Cameron

Are the targets still right? The test adds 150 ms per request; if the waterfall shows the floor is near the target, the coordinator asks whether to keep the numbers or change how they are measured.
