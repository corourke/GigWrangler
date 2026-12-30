import type { EquipmentLine, LocationItem } from '../services/inventoryManagement.service';

/** A Locations line as a line to set the status and location of (E2). */
export function toEquipmentLine(item: LocationItem): EquipmentLine {
  return {
    gig_id: item.gig_id, gig_title: item.gig_title ?? null, kit_id: item.kit_id || null, kit_name: item.kit_name ?? null,
    is_container: item.is_container, asset_id: item.asset_id ?? null, name: item.asset_name ?? item.kit_name ?? 'Item',
    tag_number: item.tag_number ?? null, quantity: Math.max(1, Number(item.quantity ?? 1) || 1), lot_of: item.lot_of ?? null,
    status: item.status, location: item.location ?? null,
  };
}
