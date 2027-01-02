# Spec: Exceptions in every phone inventory mode

**Status:** written 2027-01-01 by the coordinator from Cameron's own words; **waiting for Cameron's OK** before build. Anything this spec does not cover: **ask, do not improvise.**
**Screens:** phone, Inventory Mode (Pack-Out, Load Truck, Load-In, Load-Out, Unload). **Mockups:** [mockup/](./mockup/) (open the `.dc.html` files in a browser; `B_PackOut_On`, `C_PackOut_HowMany`, `D_Unload_On`, `E_Unload_Sheet`; `A_PackOut_Off` is the plain state).
**Code today (prod 998307e):** the Exceptions button and the Unload sheet work; the other modes do not behave like Unload (see "What is wrong today").

## 1. Cameron's words (verbatim; the spec serves these, not a paraphrase of them)

- "I really don't think we need 'Finish Unload' I don't see a use for it. However, the Problems button could be usefully expanded for all inventory modes, and could include the ability to just take a few of a particular item out of a kit, and we could call it 'Exceptions' instead of 'Problems'."
- "The mockups are missing the pack-out modes, and I want you to put the 'Exceptions' button on the same line as the location text box. Keep the button interior margins tight. Also, we need counters for why items are being left behind, either stay, maintenance, or missing. Redo the mockups and represent."
- On the sheet's counters: "Every mode, counters should be: Take, Missing, Maintenance, Remain".
- On when a line is complete, asked as "a line is complete when taken + missing + maintenance reach N?", his answer was "Yes, complete" (this line is the coordinator's record of the answer, not his sentence).
- Cameron's rule after testing prod (relayed by Forge, 2027-01-01 09:59 PST): **the same four options in every inventory mode** (move on to the next stage, Missing, Maintenance, Remain / left behind), **with the same highlighted, tap-the-line behavior as Unload.** **Exceptions off means a plain check that moves the whole line.**

## 2. What is wrong today (prod 998307e, Cameron's test on a gig packing list with a kit holding qty-1 and qty-5 items)

1. Exceptions on, Pack-Out or Load Truck (hint "Tap a line to take out only some of it" and Done showing): lines are not highlighted as in the mockup; tapping the line body does nothing, only the checkbox works; a qty-1 item's checkbox moves it to the next stage at once instead of opening the sheet.
2. Exceptions on, qty > 1: the sheet opens but has no Missing option.
3. Exceptions off, qty > 1 (Pack-Out): a quantity dialog ("Line calls for 5", minus and plus, Confirm) appears. It must not.
4. Only Unload with Exceptions on is right: lines highlighted, tap the line opens the sheet, and it shows Back home, Missing, To maintenance, Left at the gig.

## 3. Required behavior (each line is testable)

**Exceptions off (every mode)**
- E1. Checking a line, a box or a kit moves the whole unit, lot or line to the next stage. No prompt, no quantity dialog, ever.

**Exceptions on (every mode, one behavior)**
- E2. The header button reads "Exceptions", sits on the same row as the Location box with tight interior padding, and shows the hint and Done while on. There is no "Finish unload".
- E3. Every line is highlighted as in the mockup. Tapping the line (body or checkbox, any quantity, including qty 1) opens the same sheet. Nothing moves to the next stage without going through the sheet.
- E4. The sheet has four counters in every mode: **Take, Missing, Maintenance, Remain** (Cameron's labels). In Unload the labels stay Came back, Missing, To maintenance, Left at the gig until Cameron says otherwise (open question Q2).
- E5. Take + Missing + Maintenance + Remain = what the line calls for. Remain's caption is "stays in the warehouse" in Pack-Out and "stays where it is" elsewhere (default, open question Q1).
- E6. A line counts as complete when Take + Missing + Maintenance reach what it calls for. A line with nothing taken of its own is never shown complete on maintenance alone.
- E7. Missing: Admin and Manager only, online only (others do not see the counter; offline the sheet says so). Missing cannot exceed the pieces at home. A Missing written from a checkout mode writes off the pieces and logs the write-off against the gig, and does **not** change the line's taken count. Undoing a write-off (equipment page) drops it from the line; writing off, undoing and writing off again counts once. The log is read by its own column names (`occurred_at`, not `created_at`).
- E8. Maintenance remembers what is already in maintenance (from any gig) and cannot be lowered below it; Take cannot include those pieces.
- E9. (Cameron, 2027-01-01, via the coordinator) A single tagged unit opens the same sheet as any other line (Take, Missing, Maintenance, Remain of 1). Partial quantities only apply where the line calls for more than one: lots and "Any" lines (a kit's or box's). A line that is already complete keeps its plain tap (uncheck).
- E11. (decided with the coordinator, from E1) With Exceptions off, a barcode scan or "+ Add" of a lot line moves the whole line, with no quantity dialog; with Exceptions on, a scan of a lot line opens its sheet. A kit's or box's own header check keeps the plain whole-kit move in both states.
- E10. The line shows what was done, for example "Any · 8 / 10 · 1 missing · 1 maintenance"; the same "N missing" shows on a fixed lot line. "N maintenance" counts all of the item's pieces that are in Maintenance, from any gig (Cameron's choice, 2027-01-01): the same number as the sheet's floor. An Unload line shows "N missing" for pieces marked missing at Unload.

## 4. Acceptance tests (run in every mode: Pack-Out, Load Truck, Load-In, Load-Out, Unload)

Use demo data only. For each mode, on a gig packing list with a kit holding qty-1 and qty-5 items:
1. Exceptions off: check a qty-5 line: it moves whole, no dialog. Check a qty-1 item: it moves.
2. Exceptions on: the lines are highlighted like the mockup; tap the line body of a qty-1 item: the sheet opens; the checkbox also opens it; nothing has moved.
3. Exceptions on, qty-5 line: the sheet shows the four counters with the mode's labels; set Take 2, Missing 1, Maintenance 1; Remain shows 1; Apply; the line reads "… · 1 missing · 1 maintenance" and is not complete; raise Take to 3: complete.
4. Reopen and reload: values are remembered; Maintenance cannot go below what is in maintenance; Take cannot include it.
5. As Staff: no Missing counter. Offline: Missing refused with a message; Take and Maintenance queue and sync.
6. Write off a lot from Pack-Out, undo it, write it off again: the line counts it once.
7. 320 px and 390 px: header row fits; long names wrap; no horizontal overflow.
8. Phone screenshots of each state are sent to Cameron **before** merge.

## 5. Out of scope

Unload's own labels (until Q2 is answered), the pieces-out-at-two-gigs question, any change to who may write off equipment.

## 6. Open questions for Cameron (the coordinator asks; builders do not guess)

- Q1. Remain's caption outside Pack-Out: "stays where it is" (default) or another wording?
- Q2. Should Unload's sheet labels become Take, Missing, Maintenance, Remain too?
- Q3. In modes other than Pack-Out, is the first counter still "Take", or the mode's own verb (Load, Unload)?
