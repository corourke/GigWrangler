import { handleApiError } from '../utils/api-error-utils';
import { getCurrentUser, getSupabase, getRecord, deleteOne } from './base/dataAccess';
import { computeFieldChanges } from '../utils/fieldChanges';
import { sanitizeLikeInput } from '../utils/validation-utils';
import type { DbAsset, DbInventoryTracking, ActivityLogEntry } from '../utils/supabase/types';
import { ITEM_EMBED, withItemFields } from '../utils/equipmentItems';
import { getEntityActivity } from './activityLog.service';
import { writeActivity, actorNameOf } from './writeActivity';

// A record's own fields. Name, category, type and insurance class are its item's (#529), logged with the item.
const ASSET_TRACKED_FIELDS = [
  'serial_number',
  'description', 'vendor', 'item_price', 'item_cost', 'replacement_value',
  'acquisition_date', 'retired_on', 'tag_number',
] as const;

/**
 * A unit or lot has no category, name, type or insurance class of its own (#529): they are its item's, and the
 * table has no such columns, so a write that names one is refused. Whatever a caller hands in (a form's whole
 * state, a spread record, a read-back with the item embedded) is cleaned here, so none can reach the table.
 */
const NOT_RECORD_COLUMNS = ['category', 'manufacturer_model', 'type', 'insurance_class', 'item_notes', 'item'] as const;
function recordColumnsOnly<T extends Record<string, any>>(row: T): T {
  const out: Record<string, any> = { ...row };
  for (const k of NOT_RECORD_COLUMNS) delete out[k];
  return out as T;
}

/** What the activity log names a record by: its item's name and category (the record has neither of its own, #529). */
async function itemLabels(supabase: any, itemIds: (string | null | undefined)[]): Promise<Map<string, { model: string; category: string }>> {
  const ids = [...new Set(itemIds.filter((id): id is string => !!id))];
  const out = new Map<string, { model: string; category: string }>();
  if (ids.length === 0) return out;
  try {
    const { data } = await (supabase.from('equipment_items') as any).select('id, manufacturer_model, category').in('id', ids);
    for (const i of (data ?? []) as { id: string; manufacturer_model: string | null; category: string | null }[]) {
      out.set(i.id, { model: i.manufacturer_model ?? '', category: i.category ?? '' });
    }
  } catch (e) { console.error('Could not read the item for the activity log:', e); }
  return out;
}

/**
 * Fetch assets for an organization
 */
export async function getAssets(organizationId: string, filters?: {
  category?: string;
  insurance_added?: boolean;
  purchase_id?: string;
  search?: string;
}) {
  const supabase = getSupabase();
  try {
    // A category filter reads the item's category (#529), so the item must be there.
    const embed = filters?.category ? ITEM_EMBED.replace('equipment_items(', 'equipment_items!inner(') : ITEM_EMBED;
    let query = (supabase.from('assets') as any)
      .select(`*, ${embed}`)
      .eq('organization_id', organizationId);

    if (filters?.category) {
      query = query.eq('item.category', filters.category);
    }

    if (filters?.insurance_added !== undefined) {
      query = query.eq('insurance_policy_added', filters.insurance_added);
    }

    if (filters?.purchase_id) {
      query = query.eq('purchase_id', filters.purchase_id);
    }

    if (filters?.search) {
      const s = sanitizeLikeInput(filters.search);
      // The name and notes are the item's: find the items first, then the records of those items or with that serial number.
      const { data: matched, error: matchError } = await (supabase.from('equipment_items') as any)
        .select('id')
        .eq('organization_id', organizationId)
        .or(`manufacturer_model.ilike.%${s}%,description.ilike.%${s}%`);
      if (matchError) throw matchError;
      const itemIds = ((matched ?? []) as { id: string }[]).map((i) => i.id);
      query = query.or(`serial_number.ilike.%${s}%${itemIds.length ? `,equipment_item_id.in.(${itemIds.join(',')})` : ''}`);
    }

    const { data, error } = await query;
    if (error) throw error;
    return ((data || []) as any[])
      .map(withItemFields)
      .sort((a, b) => String(a.manufacturer_model ?? '').localeCompare(String(b.manufacturer_model ?? '')));
  } catch (err) {
    return handleApiError(err, 'fetch assets');
  }
}

