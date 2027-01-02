---
title: Adding equipment at pack-out
description: Add a kit, unit or lot to a gig while you pack, from your phone, without waiting for someone to edit the gig.
sidebar:
  order: 3
---

Plans change in the warehouse: a spare wedge, an extra box of cables, a whole lighting
kit. You can add equipment to a gig while you pack, from the
[Scanning](/mobile/field-inventory/) screen, and it's tracked like everything else.

Admins, Managers and Staff can add equipment in the **Pack-Out** and **Load Truck**
steps. If your organization is
[Inactive](/gigs/participating-organizations/#what-inactive-means) on the gig, nothing
can be added, and the screen says "Inactive on this gig: nothing can be added."

## Adding by scanning

Scan the tag of a kit, unit or lot that isn't on the gig.

- **A kit:** "… isn't on this gig." Tap **Add to this gig**. The kit is assigned to
  the gig, with everything in it.
- **A unit:** "… isn't on the list." Tap **Add to this gig**.
- **A lot:** "Not on this gig. How many are going?" Enter the number and tap
  **Add to this gig**.

## Adding by name

1. Tap **⋮** beside the gig's name at the top, then **Add item**.
2. Enter a kit, item or lot name. Results are grouped under **Kits** and **Items**.
3. Tap the one you want. For a lot, enter how many.

Something already on the gig is marked "on this gig":

- **A kit** is greyed out. It's on the gig already, so you can't add it again.
- **A unit** is scanned, just as if you'd scanned its tag.
- **A lot** that's a line in one of the gig's kits checks off the whole line, as its tag
  would; while [Exceptions](/mobile/field-inventory/#taking-out-only-some) is on, it
  opens the line's sheet instead. A lot you added
  at pack-out is scanned with the number you added.

![Add to this gig: a search for "Case" with Kits and Items results, each marked "on this gig"](../../../assets/screenshots/mobile/adding-at-pack-out-search.png)

## Checking for conflicts

Before an addition, GigWrangler checks the gig's dates against other gigs. If the
addition is also booked for an overlapping gig, or would leave another gig short,
**Before you pack** says so, such as "Speaker Stand, Tripod: 2 short while Harvest
Gala Dinner & Dance runs." Tap **Pack anyway** to add it, or **Cancel**.

Gear in Maintenance or Inactive is flagged the same way.

## What you added

Additions are listed under **Added at pack-out** on the Scanning screen.

- **Kits** show "· kit". The person who added a kit can **Remove** it while still
  packing, in **Pack-Out** or **Load Truck**.
- **Units and lots** have a circle like any other line. Tap it in each later step,
  such as **Load-In** and **Unload**. **Uncheck** works on them too, and is sent like
  any other check.

On the gig's page, an added kit has an **Added at pack-out** label on the
**Assigned Kits** card and the packing list. Units and lots added on their own are in a
group of the same name at the end of the packing list.

Kits added at pack-out stay on the gig. To change what's in a kit, edit the kit
afterwards.

## Changing a gig's list

Admins and Managers can also change what a gig is planned to take, from the Scanning
screen: tap **⋮** beside the gig's name, then **Edit List** (below **Add item** in
**Pack-Out** and **Load Truck**). If your organization is Inactive on the gig, neither is
in the menu, so there's no **⋮**, and you see "Your organization is inactive on this
gig." under the name instead. Staff don't have **Edit List**; their **⋮** holds only
**Add item**.

**Edit List** has two parts:

- **Planned kits**: the kits the gig is meant to take. **+ Add kit** adds one of your
  organization's kits, and **Remove** takes one off. If packing has started for that
  kit, you're asked first: "This kit has packing progress. Removing it clears its check
  marks."
- **Loose items**: gear that goes without being in a kit. **+ Add item** offers **Units
  and lots** (specific pieces) or **Any of an item** (a number of an item, from whichever
  of its units and lots you take). Set each line's quantity, or **Remove** it. **Can't
  find it? Quick Add** adds new equipment straight to the list (see
  [Quick Add](/mobile/gear/#quick-add)).

Tap **Done**. The gig's loose items appear as a **Loose Items** card at the end of its
packing list, checked off like any kit. Elsewhere, such as in conflict warnings, an
item's list of kits and the disposal preview, they're named "Loose items (*gig*)".

Some additions get a warning first, which never stops you: the same gear booked on an
overlapping gig, a kit that's already inside another planned kit ("Stage Kit is already
inside Main Kit on this gig."), or a piece that's already in a planned kit. "Any of an
item" lines get no overlap warning; the gig's
[Availability check](/gigs/conflict-detection/#availability-check) shows any shortage.

Changes to the list work offline: they're kept on the phone and sent in order when
you're back online. The sheet shows "2 changes waiting to send", or "1 change couldn't
sync" if one was refused, for example because that kit has been deleted.

When a gig is [duplicated](/gigs/overview/), its loose items aren't copied: you see
"Loose items weren't copied."

## Without a connection

You can still add units and lots. A kit added offline shows "Contents load when
online", and its contents appear once you're back online. The conflict check needs a
connection, so it's skipped offline.

## Related

- [Scanning equipment on your phone](/mobile/field-inventory/)
- [Assigning equipment to a gig](/equipment/assigning-to-a-gig/)
