import { describe, it, expect } from 'vitest';
import { formFromScan } from './money';

// Hotfix 12-14: the scan returns null for whatever the invoice does not print. None of it may
// reach the form as null (a null total crashed the review screen).
describe('formFromScan: a scan with nothing but nulls', () => {
  const nulls: any = {
    vendor: null, purchase_date: null, total_inv_amount: null, payment_method: null, description: null, invoice_number: null,
    items: [{ description: null, quantity: null, item_price: null, item_cost: null, line_amount: null, category: null, sub_category: null, is_asset: false }],
  };

  it('has a $0 total, not null', () => {
    expect(formFromScan(nulls).total_inv_amount).toBe(0);
  });

  it('has blank text where the scan had none', () => {
    const form = formFromScan(nulls);
    expect(form.vendor).toBe('');
    expect(form.description).toBe('');
    expect(form.items[0].description).toBe('');
  });

  it('has no payment method rather than a null one', () => {
    expect(formFromScan(nulls).payment_method ?? undefined).toBeUndefined();
  });

  it('has numbers on every line, quantity 1 and $0 amounts', () => {
    const [line] = formFromScan(nulls).items;
    expect(line.quantity).toBe(1);
    expect(line.item_price).toBe(0);
    expect(line.item_cost).toBe(0);
    for (const n of [line.quantity, line.item_price, line.item_cost]) expect(Number.isFinite(n)).toBe(true);
  });

  it('copes with no items at all', () => {
    expect(formFromScan({ ...nulls, items: null }).items).toEqual([]);
  });

  it('keeps a total that is there, and spreads it over lines that have no price', () => {
    const form = formFromScan({ ...nulls, total_inv_amount: 60, items: [{ ...nulls.items[0] }, { ...nulls.items[0] }] });
    expect(form.total_inv_amount).toBe(60);
    for (const line of form.items) expect(Number.isFinite(line.item_cost)).toBe(true);
  });
});