/**
 * Get distinct values for a field in assets
 */
export async function getDistinctAssetValues(
  organizationId: string,
  field: 'category' | 'type' | 'vendor',
  filterByCategory?: string
): Promise<string[]> {
  const supabase = getSupabase();
  try {
    // Category and type are the item's (#529); the vendor is the record's.
    let query = (supabase.from(field === 'vendor' ? 'assets' : 'equipment_items') as any)
      .select(field)
      .eq('organization_id', organizationId)
      .not(field, 'is', null);

    // Types are suggested per category ("Cable, XLR" only under Audio).
    if (filterByCategory && field === 'type') {
      query = query.eq('category', filterByCategory);
    }

    const { data, error } = await query;
    if (error) throw error;

    const uniqueValues: string[] = (Array.from(
      new Set(
        (data || [])
          .map((item: any) => item[field] as string)
          .filter((value: string) => !!value && value.trim() !== '')
      )
    ) as string[]).sort();

    return uniqueValues;
  } catch (err) {
    return handleApiError(err, `fetch distinct ${field} values`);
  }
}

/**
 * Fetch a single asset
 */
export async function getAsset(assetId: string) {
  const row = (await getRecord<Record<string, any>>('assets', assetId, {
    select: `*, ${ITEM_EMBED}`, mode: 'single', context: 'fetch asset',
  })) as Record<string, any>;
  return withItemFields(row);
}

/**
 * Whether an equipment record is depreciated (#125): its purchase line has tax
 * treatment depreciate. Returns that line's date (or its invoice's), or null.
 * Null too when the user can't read purchases. The line is the record's own
 * (`purchase_line_id`, #183), or one that still names it in `asset_id`.
 */
export async function getAssetDepreciatedDate(assetId: string): Promise<string | null> {
  const supabase = getSupabase();
  try {
    const { data: asset } = await (supabase.from('assets') as any)
      .select('purchase_line_id')
      .eq('id', assetId)
      .maybeSingle();
    const lineId: string | null = asset?.purchase_line_id ?? null;
    const { data, error } = await (supabase.from('purchases') as any)
      .select('purchase_date, parent:parent_id(purchase_date)')
      .or(lineId ? `id.eq.${lineId},asset_id.eq.${assetId}` : `asset_id.eq.${assetId}`)
      .eq('tax_treatment', 'depreciate')
      .limit(1);
    if (error) throw error;
    const row = (data ?? [])[0];
    return row ? (row.purchase_date ?? row.parent?.purchase_date ?? '1900-01-01') : null;
  } catch (err) {
    console.error('Error checking depreciation:', err);
    return null;
  }
}

/**
 * Fetch change history for an asset from the unified activity_log
 */
export async function getAssetHistory(assetId: string): Promise<ActivityLogEntry[]> {
  return getEntityActivity('asset', assetId);
}

/**
 * @deprecated use getAssetHistory instead
 */
export const getAssetStatusHistory = getAssetHistory;

/**
 * Fetch inventory tracking records for an asset, with scanner name and gig/kit info joined
 */
