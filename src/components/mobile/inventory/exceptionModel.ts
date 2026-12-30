/** Unload exceptions (#598): the pure parts: what is still out under a line, which records problem pieces come from, and the steppers. */
import { RETURNED_STATUS, NOT_RETURNED_STATUS } from '../../../config/inventoryWorkflow';
import { inventoryTrackingService } from '../../../services/mobile/inventoryTracking.service';
import type { AnySlot, TrackingRecord } from './inventoryModel';

/** A record with pieces still out at the gig under a line. */
export interface ExceptionCandidate {
  id: string;
  /** What the person sees it as: the item's name, or "<item> (<tag>)" for a tagged unit. */
  label: string;
  /** Pieces its newest row under the kit says are still out. */
  out: number;
  isLot: boolean;
  /** The record's own size (a lot of 6), to tell records of one item apart. */
  size?: number;
  createdAt?: string | null;
}

/** How many of a line's pieces are in each state; Back home is what is not any of the other three. */
export interface Split { missing: number; maintenance: number; back: number }
export type Kind = 'missing' | 'maintenance' | 'left';
export type Allocation = Record<string, Record<Kind, number>>;

/**
 * The records that have pieces still out under a kit at this gig: each one's newest row under the kit is not a return and not
 * a Not Returned. One for a unit or lot line; every record of the item for an "any" line.
 */
export function outCandidates(
  packingList: { tracking?: TrackingRecord[] } | null | undefined,
  kitId: string,
  records: { id: string; quantity?: number | null; tag_number?: string | null; created_at?: string | null }[],
  name = '',
): ExceptionCandidate[] {
  const tracking = (packingList?.tracking || []) as TrackingRecord[];
  const out: ExceptionCandidate[] = [];
  for (const r of records) {
    const latest = inventoryTrackingService.getLatestTrackingRecord(tracking, kitId, r.id) as (TrackingRecord & { quantity?: number }) | null;
    if (!latest || latest.status === RETURNED_STATUS || latest.status === NOT_RETURNED_STATUS) continue;
    const size = Math.max(1, Number(r.quantity ?? 1) || 1);
    const isLot = size > 1;
    out.push({
      id: r.id,
      label: r.tag_number ? `${name || 'Unit'} (${r.tag_number})`.trim() : isLot ? name || 'Lot' : name || 'Unit',
      out: Math.max(1, Number(latest.quantity ?? 1) || 1),
      isLot,
      size,
      createdAt: r.created_at ?? null,
    });
  }
  return out;
}

const NONE = (): Record<Kind, number> => ({ missing: 0, maintenance: 0, left: 0 });
const byOldest = (a: ExceptionCandidate, b: ExceptionCandidate) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '') || a.id.localeCompare(b.id);

/**
 * Which records the problem pieces come from (a default the person can change): whole units first when the count fits them
 * (oldest first), so a lot is never split when a unit is what was meant; otherwise the record with the most still out, oldest
 * first on a tie. Missing is placed first, then maintenance, then those left at the gig, never beyond what a record has out.
 */
export function allocate(candidates: ExceptionCandidate[], totals: Record<Kind, number>): Allocation {
  const alloc: Allocation = Object.fromEntries(candidates.map((c) => [c.id, NONE()]));
  const room = new Map(candidates.map((c) => [c.id, c.out]));
  for (const kind of ['missing', 'maintenance', 'left'] as const) {
    let need = totals[kind];
    const open = () => candidates.filter((c) => (room.get(c.id) ?? 0) > 0);
    const units = open().filter((c) => !c.isLot && c.out === 1).sort(byOldest);
    const take = (c: ExceptionCandidate, n: number) => {
      const t = Math.min(n, room.get(c.id) ?? 0);
      alloc[c.id][kind] += t;
      room.set(c.id, (room.get(c.id) ?? 0) - t);
      need -= t;
    };
    if (need > 0 && need <= units.length) {
      for (const u of units) { if (need <= 0) break; take(u, 1); }
    } else {
      for (const c of open().sort((a, b) => (room.get(b.id) ?? 0) - (room.get(a.id) ?? 0) || byOldest(a, b))) {
        if (need <= 0) break;
        take(c, need);
      }
    }
  }
  return alloc;
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.floor(Number.isFinite(n) ? n : 0)));

/**
 * One stepper changed: the counts always add up to the pieces out. Missing and maintenance take from Back home first; Back home
 * can not be raised past what the others leave; what Back home does not cover is left at the gig.
 */
export function adjustSplit(split: Split, field: keyof Split, value: number, total: number): Split {
  const next: Split = { ...split };
  if (field === 'back') {
    next.back = clamp(value, 0, total - next.missing - next.maintenance);
    return next;
  }
  const other = field === 'missing' ? next.maintenance : next.missing;
  next[field] = clamp(value, 0, total - other);
  if (next.back + next.missing + next.maintenance > total) next.back = total - next.missing - next.maintenance;
  return next;
}

/** What to write for each record: its pieces out, how many are missing, to maintenance and left at the gig, and the rest back. */
export interface RecordPlan { id: string; out: number; missing: number; maintenance: number; left: number; back: number }

export function planRecords(candidates: ExceptionCandidate[], alloc: Allocation): RecordPlan[] {
  return candidates.map((c) => {
    const a = alloc[c.id] ?? NONE();
    return { id: c.id, out: c.out, missing: a.missing, maintenance: a.maintenance, left: a.left, back: c.out - a.missing - a.maintenance - a.left };
  });
}

/** What an "any" line shows once some of it was handled: pieces left at the gig and pieces flagged for maintenance. */
export function anySlotNotes(
  packingList: { tracking?: TrackingRecord[]; item_records?: Record<string, any[]> } | null | undefined,
  slot: AnySlot,
): { left: number; maintenance: number } {
  const tracking = (packingList?.tracking || []) as TrackingRecord[];
  let left = 0;
  let maintenance = 0;
  for (const r of packingList?.item_records?.[slot.item_id] || []) {
    const latest = inventoryTrackingService.getLatestTrackingRecord(tracking, slot.kit_id, r.id) as (TrackingRecord & { quantity?: number }) | null;
    if (latest?.status === NOT_RETURNED_STATUS) left += Math.max(1, Number(latest.quantity ?? 1) || 1);
    if (r.maintenance_pending) maintenance += Math.max(1, Number(r.maintenance_pending_quantity ?? r.quantity ?? 1) || 1);
  }
  return { left, maintenance };
}

/** "9 back · 1 missing · 1 to maintenance · 2 left at the gig": the parts that are not zero, Back home always. */
export function splitSummary(parts: { back: number; missing: number; maintenance: number; left: number }): string {
  return [
    `${parts.back} back`,
    parts.missing > 0 ? `${parts.missing} missing` : null,
    parts.maintenance > 0 ? `${parts.maintenance} to maintenance` : null,
    parts.left > 0 ? `${parts.left} left at the gig` : null,
  ].filter(Boolean).join(' · ');
}
