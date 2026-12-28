---
title: Conflict detection
description: How GigWrangler flags gigs that double-book the same staff, venue or act, or equipment.
sidebar:
  order: 9
---

GigWrangler compares each gig with your other gigs and flags overlaps in staff,
venues and acts, and equipment. You see the warnings on the gig list, the calendar,
a gig's page and the gig's Equipment tab. Nothing is blocked: a conflict is a heads-up,
and you can still save and keep working.

## What counts as a conflict

Two gigs conflict when their times overlap, including gigs where one ends just as the next starts, and they share any of these:

- **Staff:** the same person is assigned to both gigs.
- **Venue or act:** the same organization is a participant with the **Venue** role, or the **Act** role, on both gigs. An organization that's [Inactive](/gigs/participating-organizations/#what-inactive-means) on a gig doesn't count.
- **Equipment:** the gigs need more of an item than you have free. GigWrangler counts how many of each item the kits on each gig ask for, whether specific units or "any" lines such as "4 × any Halden HX-12P Powered Speaker", and adds up the gigs that are on at the same moment. If that's more than you have free, it's flagged. **Free** means units that are Active and not retired, not counting any packed inside a container kit. Only your own organization's kits count.
- **The same unit:** a tracked unit (one with a serial number or tag) that's in kits on both gigs is flagged too, even when it comes in different kits. A container kit, such as the "Mic Case", counts as one unit. For example, the "Full Band Sound Package" contains the "Main PA" kit, so assigning the package to one gig and the Main PA to an overlapping gig adds "Equipment conflict with kits: Main PA: 4 Top / 2 Sub (Voltline PD-20 Power Distribution (#DSL-0211))". Items and lots, such as cables and stands, show only under "Not enough equipment", when there aren't enough of them.