export async function getAssetInventoryTracking(assetId: string): Promise<DbInventoryTracking[]> {
  const supabase = getSupabase();
  try {
    const { data, error } = await (supabase.from('inventory_tracking') as any)
      .select('*, gig:gig_id(title), kit:kit_id(name)')
      .eq('asset_id', assetId)
      .order('scanned_at', { ascending: false });

    if (error) throw error;

    const rows = data || [];
    const scannerIds = Array.from(new Set(rows.map((r: any) => r.scanned_by).filter(Boolean)));

    let userMap = new Map<string, { first_name: string; last_name: string }>();
    if (scannerIds.length > 0) {
      const { data: users } = await (supabase.from('users') as any)
        .select('id, first_name, last_name')
        .in('id', scannerIds);
      userMap = new Map((users || []).map((u: any) => [u.id, u]));
    }

    return rows.map((r: any) => ({
      ...r,
      scanned_by_user: r.scanned_by ? (userMap.get(r.scanned_by) ?? null) : null,
    })) as DbInventoryTracking[];
  } catch (err) {
    return handleApiError(err, 'fetch asset inventory tracking');
  }
}

/**
 * Create a new asset
 */
/**
 * Several units (or a lot) saved together (#183): one insert, so they all save or
 * none do. Each gets a "created" entry in its history. Returns the saved records.
 */
export async function createAssets(rows: Partial<DbAsset>[]): Promise<DbAsset[]> {
  if (rows.length === 0) return [];
  try {
    const user = await getCurrentUser();
    const supabase = getSupabase();
    const { data, error } = await (supabase.from('assets') as any)
      .insert(rows.map((r) => ({ ...recordColumnsOnly(r), created_by: user.id, updated_by: user.id })))
      .select();
    if (error) throw error;
    const saved = (data ?? []) as DbAsset[];

    try {
      const actorDisplayName = actorNameOf(user);
      const { data: orgRow } = await (supabase.from('organizations') as any).select('name').eq('id', saved[0]?.organization_id).single();
      const labels = await itemLabels(supabase, saved.map((a) => a.equipment_item_id));
      for (const a of saved) {
        const label = labels.get(a.equipment_item_id ?? '');
        await writeActivity({
          organization_id: a.organization_id,
          event_type: 'asset.created',
          entity_type: 'asset',
          entity_id: a.id,
          gig_id: null,
          actor_display_name: actorDisplayName,
          actor_org_name: (orgRow as any)?.name ?? '',
          context: { asset_model: label?.model ?? '', category: label?.category ?? '' },
        });
      }
    } catch (e) {
      console.error('Activity log failed:', e);
    }
    return saved;
  } catch (err) {
    return handleApiError(err, 'create equipment');
  }
}

export async function createAsset(assetData: Partial<DbAsset> & { cost?: number }) {
  try {
    const user = await getCurrentUser();
    const supabase = getSupabase();

    // Handle legacy 'cost' field mapping
    const finalData = recordColumnsOnly({ ...assetData });
    if (finalData.cost !== undefined && finalData.item_cost === undefined) {
      finalData.item_cost = finalData.cost;
      delete finalData.cost;
    }

    const { data, error } = await (supabase.from('assets') as any)
      .insert({
        ...finalData,
        created_by: user.id,
        updated_by: user.id,
      })
      .select()
      .single();

    if (error) throw error;

    try {
      const actorDisplayName = actorNameOf(user);
      const { data: orgRow } = await (supabase.from('organizations') as any).select('name').eq('id', data.organization_id).single();
      const actorOrgName = (orgRow as any)?.name ?? '';
      const label = (await itemLabels(supabase, [data.equipment_item_id])).get(data.equipment_item_id ?? '');

      await writeActivity({
        organization_id: data.organization_id,
        event_type: 'asset.created',
        entity_type: 'asset',
        entity_id: data.id,
        gig_id: null,
        actor_display_name: actorDisplayName,
        actor_org_name: actorOrgName,
        context: { asset_model: label?.model ?? '', category: label?.category ?? '' },
      });
    } catch (e) {
      console.error('Activity log failed:', e);
    }

    return data;
  } catch (err) {
    return handleApiError(err, 'create asset');
  }
}

/**
 * Update an existing asset
 */
