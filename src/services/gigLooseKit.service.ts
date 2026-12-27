import { getSupabase } from './base/dataAccess';
import { handleApiError } from '../utils/api-error-utils';

// Stage 3: a gig's hidden kit of loose items, Quick Add, and the check the kit editor makes before restructuring.

/** The organization's hidden kit for the gig, made if it isn't there (safe to call twice). Admins and Managers of an active participant. */
export async function ensureGigLooseKit(gigId: string, organizationId: string): Promise<string> {
  try {
    const { data, error } = await (getSupabase() as any).rpc('ensure_gig_loose_kit', { p_gig: gigId, p_org: organizationId });
    if (error) throw error;
    return data as string;
  } catch (err) {
    return handleApiError(err, 'plan loose items for the gig');
  }
}

export interface QuickAddResult {
  itemId: string;
  assetId: string;
  /** The name and category already matched an item of the organization, which the new lot was added under. */
  reusedItem: boolean;
}

/**
 * Quick Add: a name, a category and a quantity make (or reuse) the item and one lot of that quantity, flagged
 * until it is costed. Online only: one database call, so it either all happens or none of it does.
 */
export async function quickAddEquipmentItem(params: {
  organizationId: string;
  name: string;
  category: string;
  quantity: number;
}): Promise<QuickAddResult> {
  const name = params.name.replace(/\s+/g, ' ').trim();
  const category = params.category.trim();
  if (!name) throw new Error('Give the equipment a name');
  if (!category) throw new Error('Choose a category');
  if (!Number.isInteger(params.quantity) || params.quantity < 1) throw new Error('The quantity must be a whole number of at least 1');
  try {
    const { data, error } = await (getSupabase() as any).rpc('quick_add_equipment', {
      p_org: params.organizationId, p_name: name, p_category: category, p_quantity: params.quantity,
    });
    if (error) throw error;
    const r = data as { item_id: string; asset_id: string; reused: boolean };
    return { itemId: r.item_id, assetId: r.asset_id, reusedItem: !!r.reused };
  } catch (err) {
    return handleApiError(err, 'add the equipment');
  }
}

/**
 * Whether the kit already has scan rows on the gig (packing has started). Restructuring it then (moving a line, nesting,
 * swapping the kit for a copy, deleting it) leaves those rows behind, so the editor warns first.
 */
export async function kitHasTrackingOnGig(kitId: string, gigId: string): Promise<boolean> {
  try {
    const { data, error } = await (getSupabase().from('inventory_tracking') as any)
      .select('id').eq('kit_id', kitId).eq('gig_id', gigId).limit(1);
    if (error) throw error;
    return (data ?? []).length > 0;
  } catch (err) {
    return handleApiError(err, 'check the gig\'s packing');
  }
}
