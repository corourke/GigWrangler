import { getSupabase } from './base/dataAccess';
import { handleApiError } from '../utils/api-error-utils';
import { effectiveRange } from '../utils/effectiveRange';
import { bestClash, gigWindows, loadPrepContext, prepInfo, withPrepGigs, type Clash, type GigWindow } from './prepWindows';
import type { PrepEntry } from '../utils/prepCalendarItems';
import type { OrganizationRole } from '../utils/supabase/types';
import { assetLabel } from './kit.service';
import { recordKind, withItemFields } from '../utils/equipmentItems';
import { looseKitLabel } from '../utils/gigLooseKits';
import { loadEquipmentNeeds, needsOf, type ExtraNeeds } from './equipmentNeeds.service';
import { containersIn, itemNeedRows, lotShortfalls, type GigNeeds, type ItemNeed, type ItemNeedRow, type KitLine, type NeedsContext, type ShortMoment } from '../utils/equipmentNeeds';

const PARTICIPANT_CONFLICT_ROLES: OrganizationRole[] = ['Venue', 'Act'];

export interface Conflict {
  level: 'conflict' | 'warning';
  type: 'staff' | 'venue' | 'equipment';
  gig_id: string;
  gig_title: string;
  start: string;
  end: string;
  details: Record<string, any>;
  /** Set when the clash is through a Prep window (#503): which side(s) are Prep, with their times. `start`/`end` are then the other gig's clashing Prep window. */
  prep?: { this_gig?: { start: string; end: string }; other_gig?: { start: string; end: string } };
}

export interface ConflictResult {
  conflicts: Conflict[];
  warnings: Conflict[];
}

export { effectiveRange };

/** An item that gigs running at the same time together need more of than are free (#184). */
export interface ItemShort {
  item_id: string;
  item_name: string;
  /** The peak: what this gig and the gigs running with it need at the same moment. */
  needed: number;
  available: number;
  short: number;
  /** When the peak starts, and this gig's timezone, to say the day. */
  peak_at: string;
  timezone?: string;
  this_gig: ItemNeed;
  /** Every other gig that adds to the peak. */
  others: { gig_title: string; need: ItemNeed }[];
}

/** Items short on `rows` (one gig's view) while the other gig is running: the
 *  worst such moment for each, not only the peak's gigs (#230 follow-up). */
function itemsShort(rows: readonly ItemNeedRow[], thisNeeds: ReadonlyMap<string, ItemNeed>, otherId: string, timezone?: string): ItemShort[] {
  const out: ItemShort[] = [];
  for (const r of rows) {
    let worst: ShortMoment | undefined;
    for (const m of r.shortMoments) if (m.gigs.some((g) => g.id === otherId) && (!worst || m.short > worst.short)) worst = m;
    if (!worst) continue;
    out.push({
      item_id: r.itemId, item_name: r.name, needed: worst.needed, available: r.free, short: worst.short,
      peak_at: new Date(worst.at).toISOString(), timezone,
      this_gig: thisNeeds.get(r.itemId)!,
      others: worst.gigs.map((g) => ({ gig_title: g.title, need: g.need })),
    });
  }
  return out;
}

/**
 * The same-unit check names only tracked units: one piece with a serial or
 * tag (Cameron, 10-09). A lot on two gigs isn't a conflict in itself; the
 * per-item check says whether there are enough. A row whose asset can't be
 * read is kept, so a hidden unit still warns.
 */
function isTrackedUnit(asset: { serial_number?: string | null; tag_number?: string | null; quantity?: number | string | null } | null | undefined): boolean {
  return !asset || (recordKind(asset) === 'unit' && Number(asset.quantity ?? 1) === 1);
}

/** The same-unit key for a container kit: the case itself is one unit (#238 review). */
const CONTAINER_KEY = 'kit:';

/**
 * Add each kit's containers to its same-unit set, named by the container. Their contents are
 * often lots, which the unit check leaves out, so the case is what two gigs can't both have.
 */
function addContainerUnits(kitIds: readonly string[], ctx: NeedsContext, assetsByKit: Map<string, Set<string>>, labels: Map<string, string>) {
  for (const kitId of kitIds) {
    for (const containerId of containersIn(kitId, ctx)) {
      const set = assetsByKit.get(kitId) ?? new Set<string>();
      set.add(CONTAINER_KEY + containerId);
      assetsByKit.set(kitId, set);
      labels.set(CONTAINER_KEY + containerId, ctx.kits.get(containerId)?.name ?? 'Unnamed container');
    }
  }
}

/** A gig's needs in one of its windows (its span, or a Prep window). */
function windowNeeds(gig: { id: string; title?: string }, needs: ReadonlyMap<string, ItemNeed>, w: GigWindow): GigNeeds {
  return { id: gig.id, title: gig.title ?? 'This gig', start: w.start.getTime(), end: w.end.getTime(), needs };
}

/**
 * The per-item rows for a gig with several windows (a Prep window outside its span): each window is
 * worked out against the other gigs' windows, and each item takes the window where it needs the most
 * (the span wins a tie). With one window it is the plain calculation, unchanged (#503).
 */
function rowsAcrossWindows(
  gig: { id: string; title?: string },
  needs: ReadonlyMap<string, ItemNeed>,
  windows: readonly GigWindow[],
  others: readonly GigNeeds[],
  counts: Parameters<typeof itemNeedRows>[2],
): ItemNeedRow[] {
  if (windows.length === 1) return itemNeedRows(windowNeeds(gig, needs, windows[0]), others, counts);
  const best = new Map<string, ItemNeedRow>();
  for (const w of windows) {
    for (const row of itemNeedRows(windowNeeds(gig, needs, w), others, counts)) {
      const have = best.get(row.itemId);
      if (!have || row.needed > have.needed) best.set(row.itemId, row);
    }
  }
  return [...best.values()];
}

