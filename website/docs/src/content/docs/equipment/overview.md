---
title: Equipment & inventory
description: Items, units and lots, kits, packing lists, and inventory reports.
sidebar:
  order: 1
---

GigWrangler tracks gear as **items**: what a thing is, such as a model of speaker.
For each item you own **units** (one piece each, with a serial number or tag) or
**lots** (identical pieces counted together, with no serial or tag). **Kits** group
gear, and can nest inside other kits.

An item holds everything that's true of every piece of it: **category**, **manufacturer and model**, **type**, **insurance class** and its notes. A unit or lot has no copy of these; it shows them from its item. On a unit's or lot's edit screen you see which item it is, and change those details on the item's own page. A unit or lot keeps its own **Notes**, its serial or tag, its location, status and money.

The **Items** search is kept while you're in the app: come back to **Equipment** and your last search is still there, until you clear it with the **X**. It's forgotten when you close the browser tab or sign out, and kept separately for each organization.

**Equipment** has five tabs:

| Tab | What's there |
| --- | --- |
| **Items** | Your items, with their units and lots: search, filter, add, edit, import. |
| **Kits** | Logical vs. container kits, and nested kits. |
| **Out on gigs** | "Equipment still out, by gig": each gig that really has equipment still out, how many of its items are tracked, and each kit's status (Checked Out, In Transit, On Site, In Warehouse). Past and cancelled gigs that still have equipment out are listed first. **Track** on a gig, or **Track a gig** at the top, opens the scanner for it. See [Equipment still out](/equipment/assigning-to-a-gig/#equipment-still-out). |
| **Locations** | "Where equipment is, by place": where gear is, filtered by location, gig and status, with **Set location** for selected lines. **Print manifest** opens the manifest for one location: check items off on screen as you walk it, or print it. |
| **Maintenance** | What's out of service for repair, and what's flagged to go in when it comes home from a gig: notes, location, expected-back date, and Return to service. See [Maintenance](/equipment/inventory-reports/#maintenance). |

**Out on gigs** and **Locations** read the same records, so they always agree. Use **Out on gigs** to see what each gig still has out, and **Locations** to see what's at each place.

A gig's **packing list** is on the gig itself: open the gig's **Equipment** tab,
or choose **Print → Packing list** on the gig.

- **Items** — your items, with their units and lots: search, filter, add, edit.
- **[Kits](/equipment/kits/)** — building kits, "any" lines, nesting and containers, and the kit page.
- **[Locations](/equipment/location-explorer/)** — where gear is right now, and correcting a record.
- **[Inventory reports](/equipment/inventory-reports/)** — the packing list and the Maintenance list.
- **Barcode & QR scanning** — tags and the mobile
  scanner.
- **[Assigning equipment to a gig](/equipment/assigning-to-a-gig/)** — kit
  assignments, the gig's **Assigned Kits** card, what's not returned, and write-offs.

## Finding gear that isn't in a kit

On **Items**, turn on **Not Kitted**, next to the Tracking filter, to see only units and lots that aren't in a kit, or only partly. It's off to start with. In the **By item** view each item opens to just the units and lots that match; in **Every unit & lot** the rows are filtered. Disposed equipment never shows; units and lots that are Inactive or in Maintenance stay in, with their status.

The **Kits** column shows, for each unit or lot, the kit it's in, "2 kits", "Not in a kit", or for a lot that's partly in kits, "6 of 10 in kits" (hover to see which kits). An item's row adds up all its pieces the same way. Every kit line counts, including lines in nested kits and cases: a line naming that unit or lot, and an "any" line of its item, such as "4 × any XLR Cable, 50 ft". An "any" line covers that many of the item's pieces, taken from its active units and lots oldest first, so a lot can read "4 of 10 in kits", with the "any" line's kit named. Because an "any" line doesn't say which pieces it means, that count for a lot is an estimate: it tells you how much of the item is spoken for, not which pieces. A gig's loose items aren't counted as a kit. The column shows whether **Not Kitted** is on or off.

![The Items list with Not Kitted on, showing units and lots that aren't fully in a kit, with tick boxes and the Kits column](../../../assets/screenshots/equipment/overview-items-not-in-a-kit.png)

### Adding to a kit from the list

With **Not Kitted** on, Admins and Managers can put what they find straight into a kit, in the **By item** view: tick units and lots (or **Select all of** an item), then select **Add 3 to kit…** in the bar that shows "3 selected" (**Clear** unticks them). Turning **Not Kitted** off hides the tick boxes and forgets what was ticked.

**Add to kit** ("Add these 3 units and lots to a kit.") lets you pick a kit, with **Search kits**, or **New kit…** with a **New kit name**. A lot's quantity starts at what's not yet in a kit, and a unit is always one. Before you add, it says what will happen, such as "Lot of 10: Stage Kit will hold 8", or "already on Stage Kit, left as it is". If the kit is on upcoming gigs, it says so without stopping you: "Stage Kit is used on 2 upcoming gigs. Adding to it changes what they pack." Select **Add** ("Added to Stage Kit").

## Item, unit and lot pages

Open an item from **Items** to see its page. **Details**, on the left, shows its
**Manufacturer & model**, **Category**, **Type**, **Insurance class** and **Notes**.
**Inventory** sits beside it, then **Units and lots**, with a summary such as
"2 units · 1 lot · in 3 kits".

In **Units and lots**, **Used in kits** shows the kits each unit or lot is in, the same
way as the [Kits column](#finding-gear-that-isnt-in-a-kit) on **Items**. A kit line
naming the unit or lot lists that kit, and so does a nested kit that holds it. A kit
with an "any" line for the item is marked **(any)** ("Counted by item, not tied to this
unit or lot"), because the line covers some of the item's pieces without naming which.
The first three kits show as links, then "+2 more" (point to it to see the rest). A unit
or lot in no kit, or a retired one, shows "—". A gig's loose items aren't counted as a kit.

Select **Columns** to choose which columns to show. **Kind**, **Tag #** and **Qty**
always show; **Serial #**, **Status**, **Location**, **Used in kits**, **Purchase**,
**Cost**, **Replacement** and **Recovery** can be hidden. All are on to start with, and
this browser remembers your choice.

Open a unit or lot to see its own page. Its status is in the badges at the top.

- **Details**, on the left: **Manufacturer & model**, **Serial number**, **Inventory
  tag ID**, **Retired on** and **Notes** (the unit's or lot's own), with the purchase
  invoice or receipt under them.
- **Financial**, on the right: **View Purchase Record** when it came from a purchase,
  then **Acquisition date**, **Vendor**, **Quantity** (the size of a lot), **Item
  price**, **Item cost**, **Replacement value** and **Recovery period**.
- **Change History** and **Inventory Tracking** below.

On all these pages every field is always shown; an empty one reads "—".

## Changing items

### Moving a unit or lot to another item

If a unit or lot is under the wrong item, an Admin or Manager can open its record, select **Change item** next to the item, and choose the right one. It then takes that item's category, manufacturer and model, type and insurance class. Its purchase, cost, date and its own **Notes** stay as they are, and a kit that lists that exact unit or lot still does. It can only move to an item of your own organization.

If the item it came from now has nothing left under it, you're asked **Delete the empty item?**: "*item* has no units or lots left. Delete this item?" **Delete item** deletes it (you see "Item deleted") and opens the item the record moved to. **Keep it** leaves the empty item as it is. If the delete is refused, for example because a kit still asks for that item, the message says why, and the move stays done.

A depreciated unit or lot from a filed tax year can't move to an item in a different category: "This equipment is depreciated in the filed 2025 tax year, so it can't move to an item in another category." Moving it to an item in the same category is fine.

### Deleting an item

An item with nothing left under it can be deleted. On the item's page, Admins and Managers select **Delete item**, then confirm: "Delete the item "*name*"? It has no units or lots left." You see "Item deleted".

**Delete item** is greyed out, with the reason, while:

- the item still has units or lots, retired and written-off ones included: "Move or delete its 3 units or lots first."
- a kit has an "any" line for it: "A kit uses this item ("any" lines). Remove those lines first."

### Notes on a unit or lot, and on its item

Each unit or lot has its own **Notes**, for anything about that piece or lot alone, such as where it was repaired or what's special about it. Type them on the unit's or lot's edit form. A new unit or lot starts with no notes; **Duplicate** copies them, and **Change item** keeps them.

The item has notes of its own, for what applies to every unit and lot of it. They show on the item's page, under **Details**, not on a unit's or lot's page. To change them, edit the item's **Notes**. When you add a new item, its box is called **Item notes**.

## Disposing of equipment

When equipment is sold, scrapped or lost, an Admin or Manager records it on its edit screen: open the unit or lot, select **Edit**, and at the bottom of the **Lifecycle** section select **Dispose or write off** ("Splits pieces off a lot, or retires the record. Undo is on the record's page."). It's offered only for equipment still in service, and while you have unsaved edits it reads "Save or cancel your edits first".

**Dispose of or write off** *name* asks "Choose what happened to the pieces, and how many.":

- **Disposed** (sold, scrapped or given away) or **Missing** (lost).
- **How many**: for a lot, it starts at 1, with "The lot holds 10." under it. Those pieces are split off into their own record; the rest of the lot stays as it was.
- **Date**: any date, except one in a [filed tax year](/financials/reporting/).
- **Amount received (optional, one total)**: what you got for all the pieces together, if anything.
- **Note**.

Select **Dispose** (or **Write off**). You see "Disposed of 2 pieces" or "Written off 2 pieces as missing", and the record's own page opens.

When you dispose of pieces of a lot that kits list, the dialog first shows "These kits will change:", such as "Small PA kit: 4 to 2", or "removed" for a line that would reach 0, then "Undo puts them back." Only lines naming that lot change; "any" lines and nested kits don't. Writing pieces off as missing doesn't change kits.

**Undo disposal** on the disposed record's page puts the pieces back and restores the kit lines ("Disposal undone"). A disposal in a filed tax year can't be undone: "This disposal is in a filed tax year, so it can't be undone." Disposals show in the [Disposed of report](/financials/reporting/#disposed-of-in-year).

**Cancel** on the edit screen goes back to the record's item, or to the record's own page if it has no item.

<!-- TODO: 2–3 sentence framing of assets vs kits, and when a rental house vs a
     production company would use each. Plan §4, Prompts 2 & 7. -->
