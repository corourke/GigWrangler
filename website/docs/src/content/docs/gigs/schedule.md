---
title: Schedule / run of day
description: Build the timeline of a gig in edit mode, from load-in to load-out, with times in the gig's time zone.
sidebar:
  order: 7
---

The schedule is the gig's run of day: load-in, soundcheck, doors, sets and load-out, each with a time. Admins and Managers build it in edit mode on the gig's **Overview** tab. Everyone who can open the gig sees it, read-only, in the **Schedule** card at the top of that tab.

## Building the schedule

1. Open the gig and select **Edit**.
2. Find the **When & schedule** card. The gig's dates and time zone are at the top, and the schedule table is below them.
3. Fill in **Start** for each item you need. Add **End**, **Act** and **Notes** if they help.

A new gig's schedule starts with seven empty rows: **Load-In**, **Act Arrival**, **Soundcheck**, **Doors**, **Set**, **Load-Out** and **Return**. A row only saves once it has a start time and an item name, so rows you leave without a time are simply not kept.

![The When & schedule card in edit mode: start and end date and time, time zone, and a table of Load-In, Soundcheck, Doors, Set and Load-Out with dates, times, their types (Load-in, Soundcheck, Other, Show, Load-out), act and notes, above Add custom item](../../../assets/screenshots/gigs/schedule-editor.png)

Each row has these columns:

- **Date**: the day of the item. Use it for multi-day gigs. New rows copy the date of the row above.
- **Start** and **End**: wall-clock times in the gig's time zone. If **End** is at or before **Start**, GigWrangler treats it as the next day, which suits a late load-out.
- **Item**: type any name, or start typing to pick one of the suggestions above.
- **Type**: what kind of entry it is: **Prep** (such as an equipment check or a rehearsal), **Travel**, **Load-in**, **Soundcheck**, **Show**, **Load-out** or **Other**. Picking a suggested item sets it for you: **Load-In** is Load-in, **Act Arrival** and **Return** are Travel, **Soundcheck** is Soundcheck, **Set** is Show, **Load-Out** is Load-out and **Doors** is Other. For a name of your own, choose the type yourself; a custom row starts as Other. Entries made before types existed are Other.
- **Act**: choose which act the item belongs to. The list shows the gig's **Act** participants, so [add the act as a participating organization](/gigs/participating-organizations/) first. Leave it at **—** for items that aren't tied to one act.
- **Notes**: free text, shown beside the item when someone views the gig.

Changes save as you make them. The header shows the save state, and **Done** waits for any save in progress.

## Adding, changing and removing items

- To add an item the suggestions don't cover, select **Add custom item** and enter a name in **Item**, such as `Cocktail hour`.
- To change an item, edit its cells in place.
- To remove an item, select the **X** at the end of its row. There's no confirmation, and the item is gone once the change saves.

Saved items are ordered by start time. The table keeps your order on screen until you leave and reopen edit mode.

## Time zone and the gig's dates

Schedule times are always shown in the gig's **Timezone**. If you change the timezone in the **When & schedule** card, each item keeps the same moment in time and the table shows it in the new zone.

A gig's start and end cover its whole time on the road: from when the crew or gear leaves, or is first due, to when load-out is done and everyone is back. So if you schedule an item before the gig's start or after its end, GigWrangler moves the gig's start or end to include it. **Prep** items are the exception: an equipment check or rehearsal days before never moves the gig. Nothing moves for **All day** gigs. On the [calendar](/gigs/calendar-view/#prep-items), a Prep item outside the gig's start and end shows on its own day.

A Prep item outside the gig's start and end still holds the gig's equipment and people for that time: see [Prep time](/gigs/conflict-detection/#prep-time).

## Overlap warnings

When two items for the same act overlap, both rows turn orange and show a warning icon, "Overlaps another item for this act". This only checks items that have an **Act**, a start and an end. It doesn't stop you saving. For overlaps between gigs, see [Conflict detection](/gigs/conflict-detection/).

## Viewing the schedule

In the **Schedule** card each item shows its start (and end) time, its name with its type in a small label, such as **Prep**, and then the act and notes. The label is left out for **Other**, and where it would only repeat the name, as for **Soundcheck**. The printed gig sheet shows the type in brackets, such as "Rehearsal (Prep)". Items are grouped by day when the gig runs over more than one, and the card's heading shows the days and the time zone. A gig with no items shows "No schedule yet".

On a phone, the gig detail has a collapsible **Schedule** section with the item count. It lists each time, item name with its type label, and act, in the gig's time zone. When the items fall on more than one day, such as a rehearsal the day before, they're grouped under a heading for each day, such as "Tue, Jul 14".

Duplicating a gig copies each item's type.

## Related

- [Gigs overview](/gigs/overview/)
- [Participating organizations](/gigs/participating-organizations/)
- [Conflict detection](/gigs/conflict-detection/)
