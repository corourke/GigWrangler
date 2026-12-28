---
title: Gigs overview
description: How gigs work in GigWrangler, from first hold to settlement.
sidebar:
  order: 1
---

A **gig** is a single job. It carries its dates and status plus everything hung
off it: participants, schedule, staffing, financials, equipment, and attachments.

## The gig list

**Gigs** in the top nav opens the list. Switch between **List** and **Calendar**
with the toggle at the top right. See [The gig list](/gigs/the-gig-list/) and
[Calendar view](/gigs/calendar-view/).

The list is split into **Upcoming** and **Past** tabs, each with a live count. A gig
stays in Upcoming until its last day is over in the gig's time zone. Next to the
tabs, the date filter (**+7d**, **+14d**, **+30d**, **+90d**, **All** ahead; **-7d**,
**-14d**, **-30d**, **-90d**, **All** back) and the status filter narrow the list; both are remembered in
this browser between visits.

**Export** downloads the list as a CSV, exactly as shown: the filters, any column
search, the sort order and the columns you've chosen with **Columns** all carry
over. Admins and Managers also see **New Gig** and **Import**.

To open a gig, select its title, or open the row's **⋯** menu and choose **View**.
Admins and Managers also get **Edit** (opens the gig in edit mode). Only Admins and
Managers of the gig's [owner](/gigs/participating-organizations/#the-gigs-owner), the
organization it was created in, get **Duplicate**, and only its Admins can delete it.

![The Gigs list on the Upcoming tab, with the date and status filters, Columns, and New Gig, Import and Export buttons above gigs showing their start, status, venue, act and tags](../../../assets/screenshots/gigs/overview-gig-list.png)

## The gig page

The page header shows the gig's title, status, dates, venue and tags. The arrow to
the left of the title goes **Back to Gigs** (or **Back to Calendar** if you opened
the gig from the calendar). Below the header are up to four tabs:

| Tab | What it shows |
| --- | --- |
| **Overview** | [Schedule](/gigs/schedule/), Venue, [Notes & attachments](/gigs/documents-and-notes/), [Participants](/gigs/participating-organizations/), and your organization's [Staffing](/gigs/staffing-and-participants/). Any [conflicts](/gigs/conflict-detection/) with other gigs show at the top. |
| **Equipment** | The kits assigned to the gig, the equipment it needs against what's free ([Availability check](/gigs/conflict-detection/#availability-check)), anything not back after the gig (**Not returned**), and its packing list. |
| **Financials** | Money in and money out for the gig — Admins and Managers only. See [Financials](/financials/overview/). |
| **History** | The gig's [change history](/gigs/change-history/). |

![A gig page's Overview tab: the header with Print and Edit, then the Schedule, the Venue with its main contact, and Notes & attachments](../../../assets/screenshots/gigs/overview-gig-page.png)

**Print** offers a **Gig sheet**, a **Packing list** and, for Admins and Managers,
a **Gig sheet with financials**. The **⋮** menu next to **Edit** has **Duplicate
Gig** for the owner, **Mark Inactive** and **Leave Gig** for the other organizations
on the gig, and **Delete Gig**. Delete Gig is grayed out when you can't delete the gig;
select it to see why. See [The gig's owner](/gigs/participating-organizations/#the-gigs-owner).

**Duplicate** makes a new gig named "{title} (Copy)" at **Proposed**, with the same dates and times, tags, notes, active participants and schedule, and your staff slots and kits. The slots come without the people in them. No money comes with it: bookings, payments, expenses, staff pay, purchases and mileage are entered afresh on the copy. A gig's [loose items](/mobile/adding-at-pack-out/#changing-a-gigs-list) aren't copied: if it had any, the message adds "Loose items weren't copied."

## Moving between gigs

**Previous gig** and **Next gig**, the arrows in the page header (on a phone, under the
title), open the gig before or after this one without going back to the list. Everyone
who can open the gig has them. Hover over an arrow to see which gig it opens, such as
"Next gig: Harvest Gala".

- **From the list,** they follow the list as you last saw it: the same tab (**Upcoming**
  or **Past**), sort order, filters and column searches. "3 of 27" between the arrows
  shows where you are. The first gig has no **Previous gig** and the last no **Next
  gig**; there's no wrapping round. When the list holds only one gig, there are no
  arrows. On a phone, the order is the list's: Upcoming (soonest first), then Past
  (most recent first), as narrowed by the search and filters.
- **Otherwise,** for a gig that isn't in the list you last saw, or after you've opened
  a gig from the calendar or haven't used the list this session, they go through all your organization's
  gigs by start date, past and upcoming together: **Previous gig** is earlier, **Next
  gig** later. There's no "3 of 27" then.

However many gigs you step through, one **Back** returns you to the list or calendar
you came from. The arrows keep the tab you have open.

In edit mode on a computer, the arrows first finish saving your changes, then open the
next gig in edit mode too. If a change can't be saved, you stay on the gig and see
"Couldn't save your changes. Stay on this gig and try again." On a phone, the arrows
are turned off while you edit, with "Save or cancel your changes first".

## Editing a gig

Admins and Managers choose **Edit**. The whole page switches to edit mode: the
title, status and tags become editable in the header, and every tab's sections
become editable in place. On Overview those are **When & schedule**,
**Participants**, **Staff Assignments** and **Notes & attachments**; on Equipment,
the kit assignments.

There's no Save button: changes save as you make them, and the header shows the
save state. Choose **Done** to leave edit mode; it waits for any save still in
progress, so nothing you just typed is lost.

Staff and Viewers see the gig read-only, without the Financials tab or staff pay.

## Status

A gig is **Date Hold**, **Proposed**, **Booked**, **Completed**, **Settled** or
**Cancelled**. New gigs start as Date Hold. Only Admins and Managers of the gig's
[owner](/gigs/participating-organizations/#the-gigs-owner) can change it. They can set
any status at any time; GigWrangler doesn't enforce an order.
