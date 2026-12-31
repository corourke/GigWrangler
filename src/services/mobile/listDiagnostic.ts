import { inventoryTrackingService } from './inventoryTracking.service';
import type { ChangeView } from './offlineSync.service';
import { RETURNED_STATUS, SCANNING_MODES } from '../../config/inventoryWorkflow';

const short = (id: unknown) => (typeof id === 'string' && id ? id.slice(0, 8) : '-');

const age = (ms: number) => {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h` : `${Math.round(hours / 24)} days`;
};

const PACK_OUT = SCANNING_MODES.find((m) => m.id === 'pack-out')!.resultingStatus;
const UNLOAD = RETURNED_STATUS;

/**
 * Counts for the packing lists kept on this phone, to help find out why a total looks wrong: per gig, the total on each screen,
 * what each top-level kit adds, how the rows on the device split, and when the copy was last synced. Numbers and the first
 * characters of ids only: no names, notes or full ids, so it is safe to paste anywhere.
 */
/** How the kits' pieces differ from the total, in words by the sign of the difference. */
export function addUpNote(sum: number, total: number): string {
  if (sum === total) return '';
  return sum > total ? ` (${sum - total} counted more than once)` : ` (${total - sum} not in a kit count)`;
}

export function describeGigLists(lists: readonly any[], now: number, max = 10, changes?: readonly ChangeView[]): string[] {
  const out: string[] = [];
  const recent = [...lists].filter((l) => l && l.gig_id).sort((a, b) => (b.last_synced ?? 0) - (a.last_synced ?? 0)).slice(0, max);
  for (const list of recent) {
    try {
      out.push(...describeOne(list, now, changes));
    } catch {
      out.push(`gig ${short(list.gig_id)}: could not be counted`);
    }
  }
  return out;
}

function describeOne(list: any, now: number, changes?: readonly ChangeView[]): string[] {
  const kits: any[] = list.kits ?? [];
  const roots: string[] = list.top_level_kit_ids?.length ? list.top_level_kit_ids : kits.map((a) => a.kit?.id).filter(Boolean);
  const edges: any[] = list.hierarchy_edges ?? [];
  const rows: any[] = list.tracking ?? [];
  const lines = [`gig ${short(list.gig_id)}: ${list.last_synced ? `synced ${age(now - list.last_synced)} ago` : 'never synced'}`];
  const t = inventoryTrackingService;
  const packOut = t.getScanProgress(list, PACK_OUT).total;
  const unload = t.getScanProgress(list, UNLOAD).total;
  const perKit = roots.map((root) => {
    const assignment = kits.find((a) => a.kit_id === root || a.kit?.id === root);
    const kind = assignment?.kit?.is_container ? 'container' : edges.some((e) => e.parent_kit_id === root) ? 'group' : 'items';
    return {
      root, kind,
      lines: t.getCascadeTargets(list, root).length,
      pieces: t.getKitProgress(list, root, PACK_OUT).total,
      any: t.getAnySlots(list, root).reduce((sum, s) => sum + s.quantity, 0),
    };
  });
  const sum = perKit.reduce((n, k) => n + k.pieces, 0);
  lines.push(`  total: pack-out ${packOut}, unload ${unload}`);
  lines.push(`  kits add up to ${sum}${addUpNote(sum, packOut)}`);
  lines.push(`  kits on the list ${kits.length}, top level ${roots.length}, links ${edges.length}`);
  for (const k of perKit) lines.push(`  kit ${short(k.root)} ${k.kind}: lines ${k.lines}, pieces ${k.pieces}, any pieces ${k.any}`);
  const server = rows.filter((r) => r.id).length;
  // Rows the phone made that are already sent (marked) are the server's: not "local only".
  const sent = rows.filter((r) => !r.id && r.synced).length;
  const local = rows.length - server - sent;
  // From the outbox when it is given (it is always current); else from the marks on the device copy.
  const waiting = changes
    ? changes.filter((c) => c.state === 'waiting' && c.item.type === 'INVENTORY_SCAN' && c.item.payload?.gig_id === list.gig_id).length
    : rows.filter((r) => r.pending).length;
  lines.push(`  rows: ${rows.length} (${server} from the server, ${local} local only, ${waiting} waiting to send${sent ? `, ${sent} sent` : ''}), held ${(list.unsent ?? []).length}`);
  lines.push(`  extras ${t.getExtras(list).length}, loose items ${t.getLoose(list).length}`);
  return lines;
}
