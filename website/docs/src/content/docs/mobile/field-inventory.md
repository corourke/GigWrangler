---
title: Scanning equipment on your phone
description: Pack a gig's equipment out, load it, and bring it back by scanning tags or counting pieces on your phone.
sidebar:
  order: 2
---

On a phone, the **Scanning** screen tracks a gig's equipment from the warehouse to
the venue and back. Scan each tag, or tap a line to count it, and everyone can see
what's packed, what's on the truck and what hasn't come back.

To open it, go to the gig and select **Packing List**, or tap **Scanning** in the
bottom bar. The screen lists the gig's kits with everything in them. At the top is the
gig's name, with how many pieces are done under it, such as "12 / 89 pieces". Beside
the name are **Scan** and a **⋮** menu. The menu holds **Add item** (in **Pack-Out** and
**Load Truck**) and, for Admins and Managers, **Edit List**; when there's nothing in it
for you, there's no **⋮**.

On a computer, open **Equipment → Out on gigs** and select **Track a gig**: the same
screen opens in a window. Without a camera, type the tag under **Scan** and press Enter
or select **Submit**. Esc closes the scanner and leaves the window open.

![The Scanning screen in Pack-Out: the gig's name with "0 / 64 pieces", Scan and the ⋮ menu, the step buttons, the location with Exceptions, and a kit with its lines](../../../assets/screenshots/mobile/field-inventory-pack-out.png)

## Choosing the step

Tap the step you're doing. Each step records a status and a location:

| Step | Status | Location |
|---|---|---|
| **Pack-Out** | Checked Out | Staging Area |
| **Load Truck** | In Transit | Truck |
| **Load-In** | On Site | Venue Area |
| **Load-Out** | In Transit | Truck |
| **Unload** | In Warehouse | Warehouse |

To record a different place, such as `Truck 2`, type it in the location field before
you scan.

## Scanning tags

Tap **Scan**, beside the gig's name, and point the camera at a tag. If there's no camera, enter the tag under
"Enter a tag number manually" and tap **Submit**.

- **A unit's tag** checks off that unit.
- **A kit's tag** checks off everything in the kit at once.
- **A container's tag**, such as the "Mic Case", checks off the case. What's inside
  travels with it, so you don't scan the contents. Tapping the container's own circle
  does the same. In **Pack-Out**, **Load Truck**, **Load-In** and **Load-Out** a
  container is one line: what's inside isn't listed, unless
  [Exceptions](#taking-out-only-some) is on. (In **Unload** you can still open it to see
  its contents.)

A tag that isn't on the gig shows "… isn't on this gig." In **Pack-Out** and
**Load Truck** you can add it instead; see
[Adding equipment at pack-out](/mobile/adding-at-pack-out/).

You can also tap a unit's circle to check it off by hand, and tap it again to undo.
While [Exceptions](#taking-out-only-some) is on, tapping a line that isn't done opens
its sheet instead.

## Counting pieces

Gear without tags, such as cables and stands, is kept in lots. Tap a lot's line, and
the whole line is checked off: everything it calls for, or what the kit already holds
from an earlier step (in **Unload**, everything that went out comes back). Outside
**Unload**, pieces of the lot that are in maintenance, or flagged for it, aren't taken;
if none are at home, it says "Nothing at home to take". Scanning a lot's tag does the
same. There's no number to enter.

To take out or bring back only part of a line, use [Exceptions](#taking-out-only-some).
A line with only some done shows how many, such as "6 / 8", and stays unchecked until
the rest are done.

## "Any" lines

An "any" line asks for a number of any units of an item, such as
"Halden HX-12P Powered Speaker, Any · 0 / 4".

- **Tagged units:** scan any of your units. Each one fills the line by one.
- **Items with no tags:** tap the line. GigWrangler takes the pieces from what's at
  home and fills the line, skipping lots that are in maintenance or inactive. If there
  aren't enough, a message says how many are short.

## Taking out only some

Sometimes you take only part of a line, such as 4 of the 11 cables an "any" line in a
kit or a box calls for. In **Pack-Out**, **Load Truck**, **Load-In** and **Load-Out**,
tap **Exceptions**, beside the **Location** box at the top (Staff, Managers and Admins):
"Tap a line to handle part of it." appears, every line that isn't done is shaded light
blue with a blue border, and a container's lines are listed so you can reach them (a plain kit's lines
are always listed). The button reads **Done** while this is on; tap it to go back to
checking off whole lines.

Tap a line that isn't done, in a kit or a box, and **Exceptions:** *item* opens, with a
note such as "Line calls for 11; 4 already counted". That's any line: an "any" line, a
lot, or a single unit. Tapping the line or its circle both open it, and scanning a lot's
tag or adding it with **⋮ → Add item** does too. Nothing moves until you apply the sheet.
Checking off a kit or box itself still moves all of it, and a line that's done still
unchecks with a tap. Split the line:

- **Take**: what goes out now.
- **Missing** ("written off"): what's lost. Only Admins and Managers see it, and it needs
  a connection ("Missing needs a connection.").
- **Maintenance**: what goes for repair instead. When you flag more, **Maintenance
  location**, **Expected back** and **Note** appear.
- **Remain**: what stays behind. In **Pack-Out** it "stays in the warehouse"; in
  **Load Truck**, **Load-In** and **Load-Out** it "stays where it is".

Use the **One fewer** and **One more** buttons beside each, or type a number (it settles
on the nearest allowed number when you leave the box). **Take**, **Maintenance** and
**Missing** are totals so far: **Take** starts at what's already counted, and
**Maintenance** at what's already in maintenance or flagged for it, including pieces of
the item sent for repair from elsewhere, since they aren't there to take. None of them
can go lower; to take back a write-off, [undo it](/equipment/assigning-to-a-gig/#undoing-a-write-off)
as usual. **Take** can't go past what's left at home after those. A line sums it up,
such as "4 take · 1 maintenance · 2 missing · 3 remain (10 in all)" (a part that's 0 is
left out). **Apply** works once something has changed; tap it, or **Cancel**.

Only the difference is written, in this order: missing pieces are written off at once
from the lots still at home (marked **Missing**, as from the gig's Not returned list),
then the maintenance pieces go, from a lot with nothing out at this gig so they go in at
once, then the pieces taken, from the lot with the most at home first (the older lot if
two are level). If the write-off is refused, nothing else is changed: "Could not mark
them missing. Nothing else was changed." **Remain** writes nothing, and the kit or box
itself isn't checked off. Pieces written off here are recorded against this gig. If you
undo the write-off, they drop off the line again; writing them off a second time counts
them once.

You see the summary, and the line shows, for example, "Any · 4 / 11"; the kit's "N of
M" count updates too. The line also says what else was done, such as "Any · 8 / 10",
"1 missing" and "1 maintenance". A lot's line shows them the same way, and a line whose
pieces were only sent to maintenance reads "1 maintenance" even with nothing taken. The line is done once what's taken, in maintenance and missing add up to
what it calls for. Maintenance alone never checks a line off, because those pieces may
be in maintenance from another gig, but pieces marked missing here count on their own. The totals at the top, the kit's count and the box's check
follow the same rule. If there isn't enough at home, it says so, such as "XLR Cable, 50
ft: 3 short. Scan tagged ones to fill the rest." Checking off the whole kit or box later
tops the line up to what it calls for; what's already out stays.

Taking out fewer than you already have, or bringing back only some outside **Unload**,
isn't possible yet.

## Before you pack

In **Pack-Out**, GigWrangler asks before you pack something that's in Maintenance,
Inactive, or still out at another gig. That includes a case, such as the "Mic Case",
that never came back: "Mic Case is still out at Cedar Hall Fall Songwriter Showcase
(Checked Out, Oct 10)." Tap **Pack anyway** to pack it, or **Cancel**.

Equipment that is Inactive isn't listed or counted on the phone, whether it's in a kit,
a box or on its own, so the totals count only what can go out. Find it on the item's
page in **Equipment → Items**.

## Bringing equipment back

In **Unload**, scan or check off everything that came back. Checking a line brings
back all of it that went out. For anything that didn't come back, use **Exceptions**,
below.

### When not everything came back

Checking off a line, a unit, a box or a kit still brings everything on it back at
once. When some pieces didn't
come back, or need repair, tap **Exceptions**, beside the **Location** box at the top
(Staff, Managers and Admins; Viewers don't have it). "Tap a line to handle part of
it." appears, and lines with pieces still out are shaded light blue with a blue border: tap one to
open its sheet. Scanning a lot's tag opens it too. The button reads **Done** while this
is on; tap it to go back to normal unloading.

**Exceptions:** *item* shows how many are "still out at the gig", and splits them (on a
small screen the sheet scrolls, and **Apply** and **Cancel** stay in view):

- **Back home**: what came back.
- **Missing**: lost, and written off. Only Admins and Managers see it, and it needs a
  connection ("Marking missing needs a connection.").
- **To maintenance**: back, but going for repair. Add the **Maintenance location**,
  **Expected back** and a **Note**.
- **Left at the gig: N**: whatever's left over. It shows as **Not Returned** until it
  comes back.

The numbers always add up: Missing and To maintenance come out of Back home, and
lowering Back home leaves the difference at the gig. A line sums it up, such as "9 back
· 1 missing · 1 to maintenance · 2 left at the gig".

If the pieces could come from more than one lot or unit, as on an "any" line, **Which
ones?** lists each with how many of each kind, already filled in; change them if they're
wrong. **Apply** waits until each kind adds up, such as "Missing: 1 of 2 chosen".

Tap **Apply**. Marking pieces missing asks first: "Mark 1 missing? This writes it off and
can't be undone here." Tap **Mark missing**, or **Go back**. Afterwards an "any" line
shows how many came back, such as "Any · 9 / 11", and "2 left at the gig", "1 missing"
or "1 to maintenance"; a lot's line shows "1 missing" the same way. Sending to maintenance works offline and is sent later; marking missing
doesn't. If marking missing fails, you see "Could not mark them missing. Try again, or
leave them at the gig.", and nothing else on that line is marked back.

A unit or lot written off as missing shows a **Missing** badge on its line. It's
handled: it has no sheet and no longer counts as
out on **Out on gigs** or **Locations**.

### Anything still out

There's no separate step to finish unloading. Handle anything that didn't come back
line by line with **Exceptions**: what you leave at the gig there shows as **Not
Returned**. Anything you don't scan back in stays out at the gig. Either way it's on
the gig's **Not returned** list and on **Out on gigs**; see
[Assigning equipment to a gig](/equipment/assigning-to-a-gig/#the-not-returned-list).

## Notes and Maintenance

Tap the note button on a kit or a line to record its condition, such as "Cracked
grille" or "Channel 3 crackles".

The note shows the last record for that item: when, who scanned it, its **Status /
Location**, the gig, and that record's notes if it has any. Enter your note and tap
**Save**.

A note is a record of its own: it never checks anything off or changes a count. A
note on a kit is about the kit as a whole and doesn't touch what's inside it.

### Sending to maintenance

Admins, Managers and Staff can take a unit or lot out of service from its note. Turn
on **Send to Maintenance**, then fill in what you know:

- **Maintenance location**, such as "Repair Bench";
- **Expected back**, the date it should be fixed;
- **How many**, for a lot: 1 to start with, for the one bad cable. With some of the lot
  out at this gig you can flag up to the whole lot; otherwise, up to what's at home.

Your note becomes its condition notes. Tap **Save**. The note ends with "Sent to
Maintenance."

What happens next depends on where it is:

- **Still out**, like a wedge that cracked at the venue: the line is marked **To
  maintenance** (**To maintenance · 2** for part of a lot). It stays on the gig and
  goes into maintenance when you **Unload** it.
- **Home:** it goes into maintenance now, and the line is marked **Maintenance**. Part
  of a lot splits off into its own entry.

Either way it's on the [Maintenance](/equipment/inventory-reports/#maintenance) list.

**A lot that's already flagged** shows "Flagged: 2 of 10". Enter **Add more** to flag
more of it. To change the location or date, edit them and tap **Save**. If it was
flagged at another gig, the note names that gig, and more can only be added there. If
none of a lot is home and none is out at this gig, the note says to flag it from the
gig it's out at.

**To undo it,** turn **Send to Maintenance** off and tap **Save**. A flag is cancelled;
something already in maintenance goes back into service with the status it had
before. Pieces split off a lot go back into their lot from the
[Maintenance](/equipment/inventory-reports/#maintenance) list.

This works offline too, and syncs when you're back online.

**Clear note** empties the box; tap **Save** to keep it empty. **Cancel** closes without
saving.

## When scans don't send

Scans, counts and other changes are kept on the phone until they reach GigWrangler. With
no connection, or a weak one, they wait and are sent when you're back online. Waiting
doesn't use them up: a change is only marked as failed when GigWrangler refuses it, not
because the phone couldn't get through or GigWrangler was briefly unavailable.
Signing out doesn't delete them either: they stay on the phone and are sent when you
sign in again.

If changes are still on the phone, a line under the header says so, with **Review**:

- "3 changes waiting to send": they've waited more than two minutes.
- "1 change couldn't send": GigWrangler refused it.
- "2 changes on this phone are from another account": someone else signed in on this
  phone and made them. They're kept until that person signs in again and they're sent,
  and they're never sent as you.

**Review**, or the **Pending scans** card in **Settings**, opens **Pending scans**
("Changes on this phone that have not reached the server"). It lists each change with
what it is, the gig, how long ago it was made, its tries, and its state: **Waiting to
send**, **Couldn't send** (with "Last error: …"), **Another account**, or **Sign in to
send**. What was scanned comes first, such as "XLR Cable, 25 ft ×16" for a
count or "Quillon QS-16 Digital Stage Box (DSL-0051)" for a unit, with the kit it's in on
the next line, such as "in XLR Cable Box". A whole container reads "Mic Case (whole
box)". A scan of a whole kit shows the kit's name. An Admin sees every change on
the phone; anyone else sees only their own. When
nothing is left, it says "Nothing is waiting to send."

Opening **Pending scans** doesn't send, change or remove anything by itself. If
you need help, tap **Copy diagnostic** ("Diagnostic copied") and send it to whoever
is helping you. It holds counts and error codes, not names or notes. It also counts
the lists on the phone, gig by gig: when each was last synced, the totals each screen
shows, and what each kit adds. So, as the screen says, "If a total looks wrong, copy
the diagnostic from the phone that shows it. It holds counts only, no names."

### Scans that haven't reached GigWrangler

While you scan, a scan whose change is waiting to send counts as done, and its line
shows a very small cloud ("Waiting to send"). The top of the screen counts them, such
as "3 waiting to send", and in red "1 couldn't send", with **Review**.

A scan that never reached GigWrangler and has nothing waiting to send it isn't counted
as done: its line doesn't show it as scanned. That happens when sending it gave up,
when another account made it, or when the change to send it is missing. Such scans are
never deleted, not even when you sign out or someone else signs in on the phone: they
come back under **Not synced**. **Pending scans** lists them under **Not synced** ("Scans on this phone
that the server does not have and that nothing is waiting to send. They are not
counted as done, and nothing has been deleted."), each with a **Not synced** badge and
the reason: "Gave up sending this scan.", "Another account's scan.", or "No change is
waiting to send this scan: it never reached the server."

### Retrying or discarding

On **Pending scans**, a change or a **Not synced** scan can have **Retry** and
**Discard** buttons:

- **Retry** gives a stuck change its tries back and sends it now. A **Not synced** scan
  is queued to send again; if it did reach GigWrangler after all, it isn't counted
  twice. If it still fails, you see "Couldn't retry." or its error again.
- **Discard** always asks first: "Discard this scan? It is removed from this phone and
  will never be sent. This can't be undone." If it fails, you see "Couldn't discard.
  Nothing was removed."

You can retry or discard your own scans. An Admin can also discard anyone's, including
another account's, but never sends another account's scans as their own. Viewers, and
people in an organization that's Inactive on the gig, don't see the buttons.

## Related

- [Adding equipment at pack-out](/mobile/adding-at-pack-out/)
- [Assigning equipment to a gig](/equipment/assigning-to-a-gig/)
- [Inventory reports](/equipment/inventory-reports/)