Gigs with no start time count as the whole day in the gig's time zone. **Cancelled** gigs are ignored. A gig's [loose items](/mobile/adding-at-pack-out/#changing-a-gigs-list) count like a kit, and warnings name them "Loose items (*gig*)".

### Prep time

A gig holds its equipment and people from its start to its end, and also during any [**Prep** items](/gigs/schedule/) in its schedule that fall outside that span, such as an equipment check or a rehearsal days before. During a Prep item the whole gig counts: its kits and everyone assigned to it. A Prep item inside the gig's start and end adds nothing.

So the warnings below, and the [Availability check](#availability-check), also count Prep time. A clash that comes from a Prep item has a **Prep** label, and a line under it says where, such as:

- "Clash in Harvest Gala's Prep time (Thu Oct 8, 2:00 PM – 5:00 PM)."
- "Clash in this gig's Prep time (…)."
- "Clash between Prep times: … and …."

In the gig list's short banner the line ends "· Prep: clash in …'s Prep time (…)". The times are in your own time zone, and a window that runs past midnight shows both days, such as "Thu Oct 8, 9:00 PM – Fri Oct 9, 1:00 AM".

Prep items follow their gig: a **Cancelled** gig's Prep items don't count, and an organization that's Inactive on a gig is left out of its venue and act checks, Prep time included.

## Where warnings appear

- **The gig list and calendar.** A banner above the list reads "N Conflicts Detected", with one line per conflict and a **View** button that opens that gig. An equipment line reads like "Not enough equipment: Halden HX-12P Powered Speaker (8 needed, 4 available)". On the gig page, **Back to Gigs** or **Back to Calendar** returns you to where you came from. In the calendar, gigs with a conflict are drawn in red. See [The gig list](/gigs/the-gig-list/) and [Calendar view](/gigs/calendar-view/).
- **A gig's page.** A "Conflicts Detected" card at the top lists the other gigs that overlap this one, with the names of the people, the venue or act, or the equipment involved. A shortage reads like "Halden HX-12P Powered Speaker: 8 needed on Oct 17, 2026, 4 available. 4 short.", with how many each gig asks for and from which kit. **View Gig** opens the other gig.

  ![The gig list's conflict banner, "4 Conflicts Detected": staff conflicts with Sam Whitfield, and not enough speakers, subwoofers, cables and stands, between Brightwave Rooftop Mixer and Cedar Hall Fall Songwriter Showcase, each with a View button](../../../assets/screenshots/gigs/conflict-detection-banner.png)

- **The Equipment tab in edit mode.** The same warnings appear above the kits, and update after each change to the gig's kits. They also list gigs within four hours of this one that share a specific unit. Only gigs that overlap count toward "Not enough equipment".

## Availability check

A gig's **Equipment** tab shows **Availability check for {day}**, with "This counts gear shared across overlapping gigs against what you own. The packing list below is what goes on the truck." It compares what this gig's kits need, plus what the gigs overlapping it need at the same time, with what you own. The [packing list](/equipment/inventory-reports/#packing-list) is further down the tab. The check appears once the gig has a start and an end time, and kits from your organization.

When nothing is short or has none spare, the check is a single line:

- "No other gigs overlap this one; all gear is covered." when no other gig overlaps it.
- "1 other gig overlaps this one; all gear is still covered." (or "3 other gigs…") when others overlap. **Show all** opens the full table, and **Show fewer** brings back the one line.

![Availability check for Feb 27, 2027, collapsed to one green line: "No other gigs overlap this one; all gear is covered."](../../../assets/screenshots/gigs/conflict-detection-availability-covered.png)

![Availability check for Mar 25, 2027, collapsed to one green line, "1 other gig overlaps this one; all gear is still covered.", with Show all under it](../../../assets/screenshots/gigs/conflict-detection-availability-covered-overlap.png)

Otherwise it lists only the items that need a look: those that are short, in red, those with none spare, in amber, and those where a kit asks a lot for more than it holds (even when their status reads **Enough**). A caption counts them, such as "Showing the 2 of 7 items that are short or have none spare." **Show all** lists every item the gig's kits ask for, and **Show fewer** goes back. The columns are:

- **This gig** and **Overlapping:** how many this gig needs, and the most the overlapping gigs need at any one moment.
- **Needed:** the two together.
- **Owned**, **In maintenance** and **Free:** what you have. Free leaves out pieces in [maintenance](/equipment/inventory-reports/#maintenance), retired ones, and any packed in a container kit.
- A status: **Enough**, **none spare** (needed equals free), or **{n} short** in red. **none spare · {n} are in container kits** means some of the item is packed in a container kit, so it isn't counted as free.

If a kit asks a specific lot for more pieces than the lot holds, the status says so in
amber, such as "asks for 6, lot has 4", or "asks for 6, lot is missing" when the whole
lot has been written off.

Items that are short come first. For a gig over several days, the table is titled with its first day and covers the whole gig.

![Availability check for Dec 26, 2026 for the Cedar Hall Fall Songwriter Showcase, which one other gig overlaps: "Showing the 8 of 11 items that are short or have none spare." HS-18 subwoofers, HX-12P speakers, tripod stands and Speakon cables are short in red; the floor monitors, console, stage box and power distro have none spare in amber; Show all is below](../../../assets/screenshots/gigs/conflict-detection-availability-check.png)

The gig list and calendar compare only the gigs in your list. The gig page and
Equipment tab check this gig against other gigs you have access to.

## Fixing a conflict

Conflicts don't stop you saving. To resolve one, open the other gig with **View**, then
change a date, reassign the person, or swap the kit or its lines. The warning disappears when the
gigs no longer overlap or share anything. If it is intended, for example a venue with
two rooms, leave it.

## Overlaps inside one gig

Two other warnings don't involve a second gig:

- In the schedule editor, an orange warning icon appears on an item that overlaps another item for the same act: "Overlaps another item for this act".
- On the Equipment tab, "Overlapping equipment" lists kits assigned to this gig that contain the same physical equipment.

![A gig page with a Conflicts Detected card listing a staff conflict with Sam Whitfield and an equipment conflict with the overlapping Brightwave Rooftop Mixer: 8 HX-12P speakers needed with 4 available, and similar shortages, with how many each gig's kits ask for](../../../assets/screenshots/gigs/conflict-detection-gig-page.png)

## Related

- [The gig list](/gigs/the-gig-list/)
- [Calendar view](/gigs/calendar-view/)
- [Staffing and participants](/gigs/staffing-and-participants/)
