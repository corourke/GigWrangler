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

**Equipment** has five tabs:

| Tab | What's there |
| --- | --- |
| **Items** | Your items, with their units and lots: search, filter, add, edit, import. |
| **Kits** | Logical vs. container kits, and nested kits. |
| **Out on gigs** | Each active gig with kits assigned, how many of its items are tracked, and each kit's status (Checked Out, In Transit, On Site, In Warehouse). **Track** on a gig, or **Track a gig** at the top, opens the scanner for it. |
| **Locations** | Where gear is, filtered by location, gig and status. **Print manifest** opens the manifest for one location: check items off on screen as you walk it, or print it. |
| **Maintenance** | What's out of service for repair, and what's flagged to go in when it comes home from a gig: notes, location, expected-back date, and Return to service. See [Maintenance](/equipment/inventory-reports/#maintenance). |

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

## Changing items

### Moving a unit or lot to another item

If a unit or lot is under the wrong item, an Admin or Manager can open its record, select **Change item** next to the item, and choose the right one. Its purchase, cost and date stay as they are, and a kit that lists that exact unit or lot still does. It can only move to an item of your own organization.

A depreciated unit or lot from a filed tax year can't move to an item in a different category: "This equipment is depreciated in the filed 2025 tax year, so it can't move to an item in another category." Moving it to an item in the same category is fine.

### Deleting an item

An item with nothing left under it can be deleted. On the item's page, Admins and Managers select **Delete item**, then confirm: "Delete the item "*name*"? It has no units or lots left." You see "Item deleted".

**Delete item** is greyed out, with the reason, while:

- the item still has units or lots, retired and written-off ones included: "Move or delete its 3 units or lots first."
- a kit has an "any" line for it: "A kit uses this item ("any" lines). Remove those lines first."

### Notes on a unit or lot, and on its item

Each unit or lot has its own **Notes**, for anything about that piece or lot alone, such as where it was repaired or what's special about it. Type them on the unit's or lot's edit form. A new unit or lot starts with no notes; **Duplicate** copies them, and **Change item** keeps them.

The item has notes of its own, for what applies to every unit and lot of it. On a unit's or lot's page they show below its own **Notes**, as **Item notes**, read-only. To change them, open the item's page and edit its **Notes**. When you add a new item, its box is called **Item notes**.

<!-- TODO: 2–3 sentence framing of assets vs kits, and when a rental house vs a
     production company would use each. Plan §4, Prompts 2 & 7. -->
