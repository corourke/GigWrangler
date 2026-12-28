import { idbStore } from '../../utils/idb/store';
import { offlineSyncService } from './offlineSync.service';

// Stage 3: changing a gig's plan from the phone (planned kits, and the gig's loose items). Each change is on the device's copy
// of the packing list at once and queued for the server under the gig's group, so the changes are sent in order and are safe to
// send twice (see the GIG_* handlers in offlineSync.service).

const groupOf = (gigId: string) => `gig:${gigId}`;

const syncIfOnline = async () => {
  try {
    if (navigator.onLine) await offlineSyncService.processOutbox();
  } catch (error) {
    console.warn('Background sync failed, will retry later', error);
  }
};

const isLooseAssignment = (a: any) => !!a?.kit?.loose_for_gig_id;

/** A record as the packing list shows it (name, tag, size). */
interface LineRecord {
  id: string;
  manufacturer_model?: string | null;
  item_name?: string | null;
  tag_number?: string | null;
  serial_number?: string | null;
  quantity?: number | null;
  equipment_item_id?: string | null;
}

export const gigPlanService = {
  /** Plan a saved kit for the gig. False, and nothing queued, if it is already on the gig. */
  async addPlannedKit(params: { gigId: string; organizationId: string; userId: string; kit: { id: string; name: string; tag_number: string | null; is_container: boolean } }): Promise<boolean> {
    const { gigId, organizationId, userId, kit } = params;
    const list = await idbStore.getPackingList(gigId);
    if ((list?.kits || []).some((a: any) => (a.kit_id ?? a.kit?.id) === kit.id)) return false;
    if (list) {
      const entry = {
        // Its contents come with the next fetch, once the add has synced.
        kit_id: kit.id, notes: null, added_at_pack_out: false, assigned_by: userId, contents_pending: true,
        kit: { ...kit, assets: [], direct_assets: [], any_lines: [] },
      };
      // Before the gig's loose items, which come last.
      const at = (list.kits || []).findIndex(isLooseAssignment);
      const kits = [...(list.kits || [])];
      kits.splice(at < 0 ? kits.length : at, 0, entry);
      const ids: string[] = [...(list.top_level_kit_ids || [])];
      const looseId = at < 0 ? null : kits[at + 1]?.kit_id;
      const idAt = looseId ? ids.indexOf(looseId) : -1;
      ids.splice(idAt < 0 ? ids.length : idAt, 0, kit.id);
      await idbStore.putPackingList(gigId, { ...list, kits, top_level_kit_ids: ids });
    }
    await offlineSyncService.queueTrackingUpdate(
      { organization_id: organizationId, gig_id: gigId, kit_id: kit.id, assigned_by: userId }, 'GIG_KIT_PLAN_ADD', { group: groupOf(gigId) });
    await syncIfOnline();
    return true;
  },

  /**
   * Take a planned kit off the gig. With `clearTracking` its check-off rows for the gig go too (the person was told they would).
   * The gig's own loose-items kit is never removed this way: false, and nothing queued.
   */
  async removePlannedKit(params: { gigId: string; organizationId: string; kitId: string; clearTracking: boolean }): Promise<boolean> {
    const { gigId, organizationId, kitId, clearTracking } = params;
    const list = await idbStore.getPackingList(gigId);
    if ((list?.kits || []).some((a: any) => (a.kit_id ?? a.kit?.id) === kitId && isLooseAssignment(a))) return false;
    if (list) {
      await idbStore.putPackingList(gigId, {
        ...list,
        top_level_kit_ids: (list.top_level_kit_ids || []).filter((id: string) => id !== kitId),
        kits: (list.kits || []).filter((a: any) => (a.kit_id ?? a.kit?.id) !== kitId),
        tracking: clearTracking ? (list.tracking || []).filter((r: any) => !(r.gig_id === gigId && r.kit_id === kitId)) : list.tracking,
      });
    }
    await offlineSyncService.queueTrackingUpdate(
      { organization_id: organizationId, gig_id: gigId, kit_id: kitId, clear_tracking: clearTracking }, 'GIG_KIT_PLAN_REMOVE', { group: groupOf(gigId) });
    await syncIfOnline();
    return true;
  },

  /**
   * Put a unit or lot ("record"), or N of an item ("item"), on the gig's loose items, at this quantity (it is set, not added).
   * Returns the line's id: made here, so what is on screen is the row after it syncs. Pass it back to change the line.
   */
  async setLooseLine(params: {
    gigId: string; organizationId: string; quantity: number; lineId?: string;
    record?: LineRecord; item?: { id: string; manufacturer_model?: string | null };
  }): Promise<string> {
    const { gigId, organizationId, quantity, record, item } = params;
    if (!record && !item) throw new Error('Choose a unit, lot or item to add');
    if (!Number.isInteger(quantity) || quantity < 1) throw new Error('The quantity must be a whole number of at least 1');
    const lineId = params.lineId ?? crypto.randomUUID();

    // On the device's list at once, if the gig's loose items are already on it. If not, there is nothing to check off until it exists.
    const list = await idbStore.getPackingList(gigId);
    const at = (list?.kits || []).findIndex(isLooseAssignment);
    if (list && at >= 0) {
      const kits = [...list.kits];
      const kit = { ...kits[at].kit };
      if (record) {
        const asset = {
          id: record.id, manufacturer_model: record.manufacturer_model ?? record.item_name ?? null, tag_number: record.tag_number ?? null,
          serial_number: record.serial_number ?? null, quantity: record.quantity ?? 1, equipment_item_id: record.equipment_item_id ?? null,
        };
        const line = { asset_id: record.id, quantity, line_id: lineId, asset };
        const upsert = (lines: any[] = []) => (lines.some((l) => l.line_id === lineId || l.asset_id === record.id)
          ? lines.map((l) => (l.line_id === lineId || l.asset_id === record.id ? line : l)) : [...lines, line]);
        kit.direct_assets = upsert(kit.direct_assets);
        kit.assets = upsert(kit.assets);
      } else if (item) {
        const line = { item_id: item.id, item_name: item.manufacturer_model ?? 'Item', quantity, line_id: lineId };
        const lines: any[] = kit.any_lines ?? [];
        kit.any_lines = lines.some((l) => l.line_id === lineId || l.item_id === item.id)
          ? lines.map((l) => (l.line_id === lineId || l.item_id === item.id ? line : l)) : [...lines, line];
      }
      kits[at] = { ...kits[at], kit };
      await idbStore.putPackingList(gigId, { ...list, kits });
    }

    await offlineSyncService.queueTrackingUpdate(
      { organization_id: organizationId, gig_id: gigId, line_id: lineId, ...(record ? { asset_id: record.id } : { equipment_item_id: item!.id }), quantity },
      'GIG_LOOSE_LINE_SET', { group: groupOf(gigId) });
    await syncIfOnline();
    return lineId;
  },

  /** Take a line off the gig's loose items. */
  async removeLooseLine(params: { gigId: string; organizationId: string; lineId: string }): Promise<void> {
    const { gigId, organizationId, lineId } = params;
    if (!lineId) throw new Error('Choose the line to remove');
    const list = await idbStore.getPackingList(gigId);
    const at = (list?.kits || []).findIndex(isLooseAssignment);
    if (list && at >= 0) {
      const kits = [...list.kits];
      const without = (lines: any[] = []) => lines.filter((l) => l.line_id !== lineId);
      const kit = { ...kits[at].kit, direct_assets: without(kits[at].kit.direct_assets), assets: without(kits[at].kit.assets), any_lines: without(kits[at].kit.any_lines) };
      kits[at] = { ...kits[at], kit };
      await idbStore.putPackingList(gigId, { ...list, kits });
    }
    await offlineSyncService.queueTrackingUpdate(
      { organization_id: organizationId, gig_id: gigId, line_id: lineId }, 'GIG_LOOSE_LINE_REMOVE', { group: groupOf(gigId) });
    await syncIfOnline();
  },

  /** The gig's changes still queued, failed ones marked (for the Edit List to show as waiting or couldn't sync). */
  pendingChanges(gigId: string) {
    return offlineSyncService.listChanges(groupOf(gigId));
  },
};
