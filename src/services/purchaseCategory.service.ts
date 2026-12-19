/**
 * Category lists (#125, 10-06). Each organization has its own expense
 * categories (each filed on a Schedule C line) and equipment categories.
 * The first time an organization needs a list, the database copies the
 * starter set into it (`ensure_org_categories`). The starter sets themselves
 * (organization_id NULL) are seen and edited only by platform moderators.
 * See docs/technical/financials.md §6.
 */
import { getCurrentUser, getSupabase } from './base/dataAccess';
import { EXPENSE_HEADINGS, tidyAssetCategory } from '../utils/purchaseCategories';
import { getDistinctAssetValues } from './asset.service';
import { asRecoveryPeriod, type CategoryPeriods } from '../utils/recoveryPeriod';

export type CategoryKind = 'expense' | 'equipment';

export interface ExpenseCategory {
  id?: string;
  name: string;
  schedule_c_line: string | null;
  sort_order?: number;
  active?: boolean;
}

export interface EquipmentCategory {
  id?: string;
  name: string;
  sort_order?: number;
  active?: boolean;
}

export interface CategoryRow {
  id: string;
  organization_id: string | null;
  name: string;
  schedule_c_line?: string | null;
  /** Equipment categories: the recovery period depreciated equipment in it gets (#125); null = ask. */
  default_recovery_period?: number | null;
  sort_order: number;
  active: boolean;
}

export interface ScheduleCLine {
  code: string;
  label: string;
}

const TABLE: Record<CategoryKind, 'expense_categories' | 'equipment_categories'> = { expense: 'expense_categories', equipment: 'equipment_categories' };

/** Copy the starter sets into the organization if it has no lists yet. */
export async function ensureOrgCategories(organizationId: string): Promise<void> {
  await getCurrentUser();
  const supabase = getSupabase();
  const { error } = await supabase.rpc('ensure_org_categories' as any, { p_org: organizationId } as any);
  if (error) throw error;
}

/** The organization's active expense categories. Falls back to the built-in headings if the list can't load. */
export async function getExpenseCategories(organizationId: string): Promise<ExpenseCategory[]> {
  try {
    await ensureOrgCategories(organizationId);
    await getCurrentUser();
    const supabase = getSupabase();
    const { data, error } = await (supabase.from('expense_categories') as any)
      .select('id, name, schedule_c_line, sort_order')
      .eq('organization_id', organizationId)
      .eq('active', true)
      .order('sort_order');
    if (error) throw error;
    if (data?.length) return data as ExpenseCategory[];
  } catch (err) {
    console.error('Error loading expense categories:', err);
  }
  return EXPENSE_HEADINGS.map(name => ({ name, schedule_c_line: null }));
}

/**
 * The organization's active equipment category names. Falls back to the
 * categories its assets already use if the list can't load.
 */
