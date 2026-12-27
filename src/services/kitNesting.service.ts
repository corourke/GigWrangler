import { getSupabase } from './base/dataAccess';
import { buildKitLinks, type KitLinks } from '../utils/kitNesting';

export interface KitNesting {
  /** Parent kit id -> the kits it directly includes. */
  links: KitLinks;
  /** Every kit's name in the organization, for naming the kits a kit pulls in. */
  names: ReadonlyMap<string, string>;
}

const NONE: KitNesting = { links: new Map(), names: new Map() };

/**
 * The organization's kit names and child-kit links, for showing nested kits on a gig (#494). A failed
 * read gives no nesting, so the page works as it did before.
 */
export async function getKitNesting(organizationId: string): Promise<KitNesting> {
  try {
    const supabase = getSupabase();
    const kits = await (supabase.from('kits') as any).select('id, name').eq('organization_id', organizationId).is('loose_for_gig_id', null);
    if (kits.error) throw kits.error;
    const ids: string[] = (kits.data ?? []).map((k: { id: string }) => k.id);
    if (ids.length === 0) return NONE;
    const rows = await (supabase.from('kit_components') as any).select('kit_id, child_kit_id').in('kit_id', ids).not('child_kit_id', 'is', null);
    if (rows.error) throw rows.error;
    return {
      links: buildKitLinks(rows.data ?? []),
      names: new Map((kits.data ?? []).map((k: { id: string; name: string }) => [k.id, k.name])),
    };
  } catch (err) {
    console.error('Error loading nested kits:', err);
    return NONE;
  }
}
