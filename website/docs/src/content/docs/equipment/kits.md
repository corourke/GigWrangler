---
title: Kits (including nested kits)
description: Group gear into reusable, nestable packages.
sidebar:
  order: 3
---

<!-- Source: src/components/KitScreen.tsx (editor), src/components/KitDetailScreen.tsx (kit page), src/components/KitListScreen.tsx, src/services/kit.service.ts, src/utils/equipmentItems.ts. Plan §4, Prompt 7. docs/development/hierarchical-kits-manual-test-checklist.md. -->

A kit is a named package of gear that goes out together, such as "Main PA: 4 Top / 2 Sub". You assign kits to gigs instead of listing every cable. Find them under **Equipment → Kits**. Everyone can open a kit. Admins and Managers create and change kits, and only Admins delete them.

The list shows each kit's **Category**, **Tag #**, **Items** (its pieces), **Total Value**, **Rental Value** and **Tags**, and where it is: **Tracking Status**, **Last Location** and **Active Gig**. Admins and Managers can change a kit's category, tag number, rental value, tags and description right in the list.

When a kit is out on a gig, **Tracking Status** shows the status most of its pieces have, such as **Checked Out**, and how many, such as "6 of 29". Hover over the count to see all of them, for example "Pieces at Harvest Gala Dinner & Dance: Checked Out 6 · Not packed 23". The count matches the pieces to check off on the kit page ("Counted as items: 29 pieces to check off."): nested kits and "any" lines are included, a lot counts its pieces, and a case counts as one. A kit at home, and a container, show only the status. When some of a kit's pieces have come back and others are still out, **Last Location** and **Active Gig** show where the pieces still out are and their gig, as on the kit page.

![The Kits list: Tracking Status filter, Columns, and six kits with category, tag number, items, total and rental value, tags, tracking status, last location and active gig. Full Band Sound Package is Checked Out, 6 of 29, at the Harvest Gala Dinner & Dance](../../../assets/screenshots/equipment/kits-list.png)

## What goes in a kit

Each line of a kit is one of three things:

