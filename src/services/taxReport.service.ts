/**
 * Data for the tax-year reports under Financials → Reporting (#125). Everything
 * an organization has (purchase lines of every year, paid gig money), so one load
 * serves every year and report; utils/taxReports does the counting.
 */
import { getSupabase, getCurrentUser, fetchAllPages } from './base/dataAccess';
import { withAssetItem, withItemFields } from '../utils/equipmentItems';
import type {
  ReportPurchaseLine, ReportGigRow, ReportExpenseCategory, ScheduleCLineLabel,
} from '../utils/taxReports';
import type { ReportAsset, ReportInvoice } from '../utils/taxSummaryReports';

/** An equipment record as read, with its item (#529): the category, name and notes are the item's. */
/** A purchase line as read, with its equipment's item (#529): the category and name are the item's. */
type LineWithItem = Omit<ReportPurchaseLine, 'asset'> & { asset: { id: string; recovery_period: number | null; retired_on: string | null; liquidation_amt: number | null; status: string; item: { manufacturer_model: string; category: string } | null } | null };

type AssetWithItem = Omit<ReportAsset, 'manufacturer_model' | 'description' | 'category'> & { item: { manufacturer_model: string; description: string | null; category: string } | null };

export interface TaxReportData {
  lines: ReportPurchaseLine[];
  gigRows: ReportGigRow[];
  categories: ReportExpenseCategory[];
  scheduleC: ScheduleCLineLabel[];
  /** Every equipment category name, active or not (the Grey zone report's scope). */
  equipmentCategories: string[];
  /** Every equipment record (Needs attention: recovery period, cost, disposal date). */
  assets: ReportAsset[];
  /** Every purchase's invoice row (Needs attention: lines that don't add up). */
  invoices: ReportInvoice[];
}

export async function getTaxReportData(organizationId: string): Promise<TaxReportData> {
  await getCurrentUser();
  const supabase = getSupabase();
  const [lines, gigRows, categories, scheduleC, equipmentCategories, assets, invoices] = await Promise.all([
    fetchAllPages<LineWithItem>((from, to) => supabase.from('purchases')
      .select('id, purchase_date, vendor, description, category, quantity, item_cost, line_cost, tax_treatment, asset_id, parent_id, parent:parent_id(purchase_date, vendor), asset:asset_id(id, recovery_period, retired_on, liquidation_amt, status, item:equipment_items(manufacturer_model, category))')
      .eq('organization_id', organizationId)
      .neq('row_type', 'header')
      .order('id')
      .range(from, to)).then((rows) => rows.map(withAssetItem) as unknown as ReportPurchaseLine[]),
    fetchAllPages<ReportGigRow>((from, to) => supabase.from('gig_financials')
      .select('id, gig_id, direction, stage, amount_settled, paid_at, tax_date, date, description, category, mileage, purchase_id, staff_assignment_id, external_entity_name, reference_number, counterparty:organizations!counterparty_id(name), gig:gigs(title, start)')
      .eq('organization_id', organizationId)
      .eq('stage', 'paid')
      .order('id')
      .range(from, to)),
    (async () => {
      const { data, error } = await supabase.from('expense_categories')
        .select('name, schedule_c_line').eq('organization_id', organizationId);
      if (error) throw error;
      return (data ?? []) as ReportExpenseCategory[];
    })(),
    (async () => {
      const { data, error } = await supabase.from('schedule_c_lines').select('code, label').order('sort_order');
      if (error) throw error;
      return (data ?? []) as ScheduleCLineLabel[];
    })(),
    (async () => {
      const { data, error } = await supabase.from('equipment_categories')
        .select('name').eq('organization_id', organizationId);
      if (error) throw error;
      return ((data ?? []) as { name: string }[]).map(r => r.name);
    })(),
    fetchAllPages<AssetWithItem>((from, to) => supabase.from('assets')
      .select('id, item:equipment_items(manufacturer_model, description, category), acquisition_date, item_cost, status, retired_on, recovery_period, purchase_line_id, quantity, liquidation_amt, serial_number, tag_number, equipment_item_id, written_off_from, quick_added')
      .eq('organization_id', organizationId)
      .order('id')
      .range(from, to)).then((rows) => rows.map(withItemFields) as unknown as ReportAsset[]),
    fetchAllPages<ReportInvoice>((from, to) => supabase.from('purchases')
      .select('id, purchase_date, vendor, description, total_inv_amount')
      .eq('organization_id', organizationId)
      .eq('row_type', 'header')
      .order('id')
      .range(from, to)),
  ]);
  return { lines, gigRows, categories, scheduleC, equipmentCategories, assets, invoices };
}