export async function updateAsset(assetId: string, assetData: Partial<DbAsset> & { cost?: number }) {
  try {
    const user = await getCurrentUser();
    const supabase = getSupabase();

    // 1. Pre-fetch for diffing and actor info
    const { data: fetchedRow } = await (supabase.from('assets') as any)
      .select(`*, organization:organizations(name), ${ITEM_EMBED}`)
      .eq('id', assetId)
      .single();
    
    if (!fetchedRow) throw new Error('Asset not found');
    // Name and category are the item's; withItemFields reads them back as the record used to carry them.
    const assetRow = withItemFields(fetchedRow);

    const actorDisplayName = actorNameOf(user);
    const actorOrgName = (assetRow as any).organization?.name ?? '';
    const organizationId = assetRow.organization_id;

    // Only a real change: status changes take Staff or above, other edits don't (#185 PR 2).
    if (assetData.status && assetData.status !== assetRow.status) {
      const { error: rpcError } = await supabase.rpc('update_asset_status', {
        p_asset_id: assetId,
        p_status: assetData.status
      });
      if (rpcError) throw rpcError;
      if (assetRow.status !== assetData.status) {
        try {
          await writeActivity({
            organization_id: organizationId,
            event_type: 'asset.status_changed',
            entity_type: 'asset',
            entity_id: assetId,
            gig_id: null,
            actor_display_name: actorDisplayName,
            actor_org_name: actorOrgName,
            context: { asset_model: assetRow.manufacturer_model ?? '', category: assetRow.category ?? '', from_status: assetRow.status, to_status: assetData.status },
          });
        } catch (e) { console.error('Activity log failed:', e); }
      }
    }

    // Handle legacy 'cost' field mapping
    const finalData = recordColumnsOnly({ ...assetData });
    if (finalData.cost !== undefined && finalData.item_cost === undefined) {
      finalData.item_cost = finalData.cost;
      delete finalData.cost;
    }

    // If there are other fields to update besides status
    const updatePayload = { ...finalData };
    delete updatePayload.status; // Already handled by RPC if present

    if (Object.keys(updatePayload).length > 0) {
      const { data, error } = await (supabase.from('assets') as any)
        .update({
          ...updatePayload,
          updated_by: user.id,
          updated_at: new Date().toISOString(),
        })
        .eq('id', assetId)
        .select()
        .single();

      if (error) throw error;

      // What the save changed: the record as saved before vs as saved now (#20).
      const field_changes = computeFieldChanges(assetRow, data ?? {}, ASSET_TRACKED_FIELDS);
      if (field_changes.length > 0) {
        try {
          await writeActivity({
            organization_id: organizationId,
            event_type: 'asset.updated',
            entity_type: 'asset',
            entity_id: assetId,
            gig_id: null,
            actor_display_name: actorDisplayName,
            actor_org_name: actorOrgName,
            context: { asset_model: assetRow.manufacturer_model ?? '', category: assetRow.category ?? '', field_changes },
          });
        } catch (e) { console.error('Activity log failed:', e); }
      }

      return data;
    }

    // If only status was updated, fetch the latest asset to return
    return getAsset(assetId);
  } catch (err) {
    return handleApiError(err, 'update asset');
  }
}

/**
 * Delete an asset
 */
export async function deleteAsset(assetId: string) {
  // deleteOne confirms a row was removed — RLS denies silently (0 rows, no error)
  await deleteOne('assets', assetId, {
    context: 'delete asset',
    notFound: 'Asset not found, or you do not have permission to delete it.',
  });
  return { success: true };
}

/**
 * Duplicate an existing asset
 */