- **Any of an item**: a number of whatever units of an item you own, such as 4 × any Halden HX-12P Powered Speaker. The kit doesn't care which four.
- **A specific unit or lot**: one tagged unit, such as a particular console, or a counted lot with no tag, such as your 25 ft XLR cables.
- **Another kit**: a whole kit nested inside this one. See [Nesting kits](#nesting-kits).

An *item* is what a thing is (the model). A *unit* is one physical piece you own, with a tag or serial number. A *lot* is a counted group of identical pieces with no tag.

## Creating a kit

1. Open **Equipment → Kits** and select **Create Kit**.
2. Enter **Kit Name**. It's the only required field under **Basic Information**.
3. Fill in the other fields under **Basic Information** if you want them:
   - **Category**, such as `Audio`. It suggests the categories your other kits use.
   - **Description**: what the kit is for.
   - **Tags**: type a tag and press Enter, or select the plus button next to the field.
   - **Tag Number**: the physical tag on the kit, such as `KIT-002`.
   - **Rental Value**: what you charge for the kit per day or event.
4. Under **Tracking Type**, choose **Items** or **Container**. See [Containers](#containers).
5. Under **Kit Contents**, select **Add Components** and add at least one line. See [Adding lines](#adding-lines).
6. Select **Create Kit**.

If **Kit Name** is empty or the kit has no lines, you'll see "Please fix the errors before submitting", and the field shows what's missing.

![Edit Kit for Main PA: 4 Top / 2 Sub: Basic Information on the left, Tracking Type (Items or Container) and Kit Summary on the right, and Kit Contents below with its lines](../../../assets/screenshots/equipment/kits-editor.png)

## Adding lines

Select **Add Components**. The dialog lists everything you can add, in three groups: **Any of an item**, **A specific unit** and **Kits**.

1. Search by name in **Search items, units and kits...**, or narrow the list with **Items**, **Units** or **Kits** (**All** is the default).
2. Select each row you want. A check appears.
3. For an item or a unit, enter how many in **Qty**.
4. Select **Add 2 Selected** (the button counts your picks). The lines appear in **Kit Contents**.

Things already in the kit are hidden. Turn on **Show items already in this kit** to see them grayed out, with the reason, such as "Already in this kit". A kit that would make a loop is always shown grayed out (see [Nesting kits](#nesting-kits)). Units that are no longer owned (disposed, returned, missing or given a retirement date) never appear.

### "Any" lines

Use an "any" line when any unit of a model will do. Most kits are built this way: the Main PA asks for 4 × any Halden HX-12P Powered Speaker and 2 × any Halden HS-18 Powered Subwoofer, not four particular speakers.

1. In **Add Components**, find the item under **Any of an item**. Each row shows how many you own and how many are available, such as "4 owned · 4 available".
2. Select it and enter the number you need in **Qty**.
3. Select **Add 1 Selected**.

In **Kit Contents**, the line shows the item name with "any unit" under it, and the **Kind** is **Any**. The **Availability** column shows the count again, such as "4 units owned · 4 available". For an item kept in lots, it counts pieces instead, such as "12 pieces owned · 10 available". You can change **Quantity** at any time.

*Available* means in working order and not packed in a container kit. Units and lots in [maintenance](/equipment/inventory-reports/#maintenance), inactive ones and pieces inside a container kit don't count. It doesn't look at other gigs. To check a gig's dates for clashes, see [Assigning equipment to a gig](/equipment/assigning-to-a-gig/).

### Asking for more than you have

GigWrangler doesn't stop you asking for more than are available. It warns you instead. When the quantity is more than the available count, the **Availability** text turns amber and says why, for example:

- 4 × any Fennimore Wash Bar 8: "4 units owned · 2 available", "2 in maintenance".
- Units that are inactive: "… inactive".
- An item packed in a container kit: "… in container kits".

You can still save the kit. Lower the quantity, or fix the gear, before the gig.

### Specific units and lots

A specific line names one unit or one lot. Its **Kind** is **Unit** or **Lot**, and **Availability** says **Specific unit** or **Specific lot**.

- A unit line is always 1. A lot line can be up to the lot's count; the picker shows it as "… in stock". In the kit, it reads "Specific lot · 6 pieces".
- If a kit asks a lot for more pieces than it holds, for example after a write-off, an amber note says so, such as "asks for 6, lot has 4". The gig's **Availability check** shows the same note.
- A unit in maintenance or inactive shows in amber, such as "In maintenance: not available now" or "Inactive: not available now".
- When pieces of a lot are disposed of, kit lines that name the lot are lowered to what's left, or removed at 0. Undo on the disposal puts them back. See [Disposing of equipment](/equipment/overview/#disposing-of-equipment).
- A unit that's no longer owned shows in red, with its status: "Retired: no longer owned. Remove it from the kit.", or **Disposed**, **Returned** or **Missing** in place of **Retired**. A unit is **Missing** after it's [written off at a gig](/equipment/assigning-to-a-gig/#writing-off-missing-equipment).
- The same unit or lot can't be in a kit twice, even through a nested kit. The picker says "Already in this kit via FOH Console Package", for example.

Admins and Managers can also build and change kits on a phone, from the **Gear** tab. See [Kits on your phone](/mobile/gear/).

### Which to use

- Use **any** for interchangeable gear: speakers, wedges, moving heads. If one unit goes in for repair, the kit still works with another.
- Use a **specific unit** when it must be that one: the console with your show file, a rack built around one stage box.
- Use a **lot** for counted gear without tags: cables, stands, DI boxes.

An "any" line and a specific unit of the same item add up. "4 × any Halden HX-12P" plus one specific HX-12P means the kit takes five speakers.

## Nesting kits

A kit can hold other kits. "Full Band Sound Package" holds "FOH Console Package", "Main PA: 4 Top / 2 Sub", the "Mic Case" and the "XLR Cable Box", plus 4 × any Halden HX-8M Floor Monitor of its own.

To nest a kit, add it from the **Kits** group in **Add Components**. A nested kit is always one line with a quantity of 1. The same kit can sit inside several parent kits, and kits can nest more than one level deep.

GigWrangler stops two kinds of mistake:

- **Loops.** You can't put a kit inside one of its own nested kits. The picker shows "Would create a circular reference — this kit is already nested inside …".
- **Doubles.** You can't add a kit that holds a unit or lot already in this kit. It shows "Contains assets already in this kit".

On a gig, assigning a kit brings its nested kits with it. They're listed under it on
the gig's **Assigned Kits** card, and can't be assigned again on their own: the list of
kits says "Included in …". See [Assigning a kit](/equipment/assigning-to-a-gig/#assigning-a-kit).

When you open a kit nested more than six levels deep, you'll see "This kit is nested … levels deep — is that intentional?".

## Containers

A container is a kit for a case, box or tote that travels as one piece, such as the "Mic Case". Set it with **Tracking Type**:

- **Items**: "Each line is confirmed when packed". The usual choice.
- **Container**: "Checked off as one, by its tag". Give it a **Tag Number** that matches the label on the case.

On a parent kit's page, the pieces to check off count a container as one piece. The gear inside it is committed to the case, so other kits' "any" lines don't count it as available.

On a gig's [packing list](/equipment/inventory-reports/), a container is one line, with its tag and what it holds listed under it. A nested **Items** kit isn't a line of its own: its gear is listed under the top kit. When [scanning on a phone](/mobile/field-inventory/), scanning a container's tag checks off the case and everything in it. Nested **Items** kits show indented under their parent, and are done when all their pieces are.

## The kit editor's summary

While you edit, **Kit Summary** on the right shows:

- **Components**: the number of lines.
- **Pieces**: every piece the lines add up to. A nested kit counts everything in it.
- **Total Value**: the replacement value of the contents. An "any" line is valued at the item's average piece.

Each line in **Kit Contents** also shows **Unit Value** and **Total Value**. At the end of each row, **…** opens a menu with **Move to another kit…** and **Remove from kit**. **Remove from kit** takes the line out straight away, without asking. Nothing is saved until you select **Create Kit** or **Update Kit**.

### Moving a line to another kit

**Move to another kit…** moves a saved line of a saved kit into another kit. With unsaved changes it's greyed out and says "Save your changes first".

**Move to kit** lists your other kits, with **Search kits**. Choose one, and a preview says what will happen: "Moves 4 × Mic Stand to Stage Kit", "Merges with the line already there: Stage Kit will hold 6" (with "(all this lot has)" when a lot can't give more), or "Can't move:" with the reason, which can't be confirmed. Notes point out what the move affects, without stopping it: "Stage Kit is used on 2 upcoming gigs. Moving this changes what they pack." and "Harvest Gala already has packing progress for Stage Kit." Select **Move** ("Moved to Stage Kit") or **Cancel**. A gig's loose items aren't offered as a kit.

The menu works from the keyboard too: Enter or Space opens it, the arrow keys move through it, Enter chooses, and Esc closes it.

## The kit page

Open a kit from the list to see its page. The header shows the name, its category and **Items** or **Container**. Admins and Managers see **Edit** and **Duplicate**. Admins also see **Delete**.

Below the header, as on an [item's or unit's page](/equipment/overview/#item-unit-and-lot-pages), are two cards. Every field is always shown; an empty one reads "—".

- **Details**, on the left: **Category**, **Description**, **Tags** and **Tag Number**, as set on the kit's edit page.
- **Contents**, on the right, counts everything in the kit, through every nested kit: **Components** (each unit, lot or item once), **Pieces** (a lot counts all its pieces), **Total value** of the contents, and the kit's own **Rental value**. For the Full Band Sound Package that's 17 components, 62 pieces and $17,974.00. Under them, a line says how the kit is checked off:
  - "Counted as items: 29 pieces to check off.": what you'd pick up, with a container counted as one piece.
  - "Counted as a container: checked off as one sealed piece." for a container.

![The Main PA: 4 Top / 2 Sub kit page: Edit, Duplicate and Delete; Details with Audio, a description, the PA tag and KIT-002; Contents with 5 components, 17 pieces, $7,421.00 total value, $1,100.00 rental value, "Counted as items: 17 pieces to check off." and Tracking "Not tracked yet"; then Equipment in Kit and Kit Structure](../../../assets/screenshots/equipment/kits-kit-page.png)

### Tracking

**Tracking**, at the bottom of **Contents**, is one line for everyone who can open the page: the kit's status, its location and "at" the gig it's out for, such as **Checked Out** "6 of 29", "Staging Area", "at Harvest Gala Dinner & Dance". While some of its pieces are packed for a gig, the status and count are the same as **Tracking Status** on the Kits list. If some pieces have come back but others are still out, the line leads with the pieces still out, such as **Checked Out** "5 of 29", "Staging Area", "at Harvest Gala Dinner & Dance": the place is where the pieces still out are ("Mixed" if they're in more than one place), not where the returned ones went, and the gig is the one the newest scan was for. Once every piece is back, it reads **In Warehouse**, with no gig and no count. A container shows only its status. A kit never scanned reads "Not tracked yet". While the count loads, the line shows "…". To see where each piece is, use [Locations](/equipment/location-explorer/) or the gig's [packing list](/equipment/inventory-reports/#packing-list).

![The Full Band Sound Package kit page's Details (Audio, its description, the Band and Sound tags, KIT-004) and Contents (17 components, 62 pieces, $17,974.00 total value, $2,200.00 rental value, "Counted as items: 29 pieces to check off.", and Tracking: Checked Out 6 of 29, Staging Area, at Harvest Gala Dinner & Dance)](../../../assets/screenshots/equipment/kits-details.png)

### Equipment in Kit

**Equipment in Kit** lists every unit, lot and item in the kit and everything nested in it, with **Quantity**, **Unit Value** and **Total Value**. If two nested kits ask for the same thing, it's one row with the total. A specific unit shows its serial number in **Serial Number**, and an "any" line shows **Any**.

### Kit Structure

**Kit Structure** shows the kit as a tree: each line, and each nested kit with its own lines indented under it. An "any" line reads like "4 × Halden HX-12P Powered Speaker of 4 owned"; other lines read like "Speaker Stand, Tripod × 4". Each nested kit is marked **Items** or **Container**.

A container's contents are hidden at first. Turn on **Show container contents** to see what's in each case.

**Change History** at the bottom lists who changed the kit and when.

## Editing, duplicating and deleting

- **Edit** opens the kit editor. Change what you need and select **Update Kit**. It's grayed out until you change something.
- **Duplicate** saves a copy named "… (Copy)" with the same lines and opens it in the kit editor. The **Tag Number** is left blank; if the original had one, you'll see "Kit duplicated. Give the copy its own Tag Number." Enter one and select **Update Kit**.
- **Delete** asks "Are you sure you want to delete "…"?". Admins only. Deleting a kit also takes it out of every kit it's nested in.

From the kit list, the row menu has **View**, **Edit Configuration**, **Duplicate** and **Delete**. Duplicate there adds the copy to the list without opening it. Staff and Viewers see only **View**, and Managers see **Delete** grayed out.

## Related

- [Assigning equipment to a gig](/equipment/assigning-to-a-gig/)