export async function getEquipmentCategories(organizationId: string): Promise<string[]> {
  try {
    await ensureOrgCategories(organizationId);
    await getCurrentUser();
    const supabase = getSupabase();
    const { data, error } = await (supabase.from('equipment_categories') as any)
      .select('name')
      .eq('organization_id', organizationId)
      .eq('active', true)
      .order('sort_order');
    if (error) throw error;
    if (data?.length) return (data as { name: string }[]).map(r => r.name);
  } catch (err) {
    console.error('Error loading equipment categories:', err);
  }
  try {
    const values = await getDistinctAssetValues(organizationId, 'category');
    return Array.from(new Set(values.map(tidyAssetCategory))).sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

/**
 * Each equipment category's default recovery period (#125), keyed by lower-case
 * name. Empty if the list can't load: every depreciated item is then asked.
 */
export async function getEquipmentCategoryPeriods(organizationId: string): Promise<CategoryPeriods> {
  try {
    await ensureOrgCategories(organizationId);
    await getCurrentUser();
    const supabase = getSupabase();
    const { data, error } = await (supabase.from('equipment_categories') as any)
      .select('name, default_recovery_period')
      .eq('organization_id', organizationId);
    if (error) throw error;
    const out: CategoryPeriods = {};
    for (const r of (data ?? []) as { name: string; default_recovery_period: number | null }[]) {
      out[r.name.trim().toLowerCase()] = asRecoveryPeriod(r.default_recovery_period);
    }
    return out;
  } catch (err) {
    console.error('Error loading equipment category periods:', err);
    return {};
  }
}

/** Every category in a list, active or not: an organization's (`organizationId`) or the starter set (`null`). */
export async function listCategories(kind: CategoryKind, organizationId: string | null): Promise<CategoryRow[]> {
  if (organizationId) await ensureOrgCategories(organizationId);
  await getCurrentUser();
  const supabase = getSupabase();
  const cols = kind === 'expense' ? 'id, organization_id, name, schedule_c_line, sort_order, active' : 'id, organization_id, name, default_recovery_period, sort_order, active';
  let q = (supabase.from(TABLE[kind]) as any).select(cols);
  q = organizationId ? q.eq('organization_id', organizationId) : q.is('organization_id', null);
  const { data, error } = await q.order('sort_order');
  if (error) throw error;
  return (data ?? []) as CategoryRow[];
}

export async function addCategory(
  kind: CategoryKind,
  organizationId: string | null,
  fields: { name: string; schedule_c_line?: string | null; default_recovery_period?: number | null; sort_order: number },
): Promise<CategoryRow> {
  await getCurrentUser();
  const supabase = getSupabase();
  const row: Record<string, unknown> = { organization_id: organizationId, name: fields.name.trim(), sort_order: fields.sort_order };
  if (kind === 'expense') row.schedule_c_line = fields.schedule_c_line ?? null;
  else row.default_recovery_period = fields.default_recovery_period ?? null;
  const { data, error } = await (supabase.from(TABLE[kind]) as any).insert(row).select().single();
  if (error) throw error;
  return data as CategoryRow;
}

export async function updateCategory(
  kind: CategoryKind,
  id: string,
  patch: Partial<Pick<CategoryRow, 'name' | 'schedule_c_line' | 'default_recovery_period' | 'active' | 'sort_order'>>,
): Promise<void> {
  await getCurrentUser();
  const supabase = getSupabase();
  const { error } = await (supabase.from(TABLE[kind]) as any).update(patch).eq('id', id);
  if (error) throw error;
}

export async function getScheduleCLines(): Promise<ScheduleCLine[]> {
  await getCurrentUser();
  const supabase = getSupabase();
  const { data, error } = await (supabase.from('schedule_c_lines') as any).select('code, label').order('sort_order');
  if (error) throw error;
  return (data ?? []) as ScheduleCLine[];
}

/**
 * How many records use each category name in an organization: expensed
 * purchase lines for expense categories, equipment for equipment categories.
 * A category in use isn't renamed here, since records store the name.
 */
export async function getCategoryUsage(kind: CategoryKind, organizationId: string): Promise<Record<string, number>> {
  await getCurrentUser();
  const supabase = getSupabase();
  let q: any;
  if (kind === 'expense') {
    q = (supabase.from('purchases') as any).select('category')
      .eq('organization_id', organizationId).neq('row_type', 'header').eq('tax_treatment', 'expense');
  } else {
    q = (supabase.from('assets') as any).select('item:equipment_items(category)').eq('organization_id', organizationId);
  }
  const { data, error } = await q;
  if (error) throw error;
  const counts: Record<string, number> = {};
  for (const r of (data ?? []) as { category?: string | null; item?: { category: string | null } | null }[]) {
    const k = ((kind === 'expense' ? r.category : r.item?.category) ?? '').trim().toLowerCase();
    if (k) counts[k] = (counts[k] ?? 0) + 1;
  }
  return counts;
}

/** The types an organization's equipment in a category already uses, most used first. */
export async function getTypeUsage(organizationId: string, category: string): Promise<{ type: string; count: number }[]> {
  if (!category) return [];
  try {
    await getCurrentUser();
    const supabase = getSupabase();
    const { data, error } = await (supabase.from('assets') as any)
      .select('item:equipment_items!inner(type, category)')
      .eq('organization_id', organizationId)
      .eq('item.category', category)
      .not('item.type', 'is', null);
    if (error) throw error;
    const counts = new Map<string, number>();
    for (const r of (data ?? []) as { item: { type: string | null } | null }[]) {
      const t = (r.item?.type ?? '').trim();
      if (t) counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    return [...counts].map(([type, count]) => ({ type, count }))
      .sort((a, b) => a.type.localeCompare(b.type));
  } catch (err) {
    console.error('Error loading types:', err);
    return [];
  }
}
