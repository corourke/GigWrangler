# Inventory Mode header: three options

**Status:** mockups only, waiting for Cameron's pick. No application code.
**Files:** `compare.png` (today and all three, start here), `today.png`, `option1`, `option2`, `option3` (`.html` and `.png`). Demo data only.

## Heights

Admin / Manager in Pack-Out. "First line" is from the top of the screen to the first kit; it includes the organization bar (65 px) and the search box (79 px with its margins), which are the same in all of them. "List space" is from the first line down to whatever covers the bottom.

| | Header | First line, 390 × 844 | List space | Header, 320 | First line, 320 × 568 | List space |
|---|---|---|---|---|---|---|
| Today | 211 px | 355 px (42%) | 432 px | 263 px | 407 px (72%) | 104 px |
| Option 1 | 151 px | 295 px (35%) | 492 px | 151 px | 295 px (52%) | 216 px |
| Option 2 | 121 px | 265 px (31%) | 461 px | 121 px | 265 px (47%) | 185 px |
| Option 3 | 111 px | 255 px (30%) | 532 px | 111 px | 255 px (45%) | 256 px |

Worst case drawn (long gig name, Exceptions on), header at 390 / 320: today 233 / 285, option 1 171 / 189, option 2 159 / 159, option 3 147 / 163.

Today's numbers are from the real screen at af665f90 with demo data. Its 320 px header is 48% of an 844 px screen.

## Same in all three

- The words "Inventory Mode" go; the highlighted Scanning tab already says where you are. A screen reader still gets the title.
- Exceptions stays on the Location row (SPEC E2), with the hint and Done while it is on.
- Long gig names wrap; nothing is cut off.
- Every header button has a touch area of at least 44 px. Today the mode buttons are 30 px high and Exceptions is 36 px. Some are drawn smaller than their touch area.
- + Add shows only in Pack-Out and Load Truck, as today. Staff has no Edit List.

## Option 1: Tidy toolbar

The gig name becomes the title. Scan and + sit beside it, Edit List goes in a ⋮ menu, and the mode buttons stay as they are.

- **Gains:** the smallest change to learn; modes stay one tap away.
- **Costs:** the tallest of the three. Edit List takes two taps, and + loses its word. At 320 px some modes are still off the right edge.

## Option 2: Action bar at the bottom

Scan, + Add and Edit List move to a bar above the tab bar. The gig name gets the full width, and the modes become five tabs.

- **Gains:** every button keeps its word and is in thumb reach. All five modes show without scrolling, even at 320 px. Long names wrap the least at 320 px.
- **Costs:** the bar always covers 61 px at the bottom, so it shows less of the list than options 1 and 3. The tabs are tight at 320 px.

## Option 3: Mode as the title (recommended)

The current mode is the title. Tapping it opens the five modes. The gig name and count sit under it, beside Scan, + and ⋮.

- **Gains:** the list starts highest and has the most space: 100 px more than today at 390 px, and about two and a half times today's at 320 px. The current mode is the largest thing in the header.
- **Costs:** changing mode takes two taps and the other modes are hidden until then. Edit List takes two taps, and + loses its word.

**Why this one:** the mode changes only a few times per gig, while the list is used for every item. If one-tap modes matter more, pick option 2.

## Checked

Rendered in Chromium at 320, 375 and 390 px: no overflow, no overlapping controls, every touch area at least 44 × 44 px. Not checked on a real iPhone, whose system font is a little different from the one here; option 2's tabs at 320 px are the place to look.

## Not drawn

- Offline, "waiting to send" and "couldn't send": they would stay under the gig name, as today, and add a line when shown.
- "Inactive on this gig" messages: they would get their own line under the buttons.

## Future considerations (not in these options)

- The search box takes 79 px above the list. Folding it into an icon would raise the list in any option.
- Shrinking the header to one row while scrolling could be added to any option.