/** Kit assignment rows of the given organization only. */
const ofOrg = <T extends { organization_id?: string | null }>(rows: readonly T[], organizationId: string) =>
  rows.filter((r) => r.organization_id === organizationId);

/**
 * Units and lots added at pack-out on their own (#185) are no-kit tracking rows. Each gig's are
 * one kit in the checks, "Added at pack-out", so they're named like any kit.
 */
const LOOSE_KIT = 'loose:';
const LOOSE_KIT_NAME = 'Added at pack-out';
const looseKitId = (gigId: string) => LOOSE_KIT + gigId;
const isLooseKit = (kitId: string) => kitId.startsWith(LOOSE_KIT);
const LOOSE_PAGE = 1000;

export interface LooseRecord {
  asset_id: string;
  quantity: number;
  asset: { equipment_item_id?: string | null; manufacturer_model?: string; tag_number?: string | null; serial_number?: string | null; quantity?: number | null } | null;
}

/** Each gig's records added at pack-out: the newest no-kit row per record, the organization's only. */
async function loadLoose(supabase: any, gigIds: readonly string[], organizationId: string): Promise<Map<string, LooseRecord[]>> {
  const byGig = new Map<string, LooseRecord[]>();
  if (gigIds.length === 0) return byGig;
  const seen = new Set<string>();
  for (let from = 0; ; from += LOOSE_PAGE) {
    const { data, error } = await supabase
      .from('inventory_tracking')
      .select('id, gig_id, asset_id, quantity, scanned_at, created_at, asset:assets(equipment_item_id, tag_number, serial_number, quantity, item:equipment_items(manufacturer_model))')
      .in('gig_id', gigIds)
      .eq('organization_id', organizationId)
      .is('kit_id', null)
      .not('asset_id', 'is', null)
      .order('scanned_at', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + LOOSE_PAGE - 1);
    if (error) throw error;
    for (const r of (data ?? []) as any[]) {
      const key = `${r.gig_id}|${r.asset_id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const list = byGig.get(r.gig_id) ?? [];
      list.push({ asset_id: r.asset_id, quantity: Math.max(1, Number(r.quantity ?? 1) || 1), asset: r.asset ? withItemFields(r.asset) : null });
      byGig.set(r.gig_id, list);
    }
    if ((data ?? []).length < LOOSE_PAGE) break;
  }
  return byGig;
}

/** What was added at pack-out, or nothing if it can't be loaded: the other checks still run. */
async function loadLooseSafely(supabase: any, gigIds: readonly string[], organizationId: string) {
  try {
    return await loadLoose(supabase, gigIds, organizationId);
  } catch (err) {
    console.error('Error loading equipment added at pack-out:', err);
    return new Map<string, LooseRecord[]>();
  }
}

/** The pseudo-kits' lines and records' items, for the per-item counts. */
function looseNeeds(looseByGig: ReadonlyMap<string, LooseRecord[]>): ExtraNeeds {
  const kits = [];
  const lines = new Map<string, KitLine[]>();
  const assetItem = new Map<string, string>();
  for (const [gigId, records] of looseByGig) {
    const id = looseKitId(gigId);
    kits.push({ id, name: LOOSE_KIT_NAME, is_container: false });
    lines.set(id, records.map((r) => ({ asset_id: r.asset_id, quantity: r.quantity })));
    for (const r of records) if (r.asset?.equipment_item_id) assetItem.set(r.asset_id, r.asset.equipment_item_id);
  }
  return { kits, lines, assetItem };
}

/** Add each gig's tracked units added at pack-out to its pseudo-kit's same-unit set. */
function addLooseUnits(looseByGig: ReadonlyMap<string, LooseRecord[]>, assetsByKit: Map<string, Set<string>>, labels: Map<string, string>) {
  for (const [gigId, records] of looseByGig) {
    for (const r of records) {
      if (!isTrackedUnit(r.asset)) continue;
      const set = assetsByKit.get(looseKitId(gigId)) ?? new Set<string>();
      set.add(r.asset_id);
      assetsByKit.set(looseKitId(gigId), set);
      if (r.asset) labels.set(r.asset_id, assetLabel(r.asset as any));
    }
  }
}

/** A gig's pseudo-kit as a kit assignment row, if it had anything added at pack-out. */
const looseAssignment = (gigId: string, looseByGig: ReadonlyMap<string, LooseRecord[]>, organizationId: string) =>
  looseByGig.has(gigId) ? [{ gig_id: gigId, kit_id: looseKitId(gigId), organization_id: organizationId, kit: { id: looseKitId(gigId), name: LOOSE_KIT_NAME } }] : [];

/** Per-item counts, or none if they can't be loaded: the other checks still run. */
async function loadNeedsSafely(kitIds: string[], organizationId?: string, extra?: ExtraNeeds) {
  try {
    return await loadEquipmentNeeds(kitIds.filter((id) => !isLooseKit(id)), organizationId, extra);
  } catch (err) {
    console.error('Error loading equipment needs:', err);
    return { ctx: { kits: new Map(), lines: new Map(), assetItem: new Map() }, counts: new Map(), lotHas: new Map() };
  }
}

/** What a clash adds to a conflict entry: the clashing Prep window's times, and which side is Prep (#503). */
function clashFields(clash: Clash, gig: { start: string; end: string }) {
  const prep = prepInfo(clash);
  return {
    start: clash.other.prep ? clash.other.start.toISOString() : gig.start,
    end: clash.other.prep ? clash.other.end.toISOString() : gig.end,
    ...(prep ? { prep } : {}),
  };
}

export async function checkStaffConflicts(gigId: string, startTime: string, endTime: string, timezone?: string, allDay?: boolean): Promise<ConflictResult> {
  const supabase = getSupabase();
  try {
    const { data: currentSlots, error: slotsError } = await supabase
      .from('gig_staff_slots')
      .select('id')
      .eq('gig_id', gigId);

    if (slotsError) throw slotsError;
    if (!currentSlots || currentSlots.length === 0) return { conflicts: [], warnings: [] };

    const slotIds = currentSlots.map((s: any) => s.id);

    const { data: currentAssignments, error: assignError } = await supabase
      .from('gig_staff_assignments')
      .select('user_id, user:user_id(id, first_name, last_name)')
      .in('slot_id', slotIds);

    if (assignError) throw assignError;
    if (!currentAssignments || currentAssignments.length === 0) return { conflicts: [], warnings: [] };

    const staffUserIds = currentAssignments.map((a: any) => a.user_id);
    const _staffLookup = new Map(currentAssignments.map((a: any) => [a.user_id, a.user]));

    const prepCtx = await loadPrepContext(supabase, { id: gigId, start: startTime, end: endTime, timezone, allDay });
    const { queryStart, queryEnd } = prepCtx;
    const STAFF_SELECT = `
        id, title, start, end, all_day, timezone,
        staff_slots:gig_staff_slots(
          assignments:gig_staff_assignments(user_id, user:user_id(id, first_name, last_name))
        )
      `;
    const notThisOrCancelled = (q: any) => q.neq('id', gigId).neq('status', 'Cancelled');

    const { data: baseGigs, error: candidateError } = await notThisOrCancelled(supabase.from('gigs').select(STAFF_SELECT))
      .lte('start', queryEnd)
      .gte('end', queryStart);

    if (candidateError) throw candidateError;
    const candidateGigs = await withPrepGigs(supabase, baseGigs || [], prepCtx, STAFF_SELECT, notThisOrCancelled);

    const conflicts: Conflict[] = [];
    const warnings: Conflict[] = [];

    for (const gig of candidateGigs) {
      const clash = bestClash(prepCtx.currentWindows, prepCtx.windowsOf(gig));
      if (!clash) continue;
      const level = clash.level;

      const allAssignments = (gig.staff_slots || []).flatMap((slot: any) => slot.assignments || []);
      const matching = allAssignments.filter((a: any) => staffUserIds.includes(a.user_id));
      if (matching.length === 0) continue;

      const entry: Conflict = {
        level,
        type: 'staff',
        gig_id: gig.id,
        gig_title: gig.title,
        ...clashFields(clash, gig),
        details: {
          conflicting_staff: matching.map((a: any) => ({
            user_id: a.user_id,
            name: `${a.user?.first_name || ''} ${a.user?.last_name || ''}`.trim()
          }))
        }
      };
      (level === 'conflict' ? conflicts : warnings).push(entry);
    }

    return { conflicts, warnings };
  } catch (err) {
    return handleApiError(err, 'check staff conflicts');
  }
}

export async function checkParticipantConflicts(gigId: string, startTime: string, endTime: string, timezone?: string, allDay?: boolean): Promise<ConflictResult> {
  const supabase = getSupabase();
  try {
    const { data: currentParticipants, error: currentError } = await supabase
      .from('gig_participants')
      .select('organization_id, role, inactive')
      .eq('gig_id', gigId)
      .in('role', PARTICIPANT_CONFLICT_ROLES);

    if (currentError) throw currentError;
    // A gig an organization is Inactive on is left out of its conflict checks (#175).
    const activeParticipants = (currentParticipants || []).filter((p: any) => !p.inactive);
    if (activeParticipants.length === 0) return { conflicts: [], warnings: [] };

    const orgIds = activeParticipants.map((p: any) => p.organization_id);

    const prepCtx = await loadPrepContext(supabase, { id: gigId, start: startTime, end: endTime, timezone, allDay });
    const { queryStart, queryEnd } = prepCtx;
    const PARTICIPANT_SELECT = `
        id, title, start, end, all_day, timezone,
        participants:gig_participants(role, inactive, organization:organization_id(id, name))
      `;
    const notThisOrCancelled = (q: any) => q.neq('id', gigId).neq('status', 'Cancelled');

    const { data: baseGigs, error: candidateError } = await notThisOrCancelled(supabase.from('gigs').select(PARTICIPANT_SELECT))
      .lte('start', queryEnd)
      .gte('end', queryStart);

    if (candidateError) throw candidateError;
    const candidateGigs = await withPrepGigs(supabase, baseGigs || [], prepCtx, PARTICIPANT_SELECT, notThisOrCancelled);

    const conflicts: Conflict[] = [];
    const warnings: Conflict[] = [];

    for (const gig of candidateGigs) {
      const clash = bestClash(prepCtx.currentWindows, prepCtx.windowsOf(gig));
      if (!clash) continue;
      const level = clash.level;

      const matchingParticipants = (gig.participants || []).filter((p: any) =>
        PARTICIPANT_CONFLICT_ROLES.includes(p.role) && !p.inactive && orgIds.includes(p.organization?.id)
      );
      if (matchingParticipants.length === 0) continue;

      for (const p of matchingParticipants) {
        const entry: Conflict = {
          level,
          type: 'venue',
          gig_id: gig.id,
          gig_title: gig.title,
          ...clashFields(clash, gig),
          details: {
            venue_id: p.organization?.id,
            venue_name: p.organization?.name,
            role: p.role,
          }
        };
        (level === 'conflict' ? conflicts : warnings).push(entry);
      }
    }

    return { conflicts, warnings };
  } catch (err) {
    return handleApiError(err, 'check participant conflicts');
  }
}

/** Equipment about to be added to a gig at pack-out (#185): kits, or units and lots on their own. */
export interface Addition {
  kitIds?: string[];
  records?: LooseRecord[];
}

export async function checkEquipmentConflicts(gigId: string, startTime: string, endTime: string, timezone: string | undefined, organizationId: string, adding?: Addition, allDay?: boolean): Promise<ConflictResult> {
  const supabase = getSupabase();
  try {
    // includes gig-loose kits: loose items on a gig are in use like any kit's
    const { data: assigned, error: currentError } = await supabase
      .from('gig_kit_assignments')
      .select('kit_id, organization_id')
      .eq('gig_id', gigId);

    if (currentError) throw currentError;
    // Only the viewing organization's kits: another participant's equipment isn't ours to count.
    const currentGigKits = [
      ...ofOrg((assigned ?? []) as any[], organizationId),
      ...(adding?.kitIds ?? []).map((kit_id) => ({ kit_id, organization_id: organizationId })),
    ];
    // With no kits, only what was added at pack-out can be in use.
    if (currentGigKits.length === 0 && !adding?.records?.length
      && (await loadLooseSafely(supabase, [gigId], organizationId)).size === 0) return { conflicts: [], warnings: [] };

    const prepCtx = await loadPrepContext(supabase, { id: gigId, start: startTime, end: endTime, timezone, allDay });
    const { queryStart, queryEnd } = prepCtx;
    // Not an inner join: a gig with only what was added at pack-out counts too.
    // includes gig-loose kits
    const EQUIPMENT_SELECT = `
        id, title, start, end, all_day, timezone,
        kit_assignments:gig_kit_assignments(kit_id, organization_id, kit:kits!inner(id, name, loose_for_gig_id))
      `;
    const notThisOrCancelled = (q: any) => q.neq('id', gigId).neq('status', 'Cancelled');
    const { data: baseGigs, error: candidateError } = await notThisOrCancelled(supabase.from('gigs').select(EQUIPMENT_SELECT))
      .lte('start', queryEnd)
      .gte('end', queryStart);

    if (candidateError) throw candidateError;
    const candidates = await withPrepGigs(supabase, baseGigs || [], prepCtx, EQUIPMENT_SELECT, notThisOrCancelled);
    const looseByGig = await loadLooseSafely(supabase, [gigId, ...(candidates ?? []).map((g: any) => g.id)], organizationId);
    if (adding?.records?.length) {
      const adds = new Set(adding.records.map((r) => r.asset_id));
      looseByGig.set(gigId, [...(looseByGig.get(gigId) ?? []).filter((r) => !adds.has(r.asset_id)), ...adding.records]);
    }
    const kitIds = [...currentGigKits, ...looseAssignment(gigId, looseByGig, organizationId)].map((a: any) => a.kit_id as string);
    if (kitIds.length === 0) return { conflicts: [], warnings: [] };
    const candidateGigs = (candidates ?? [])
      .map((g: any) => ({ ...g, kit_assignments: [...ofOrg(g.kit_assignments ?? [], organizationId), ...looseAssignment(g.id, looseByGig, organizationId)] }))
      .filter((g: any) => g.kit_assignments.length > 0);
    if (candidateGigs.length === 0) return { conflicts: [], warnings: [] };

    // Resolve every kit involved — current gig's and every candidate's — to its
    // flattened asset set in one query, then compare at the asset level, not
    // the kit level. Two different kits sharing a physical asset must conflict.
    const candidateKitIds = candidateGigs.flatMap((g: any) => (g.kit_assignments || []).map((a: any) => a.kit_id));
    const allKitIds = Array.from(new Set([...kitIds, ...candidateKitIds]));
    const realKitIds = allKitIds.filter((id) => !isLooseKit(id));

    const { data: flattenedRows, error: flattenError } = realKitIds.length
      ? await supabase
        .from('kit_flattened_cache')
        .select('kit_id, asset_id, asset:assets(tag_number, serial_number, quantity, item:equipment_items(manufacturer_model))')
        .in('kit_id', realKitIds)
      : { data: [], error: null };
    if (flattenError) throw flattenError;

    const assetsByKit = new Map<string, Set<string>>();
    const labels = new Map<string, string>();
    for (const row of (flattenedRows || []) as any[]) {
      if (!isTrackedUnit(row.asset)) continue;
      const set = assetsByKit.get(row.kit_id) ?? new Set<string>();
      set.add(row.asset_id);
      assetsByKit.set(row.kit_id, set);
      if (row.asset) labels.set(row.asset_id, assetLabel(withItemFields(row.asset)));
    }

    addLooseUnits(looseByGig, assetsByKit, labels);

    const needsData = await loadNeedsSafely(allKitIds, organizationId, looseNeeds(looseByGig));
    addContainerUnits(realKitIds, needsData.ctx, assetsByKit, labels);

    const currentAssetIds = new Set<string>();
    for (const kitId of kitIds) {
      for (const assetId of assetsByKit.get(kitId) ?? []) currentAssetIds.add(assetId);
    }

    // Per item (#184): what this gig and the gigs overlapping it need, against what's free.
    const clashes = new Map<string, Clash | null>(candidateGigs.map((gig: any) => [gig.id, bestClash(prepCtx.currentWindows, prepCtx.windowsOf(gig))]));
    const levels = new Map(candidateGigs.map((gig: any) => [gig.id, clashes.get(gig.id)?.level ?? null]));
    const thisNeeds = needsOf(kitIds, needsData);
    const gigKitIds = (gig: any) => (gig.kit_assignments || []).map((a: any) => a.kit_id as string);
    const overlapping = candidateGigs.filter((gig: any) => levels.get(gig.id) === 'conflict');
    const rows = rowsAcrossWindows(
      { id: gigId },
      thisNeeds,
      prepCtx.currentWindows,
      overlapping.flatMap((gig: any) => {
        const n = needsOf(gigKitIds(gig), needsData);
        return prepCtx.windowsOf(gig).map((w) => windowNeeds(gig, n, w));
      }),
      needsData.counts,
    );

    const conflicts: Conflict[] = [];
    const warnings: Conflict[] = [];

    for (const gig of candidateGigs) {
      const level = levels.get(gig.id);
      if (!level) continue;

      const matching = (gig.kit_assignments || [])
        .map((a: any) => ({
          kit_id: a.kit?.id,
          kit_name: a.kit?.loose_for_gig_id ? looseKitLabel(gig.title) : a.kit?.name,
          // what this kit shares with the current gig's kits, by name
          shared_assets: [...(assetsByKit.get(a.kit_id) ?? [])]
            .filter((assetId) => currentAssetIds.has(assetId))
            .map((assetId) => labels.get(assetId) ?? 'Unnamed item')
            .sort(),
        }))
        .filter((k: any) => k.shared_assets.length > 0);
      const short = level === 'conflict' ? itemsShort(rows, thisNeeds, gig.id, timezone) : [];
      if (matching.length === 0 && short.length === 0) continue;

      const entry: Conflict = {
        level,
        type: 'equipment',
        gig_id: gig.id,
        gig_title: gig.title,
        ...clashFields(clashes.get(gig.id)!, gig),
        details: { conflicting_kits: matching, items_short: short }
      };
      (level === 'conflict' ? conflicts : warnings).push(entry);
    }

    return { conflicts, warnings };
  } catch (err) {
    return handleApiError(err, 'check equipment conflicts');
  }
}

/** What a check says about the gigs overlapping this one, one line each. */
function conflictMessages(result: ConflictResult): string[] {
  return result.conflicts.flatMap((c) => [
    ...(c.details.conflicting_kits ?? []).flatMap((k: { shared_assets: string[] }) =>
      k.shared_assets.map((label) => `${label} is also on ${c.gig_title}, at the same time.`)),
    ...(c.details.items_short ?? []).map((s: ItemShort) => `${s.item_name}: ${s.short} short while ${c.gig_title} runs.`),
  ]);
}

/**
 * Before adding at pack-out (#185): what the addition would newly double-book, or leave short,
 * while an overlapping gig runs. What's already so isn't repeated. Nothing if the check fails:
 * it's a second look, not a gate.
 */
export async function additionWarnings(
  gig: { id: string; start: string; end: string; timezone?: string | null; all_day?: boolean | null },
  organizationId: string,
  adding: Addition,
): Promise<string[]> {
  try {
    const tz = gig.timezone ?? undefined;
    const [before, after] = await Promise.all([
      checkEquipmentConflicts(gig.id, gig.start, gig.end, tz, organizationId, undefined, gig.all_day ?? undefined),
      checkEquipmentConflicts(gig.id, gig.start, gig.end, tz, organizationId, adding, gig.all_day ?? undefined),
    ]);
    const already = new Set(conflictMessages(before));
    return [...new Set(conflictMessages(after))].filter((m) => !already.has(m));
  } catch (err) {
    console.error('Error checking an addition:', err);
    return [];
  }
}

const STATUS_ORDER = { short: 0, 'none-spare': 1, enough: 2 } as const;

/**
 * What a gig needs per item, against what's free when it and the gigs
 * overlapping it all happen (#184, the gig's "Equipment needed" table).
 */
export async function getEquipmentNeeded(gigId: string, startTime: string, endTime: string, timezone: string | undefined, organizationId: string, allDay?: boolean): Promise<{ overlapping: number; rows: ItemNeedRow[] }> {
  const supabase = getSupabase();
  try {
    // includes gig-loose kits: loose items on a gig count toward what it needs
    const { data: currentGigKits, error: currentError } = await supabase.from('gig_kit_assignments').select('kit_id, organization_id').eq('gig_id', gigId);
    if (currentError) throw currentError;
    const ownKitIds = ofOrg((currentGigKits ?? []) as any[], organizationId).map((a: any) => a.kit_id as string);
    if (ownKitIds.length === 0 && (await loadLooseSafely(supabase, [gigId], organizationId)).size === 0) return { overlapping: 0, rows: [] };

    const prepCtx = await loadPrepContext(supabase, { id: gigId, start: startTime, end: endTime, timezone, allDay });
    const { queryStart, queryEnd } = prepCtx;
    // Not an inner join: a gig with only what was added at pack-out counts too.
    // includes gig-loose kits
    const NEEDED_SELECT = 'id, title, start, end, all_day, timezone, kit_assignments:gig_kit_assignments(kit_id, organization_id)';
    const notThisOrCancelled = (q: any) => q.neq('id', gigId).neq('status', 'Cancelled');
    const { data: baseGigs, error: candidateError } = await notThisOrCancelled(supabase.from('gigs').select(NEEDED_SELECT))
      .lte('start', queryEnd)
      .gte('end', queryStart);
    if (candidateError) throw candidateError;
    const candidateGigs = await withPrepGigs(supabase, baseGigs || [], prepCtx, NEEDED_SELECT, notThisOrCancelled);
    const looseByGig = await loadLooseSafely(supabase, [gigId, ...(candidateGigs ?? []).map((g: any) => g.id)], organizationId);
    const looseIds = (id: string) => looseAssignment(id, looseByGig, organizationId).map((a) => a.kit_id);
    const kitIds = [...ownKitIds, ...looseIds(gigId)];
    if (kitIds.length === 0) return { overlapping: 0, rows: [] };
    const overlapping = (candidateGigs ?? [])
      .map((gig: any) => ({ ...gig, kit_ids: [...ofOrg(gig.kit_assignments ?? [], organizationId).map((a: any) => a.kit_id as string), ...looseIds(gig.id)] }))
      .filter((gig: any) => {
        if (gig.kit_ids.length === 0) return false;
        // Overlapping through its span or a Prep window, this gig's or the other's.
        return bestClash(prepCtx.currentWindows, prepCtx.windowsOf(gig))?.level === 'conflict';
      });

    const data = await loadEquipmentNeeds(
      Array.from(new Set([...kitIds, ...overlapping.flatMap((g: any) => g.kit_ids)])).filter((id) => !isLooseKit(id)),
      organizationId,
      looseNeeds(looseByGig),
    );
    const rows = rowsAcrossWindows(
      { id: gigId },
      needsOf(kitIds, data),
      prepCtx.currentWindows,
      overlapping.flatMap((gig: any) => {
        const n = needsOf(gig.kit_ids, data);
        return prepCtx.windowsOf(gig).map((w) => windowNeeds(gig, n, w));
      }),
      data.counts,
    )
      .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.name.localeCompare(b.name));
    // This gig's lines asking a lot for more than it holds (#242 item 7).
    const shortfalls = lotShortfalls(kitIds.filter((id) => !isLooseKit(id)), data.ctx, data.lotHas ?? new Map());
    for (const row of rows) {
      const lots = shortfalls.get(row.itemId);
      if (lots) row.lotShortfalls = lots;
    }
    return { overlapping: overlapping.length, rows };
  } catch (err) {
    return handleApiError(err, 'work out the equipment needed');
  }
}

export async function checkAllConflicts(gigId: string, startTime: string, endTime: string, timezone: string | undefined, organizationId: string, allDay?: boolean): Promise<ConflictResult> {
  try {
    const [staffResult, participantResult, equipmentResult] = await Promise.all([
      checkStaffConflicts(gigId, startTime, endTime, timezone, allDay),
      checkParticipantConflicts(gigId, startTime, endTime, timezone, allDay),
      checkEquipmentConflicts(gigId, startTime, endTime, timezone, organizationId, undefined, allDay)
    ]);

    return {
      conflicts: [
        ...staffResult.conflicts,
        ...participantResult.conflicts,
        ...equipmentResult.conflicts
      ],
      warnings: [
        ...staffResult.warnings,
        ...participantResult.warnings,
        ...equipmentResult.warnings
      ]
    };
  } catch (err) {
    return handleApiError(err, 'check all conflicts');
  }
}

const EXCLUDED_STATUSES = ['Cancelled'];

interface GigForConflictCheck {
  id: string;
  title: string;
  start: string;
  end: string;
  all_day?: boolean;
  timezone?: string;
  status?: string;
}

/** What a Prep clash adds to the entry for `gig` in the list's flags (#503): its own window if that is Prep, and the counterpart's. */
function batchFields(gig: { start: string; end: string }, own: GigWindow, counterpart: GigWindow) {
  const iso = (w: GigWindow) => ({ start: w.start.toISOString(), end: w.end.toISOString() });
  return {
    start: own.prep ? own.start.toISOString() : gig.start,
    end: own.prep ? own.end.toISOString() : gig.end,
    ...(own.prep || counterpart.prep
      ? { prep: { ...(counterpart.prep ? { this_gig: iso(counterpart) } : {}), ...(own.prep ? { other_gig: iso(own) } : {}) } }
      : {}),
  };
}

/** Every Prep entry of these gigs in one read (batched only for very long lists); none if it fails. */
async function readPrepEntries(supabase: any, gigIds: readonly string[]): Promise<PrepEntry[]> {
  const out: PrepEntry[] = [];
  try {
    for (let i = 0; i < gigIds.length; i += 100) {
      const { data, error } = await supabase
        .from('gig_schedule_entries')
        .select('id, gig_id, activity_type, start_time, end_time')
        .eq('entry_type', 'prep')
        .in('gig_id', gigIds.slice(i, i + 100));
      if (error) throw error;
      out.push(...((data ?? []) as PrepEntry[]));
    }
  } catch (err) {
    console.error('Error reading Prep entries:', err);
  }
  return out;
}

/**
 * The conflicts among a list of gigs. `prepEntries` are the gigs' Prep entries when the caller already
 * has them (the gig list reads them once for the calendar too); otherwise they are read here, once.
 */
export async function checkAllConflictsForGigs(gigs: GigForConflictCheck[], organizationId: string, prepEntries?: readonly PrepEntry[]): Promise<Conflict[]> {
  const activeGigs = gigs.filter(g => !g.status || !EXCLUDED_STATUSES.includes(g.status));
  if (activeGigs.length === 0) return [];

  const supabase = getSupabase();
  const gigIds = activeGigs.map(g => g.id);

  try {
    // Each gig's windows: its span, plus the parts of its Prep entries outside it (#503).
    const prepByGig = new Map<string, PrepEntry[]>();
    for (const e of prepEntries ?? await readPrepEntries(supabase, gigIds)) {
      const list = prepByGig.get(e.gig_id) ?? [];
      list.push(e);
      prepByGig.set(e.gig_id, list);
    }
    const windowsByGig = new Map(activeGigs.map((g) => [g.id, gigWindows({ ...g, timezone: g.timezone, all_day: g.all_day }, prepByGig.get(g.id) ?? [])]));

    const [staffData, participantData, kitData, looseByGig] = await Promise.all([
      supabase
        .from('gig_staff_slots')
        .select('gig_id, assignments:gig_staff_assignments(user_id, user:user_id(id, first_name, last_name))')
        .in('gig_id', gigIds),
      supabase
        .from('gig_participants')
        .select('gig_id, role, inactive, organization:organization_id(id, name)')
        .in('gig_id', gigIds)
        .in('role', PARTICIPANT_CONFLICT_ROLES),
      // includes gig-loose kits
      supabase
        .from('gig_kit_assignments')
        .select('gig_id, kit_id, organization_id, kit:kits(id, name, loose_for_gig_id)')
        .in('gig_id', gigIds),
      loadLooseSafely(supabase, gigIds, organizationId),
    ]);

    if (staffData.error) throw staffData.error;
    if (participantData.error) throw participantData.error;
    if (kitData.error) throw kitData.error;
    // Only the viewing organization's kits count, for units and per item (org scoping).
    // What each gig had added at pack-out is one more kit (#185).
    const ownKits = [...ofOrg((kitData.data || []) as any[], organizationId), ...gigIds.flatMap((id) => looseAssignment(id, looseByGig, organizationId))];

    // Resolve every assigned kit to its flattened asset set in one query, so
    // "the same equipment" means shared assets, not shared kit rows — two
    // different kits sharing a physical asset must conflict.
    const allKitIds = Array.from(new Set(ownKits.map((k) => k.kit_id as string))).filter((id) => !isLooseKit(id));
    const assetsByKit = new Map<string, Set<string>>();
    const labels = new Map<string, string>();
    addLooseUnits(looseByGig, assetsByKit, labels);
    if (allKitIds.length > 0) {
      const { data: flattenedRows, error: flattenError } = await supabase
        .from('kit_flattened_cache')
        .select('kit_id, asset_id, asset:assets(tag_number, serial_number, quantity, item:equipment_items(manufacturer_model))')
        .in('kit_id', allKitIds);
      if (flattenError) throw flattenError;
      for (const row of (flattenedRows || []) as any[]) {
        if (!isTrackedUnit(row.asset)) continue;
        const set = assetsByKit.get(row.kit_id) ?? new Set<string>();
        set.add(row.asset_id);
        assetsByKit.set(row.kit_id, set);
        if (row.asset) labels.set(row.asset_id, assetLabel(withItemFields(row.asset)));
      }
    }

    const staffByGig = new Map<string, { user_id: string; name: string }[]>();
    for (const slot of staffData.data || []) {
      const assignments = (slot as any).assignments || [];
      for (const a of assignments) {
        const list = staffByGig.get(slot.gig_id) || [];
        list.push({
          user_id: a.user_id,
          name: `${a.user?.first_name || ''} ${a.user?.last_name || ''}`.trim()
        });
        staffByGig.set(slot.gig_id, list);
      }
    }

    const participantsByGig = new Map<string, { org_id: string; name: string; role: string }[]>();
    for (const p of participantData.data || []) {
      if ((p as any).inactive) continue; // left out of its conflict checks (#175)
      const list = participantsByGig.get(p.gig_id) || [];
      list.push({
        org_id: (p.organization as any)?.id,
        name: (p.organization as any)?.name,
        role: p.role,
      });
      participantsByGig.set(p.gig_id, list);
    }

    // Per item (#184): each gig's needs. The kit tree also gives each kit's containers.
    const ownKitIds = (gigId: string) => ownKits.filter((k) => k.gig_id === gigId).map((k) => k.kit_id as string);
    const needsData = await loadNeedsSafely(Array.from(new Set(activeGigs.flatMap((g) => ownKitIds(g.id)))), organizationId, looseNeeds(looseByGig));
    addContainerUnits(allKitIds, needsData.ctx, assetsByKit, labels);

    // Per gig, the union of flattened asset IDs across all of its assigned kits.
    const assetsByGig = new Map<string, Set<string>>();
    const kitsByGig = new Map<string, { kit_id: string; kit_name: string }[]>();
    for (const k of ownKits) {
      const gigAssets = assetsByGig.get(k.gig_id) ?? new Set<string>();
      for (const assetId of assetsByKit.get(k.kit_id) ?? []) gigAssets.add(assetId);
      assetsByGig.set(k.gig_id, gigAssets);
      const gigKits = kitsByGig.get(k.gig_id) ?? [];
      gigKits.push({ kit_id: k.kit_id, kit_name: k.kit?.loose_for_gig_id ? looseKitLabel(activeGigs.find((g) => g.id === k.gig_id)?.title) : k.kit?.name });
      kitsByGig.set(k.gig_id, gigKits);
    }

    // The gig's kits that hold any of the shared assets, in the same shape the
    // single-gig check produces, so the banner can name the kits and assets.
    const kitsSharing = (gigId: string, shared: Set<string>) =>
      (kitsByGig.get(gigId) ?? [])
        .map((k) => ({
          ...k,
          shared_assets: [...(assetsByKit.get(k.kit_id) ?? [])]
            .filter((assetId) => shared.has(assetId))
            .map((assetId) => labels.get(assetId) ?? 'Unnamed item')
            .sort(),
        }))
        .filter((k) => k.shared_assets.length > 0);

    // Each gig's rows against every gig overlapping it (in any of their windows).
    const needsByGig = new Map(activeGigs.map((g) => [g.id, needsOf(ownKitIds(g.id), needsData)]));
    const rowsByGig = new Map(activeGigs.map((g) => {
      const mine = windowsByGig.get(g.id)!;
      const others = activeGigs.filter((o) => o.id !== g.id && bestClash(mine, windowsByGig.get(o.id)!)?.level === 'conflict')
        .flatMap((o) => windowsByGig.get(o.id)!.map((w) => windowNeeds(o, needsByGig.get(o.id)!, w)));
      return [g.id, rowsAcrossWindows(g, needsByGig.get(g.id)!, mine, others, needsData.counts)];
    }));
    const shortFor = (gigId: string, otherId: string) =>
      itemsShort(rowsByGig.get(gigId)!, needsByGig.get(gigId)!, otherId, activeGigs.find((g) => g.id === gigId)?.timezone);

    const conflicts: Conflict[] = [];

    for (let i = 0; i < activeGigs.length; i++) {
      const gigA = activeGigs[i];

      for (let j = i + 1; j < activeGigs.length; j++) {
        const gigB = activeGigs[j];
        const clash = bestClash(windowsByGig.get(gigA.id)!, windowsByGig.get(gigB.id)!);
        if (!clash || clash.level !== 'conflict') continue;
        // Each entry names its own gig's clashing window if that is Prep, and the other side's.
        const forA = batchFields(gigA, clash.current, clash.other);
        const forB = batchFields(gigB, clash.other, clash.current);

        const staffA = staffByGig.get(gigA.id) || [];
        const staffB_pre = staffByGig.get(gigB.id) || [];
        const partsA_pre = participantsByGig.get(gigA.id) || [];
        const partsB_pre = participantsByGig.get(gigB.id) || [];
        const assetsA = assetsByGig.get(gigA.id) ?? new Set<string>();
        const assetsB = assetsByGig.get(gigB.id) ?? new Set<string>();

        const staffAIds = new Set(staffA.map(s => s.user_id));
        const overlappingStaff = staffB_pre.filter(s => staffAIds.has(s.user_id));
        if (overlappingStaff.length > 0) {
          conflicts.push({
            level: 'conflict', type: 'staff',
            gig_id: gigB.id, gig_title: gigB.title,
            ...forB,
            details: { conflicting_staff: overlappingStaff, other_gig_id: gigA.id, other_gig_title: gigA.title }
          });
          conflicts.push({
            level: 'conflict', type: 'staff',
            gig_id: gigA.id, gig_title: gigA.title,
            ...forA,
            details: { conflicting_staff: overlappingStaff, other_gig_id: gigB.id, other_gig_title: gigB.title }
          });
        }

        const orgIdsA = new Set(partsA_pre.map(p => p.org_id));
        const overlappingParts = partsB_pre.filter(p => orgIdsA.has(p.org_id));
        for (const p of overlappingParts) {
          conflicts.push({
            level: 'conflict', type: 'venue',
            gig_id: gigB.id, gig_title: gigB.title,
            ...forB,
            details: { venue_id: p.org_id, venue_name: p.name, role: p.role, other_gig_id: gigA.id, other_gig_title: gigA.title }
          });
          conflicts.push({
            level: 'conflict', type: 'venue',
            gig_id: gigA.id, gig_title: gigA.title,
            ...forA,
            details: { venue_id: p.org_id, venue_name: p.name, role: p.role, other_gig_id: gigB.id, other_gig_title: gigB.title }
          });
        }

        const overlappingAssetIds = [...assetsA].filter(id => assetsB.has(id));
        const shortA = shortFor(gigA.id, gigB.id);
        const shortB = shortFor(gigB.id, gigA.id);
        // Each side gets an entry only for its own shortage, or the units both book.
        const shared = new Set(overlappingAssetIds);
        // Records only: a shared container is named in conflicting_kits.
        const sharedRecordIds = overlappingAssetIds.filter((id) => !id.startsWith(CONTAINER_KEY));
        if (overlappingAssetIds.length > 0 || shortB.length > 0) {
          conflicts.push({
            level: 'conflict', type: 'equipment',
            gig_id: gigB.id, gig_title: gigB.title,
            ...forB,
            details: { conflicting_asset_ids: sharedRecordIds, conflicting_kits: kitsSharing(gigB.id, shared), items_short: shortB, other_gig_id: gigA.id, other_gig_title: gigA.title }
          });
        }
        if (overlappingAssetIds.length > 0 || shortA.length > 0) {
          conflicts.push({
            level: 'conflict', type: 'equipment',
            gig_id: gigA.id, gig_title: gigA.title,
            ...forA,
            details: { conflicting_asset_ids: sharedRecordIds, conflicting_kits: kitsSharing(gigA.id, shared), items_short: shortA, other_gig_id: gigB.id, other_gig_title: gigB.title }
          });
        }
      }
    }

    const seen = new Set<string>();
    const deduped = conflicts.filter(c => {
      const key = `${c.type}:${c.gig_id}:${c.details.other_gig_id || ''}:${c.details.venue_id || ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    return deduped;
  } catch (err: any) {
    console.error('Error in batch conflict detection:', err);
    return [];
  }
}