export async function duplicateAsset(assetId: string) {
  try {
    const user = await getCurrentUser();
    const supabase = getSupabase();

    const original = await getAsset(assetId);
    if (!original) throw new Error('Original asset not found');

    const {
      id,
      created_at,
      updated_at,
      created_by,
      updated_by,
      // The copy wasn't on the original's invoice (#131).
      purchase_id: _purchaseId,
      purchase_line_id: _purchaseLineId,
      // Nor depreciated, so it has no recovery period (#125).
      recovery_period: _recoveryPeriod,
      // Its category, name, type and insurance class are its item's (#529); its own notes (description) are kept.
      category: _category,
      manufacturer_model: _manufacturerModel,
      type: _type,
      insurance_class: _insuranceClass,
      // Nor in maintenance or flagged for it: that's the original's (#186).
      maintenance_notes: _maintenanceNotes,
      maintenance_location: _maintenanceLocation,
      maintenance_expected_back: _maintenanceExpectedBack,
      maintenance_since: _maintenanceSince,
      maintenance_by: _maintenanceBy,
      maintenance_from: _maintenanceFrom,
      status_before_maintenance: _statusBeforeMaintenance,
      maintenance_pending: _maintenancePending,
      maintenance_pending_gig_id: _maintenancePendingGigId,
      maintenance_pending_quantity: _maintenancePendingQuantity,
      // The item's notes are the item's; the copy keeps the record's own `description`.
      item_notes: _itemNotes,
      ...assetData
    } = original as any;

    const { data, error } = await (supabase.from('assets') as any)
      .insert({
        ...assetData,
        created_by: user.id,
        updated_by: user.id,
      })
      .select()
      .single();

    if (error) throw error;

    try {
      const actorDisplayName = actorNameOf(user);
      const { data: orgRow } = await (supabase.from('organizations') as any).select('name').eq('id', data.organization_id).single();
      const actorOrgName = (orgRow as any)?.name ?? '';

      await writeActivity({
        organization_id: data.organization_id,
        event_type: 'asset.created',
        entity_type: 'asset',
        entity_id: data.id,
        gig_id: null,
        actor_display_name: actorDisplayName,
        actor_org_name: actorOrgName,
        context: { asset_model: original.manufacturer_model ?? '', category: original.category ?? '' },
      });
    } catch (e) {
      console.error('Activity log failed:', e);
    }

    return data;
  } catch (err) {
    return handleApiError(err, 'duplicate asset');
  }
}

/**
 * History for equipment saved by a database function rather than updateAsset (a purchase
 * save, B6): the fields that changed, and a status change.
 */
export async function logAssetSaved(before: Record<string, any>, after: Record<string, any>): Promise<void> {
  const field_changes = computeFieldChanges(before, after, ASSET_TRACKED_FIELDS);
  if (field_changes.length === 0) return;
  try {
    const user = await getCurrentUser();
    const { data: org } = await (getSupabase().from('organizations') as any).select('name').eq('id', after.organization_id).maybeSingle();
    const label = (await itemLabels(getSupabase(), [before.equipment_item_id ?? after.equipment_item_id])).get(before.equipment_item_id ?? after.equipment_item_id ?? '');
    await writeActivity({
      organization_id: after.organization_id,
      event_type: 'asset.updated',
      entity_type: 'asset',
      entity_id: after.id,
      gig_id: null,
      actor_display_name: actorNameOf(user),
      actor_org_name: (org as any)?.name ?? '',
      context: { asset_model: label?.model ?? '', category: label?.category ?? '', field_changes },
    });
  } catch (e) { console.error('Activity log failed:', e); }
}
export async function logAssetStatusChanged(change: { asset_id: string; organization_id: string; from: string | null; to: string; asset_model?: string | null; category?: string | null }): Promise<void> {
  try {
    const user = await getCurrentUser();
    const { data: org } = await (getSupabase().from('organizations') as any).select('name').eq('id', change.organization_id).maybeSingle();
    await writeActivity({
      organization_id: change.organization_id,
      event_type: 'asset.status_changed',
      entity_type: 'asset',
      entity_id: change.asset_id,
      gig_id: null,
      actor_display_name: actorNameOf(user),
      actor_org_name: (org as any)?.name ?? '',
      context: { asset_model: change.asset_model ?? '', category: change.category ?? '', from_status: change.from, to_status: change.to },
    });
  } catch (e) { console.error('Activity log failed:', e); }
}
