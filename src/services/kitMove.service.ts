import { getSupabase } from './base/dataAccess';
import { handleApiError } from '../utils/api-error-utils';

// Stage 3 ("Move to kit..." in the mobile kit editor): move one kit line to another kit. A destination that already
// holds the same lot or "N of any" line takes the quantities added (never more than a lot holds); a unit or a sub-kit
// can't be in a kit twice. A circular nesting is refused by the database (kit_components_prevent_cycle).

export type MovePreview =
  | { action: 'move' }
  | { action: 'merge'; existingQuantity: number; movedQuantity: number; mergedQuantity: number; capped: boolean }
  | { action: 'blocked'; reason: string };

interface Line { id: string; kit_id: string; asset_id: string | null; equipment_item_id: string | null; child_kit_id: string | null; quantity: number }
interface KitRow { id: string; organization_id: string; loose_for_gig_id: string | null }

async function plan(lineId: string, destKitId: string): Promise<{ preview: MovePreview; line: Line; existing: { id: string; quantity: number } | null; merged?: number }> {
  const supabase = getSupabase() as any;
  const lineRes = await supabase.from('kit_components').select('id, kit_id, asset_id, equipment_item_id, child_kit_id, quantity').eq('id', lineId).maybeSingle();
  if (lineRes.error) throw lineRes.error;
  const line = lineRes.data as Line | null;
  if (!line) throw new Error('That line wasn\'t found.');
  if (line.kit_id === destKitId) throw new Error('That line is already in this kit.');

  const [sourceRes, destRes] = await Promise.all([
    supabase.from('kits').select('id, organization_id, loose_for_gig_id').eq('id', line.kit_id).maybeSingle(),
    supabase.from('kits').select('id, organization_id, loose_for_gig_id').eq('id', destKitId).maybeSingle(),
  ]);
  if (sourceRes.error) throw sourceRes.error;
  if (destRes.error) throw destRes.error;
  const source = sourceRes.data as KitRow | null;
  const dest = destRes.data as KitRow | null;
  if (!dest) throw new Error('That kit wasn\'t found.');
  if (source?.loose_for_gig_id) throw new Error('A gig\'s loose items stay with that gig. Plan them from the gig.');
  if (dest.loose_for_gig_id) throw new Error('Choose a kit to move it to.');
  if (source && dest.organization_id !== source.organization_id) throw new Error('A line can only move to a kit of the same organization.');

  const targetColumn = line.asset_id ? 'asset_id' : line.equipment_item_id ? 'equipment_item_id' : 'child_kit_id';
  const targetId = (line as any)[targetColumn] as string;
  const existingRes = await supabase.from('kit_components').select('id, quantity').eq('kit_id', destKitId).eq(targetColumn, targetId).maybeSingle();
  if (existingRes.error) throw existingRes.error;
  const existing = existingRes.data as { id: string; quantity: number } | null;
  if (!existing) return { preview: { action: 'move' }, line, existing: null };

  if (targetColumn === 'child_kit_id') {
    return { preview: { action: 'blocked', reason: 'That kit is already in the destination.' }, line, existing };
  }
  let ceiling = Infinity;
  if (targetColumn === 'asset_id') {
    const assetRes = await supabase.from('assets').select('id, quantity').eq('id', line.asset_id).maybeSingle();
    if (assetRes.error) throw assetRes.error;
    const held = Math.max(1, Number(assetRes.data?.quantity ?? 1));
    if (held <= 1) return { preview: { action: 'blocked', reason: 'That unit is already in the destination kit.' }, line, existing };
    ceiling = held;
  }
  const sum = Number(existing.quantity) + Number(line.quantity);
  const merged = Math.min(sum, ceiling);
  return {
    preview: { action: 'merge', existingQuantity: Number(existing.quantity), movedQuantity: Number(line.quantity), mergedQuantity: merged, capped: merged < sum },
    line, existing, merged,
  };
}

/** What moving the line would do, for the preview before the person confirms. */
export async function previewMoveKitComponent(lineId: string, destKitId: string): Promise<MovePreview> {
  try {
    return (await plan(lineId, destKitId)).preview;
  } catch (err) {
    return handleApiError(err, 'check the move');
  }
}

/** Moves the line (or merges it into the destination's matching line). */
export async function moveKitComponent(lineId: string, destKitId: string): Promise<{ action: 'move' | 'merge' }> {
  try {
    const { preview, line, existing, merged } = await plan(lineId, destKitId);
    if (preview.action === 'blocked') throw new Error(preview.reason);
    const supabase = getSupabase() as any;
    if (preview.action === 'move') {
      const { error } = await supabase.from('kit_components').update({ kit_id: destKitId }).eq('id', lineId);
      if (error) throw error;
      return { action: 'move' };
    }
    const upd = await supabase.from('kit_components').update({ quantity: merged }).eq('id', existing!.id);
    if (upd.error) throw upd.error;
    const del = await supabase.from('kit_components').delete().eq('id', line.id);
    if (del.error) throw del.error;
    return { action: 'merge' };
  } catch (err) {
    return handleApiError(err, 'move the line');
  }
}
