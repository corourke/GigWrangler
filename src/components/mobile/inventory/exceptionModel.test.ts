import { describe, it, expect } from 'vitest';
import { RETURNED_STATUS, NOT_RETURNED_STATUS } from '../../../config/inventoryWorkflow';
import {
  outCandidates, allocate, adjustSplit, planRecords, anySlotNotes, adjustCheckout, checkoutRemain, checkoutSummary, anySlotMaintenance,
  type ExceptionCandidate, type CheckoutLimits, type CheckoutSplit,
} from './exceptionModel';

const lot = (id: string, out: number, createdAt = '2026-01-01T00:00:00Z'): ExceptionCandidate => ({ id, label: `lot ${id}`, out, isLot: true, createdAt });
const unit = (id: string, createdAt = '2026-01-01T00:00:00Z'): ExceptionCandidate => ({ id, label: `unit ${id}`, out: 1, isLot: false, createdAt });

describe('outCandidates: what is still out under a line', () => {
  const row = (asset_id: string, status: string, quantity: number) => ({ gig_id: 'g', kit_id: 'k', asset_id, status, quantity, scanned_at: '2026-10-01T10:00:00Z', scanned_by: 'u' });
  const list = (tracking: any[]) => ({ tracking });
  const records = [{ id: 'a', quantity: 11 }, { id: 'b', quantity: 1, tag_number: 'T-1' }, { id: 'c', quantity: 5 }];

  it('lists each record whose newest row under the kit is out, with the pieces that row holds', () => {
    const c = outCandidates(list([row('a', 'On Site', 8), row('b', 'Checked Out', 1)]), 'k', records);
    expect(c.map((x) => [x.id, x.out, x.isLot])).toEqual([['a', 8, true], ['b', 1, false]]);
  });

  it('leaves out a record already back, one left at the gig, and one never scanned', () => {
    const c = outCandidates(list([row('a', RETURNED_STATUS, 8), row('b', NOT_RETURNED_STATUS, 1)]), 'k', records);
    expect(c).toEqual([]);
  });

  it('names a tagged unit by its tag', () => {
    const c = outCandidates(list([row('b', 'On Site', 1)]), 'k', [{ id: 'b', quantity: 1, tag_number: 'T-1' }], 'DI box');
    expect(c[0].label).toBe('DI box (T-1)');
  });

  it('only reads rows under that kit', () => {
    expect(outCandidates(list([{ ...row('a', 'On Site', 8), kit_id: 'other' }]), 'k', records)).toEqual([]);
  });
});

describe('allocate: which records the problem pieces come from', () => {
  it('one record has no choice to make', () => {
    expect(allocate([lot('a', 11)], { missing: 1, maintenance: 0, left: 0 })).toEqual({ a: { missing: 1, maintenance: 0, left: 0 } });
  });

  it('takes from the record with the most pieces out first, oldest first on a tie', () => {
    const c = [lot('small', 3), lot('big-new', 8, '2026-03-01T00:00:00Z'), lot('big-old', 8, '2026-02-01T00:00:00Z')];
    expect(allocate(c, { missing: 10, maintenance: 0, left: 0 })).toEqual({
      'big-old': { missing: 8, maintenance: 0, left: 0 },
      'big-new': { missing: 2, maintenance: 0, left: 0 },
      small: { missing: 0, maintenance: 0, left: 0 },
    });
  });

  it('prefers whole units when the count fits them, rather than splitting a lot', () => {
    const c = [lot('cables', 10), unit('u-new', '2026-05-01T00:00:00Z'), unit('u-old', '2026-02-01T00:00:00Z')];
    expect(allocate(c, { missing: 2, maintenance: 0, left: 0 })).toEqual({
      'u-old': { missing: 1, maintenance: 0, left: 0 },
      'u-new': { missing: 1, maintenance: 0, left: 0 },
      cables: { missing: 0, maintenance: 0, left: 0 },
    });
  });

  it('uses the lot once there are more pieces than units', () => {
    const c = [lot('cables', 10), unit('u1')];
    expect(allocate(c, { missing: 3, maintenance: 0, left: 0 })).toEqual({
      cables: { missing: 3, maintenance: 0, left: 0 },
      u1: { missing: 0, maintenance: 0, left: 0 },
    });
  });

  it('never gives a record more than it has out, across missing, maintenance and left together', () => {
    const c = [lot('a', 4), lot('b', 3)];
    const a = allocate(c, { missing: 3, maintenance: 2, left: 2 });
    for (const x of c) expect(a[x.id].missing + a[x.id].maintenance + a[x.id].left).toBeLessThanOrEqual(x.out);
    expect(Object.values(a).reduce((n, v) => n + v.missing, 0)).toBe(3);
    expect(Object.values(a).reduce((n, v) => n + v.maintenance, 0)).toBe(2);
    expect(Object.values(a).reduce((n, v) => n + v.left, 0)).toBe(2);
  });
});

describe('adjustSplit: the steppers always add up to what is out', () => {
  const start = { missing: 0, maintenance: 0, back: 11 };

  it('missing takes from Back home', () => {
    expect(adjustSplit(start, 'missing', 1, 11)).toEqual({ missing: 1, maintenance: 0, back: 10 });
  });
  it('maintenance takes from Back home too, keeping missing', () => {
    expect(adjustSplit({ missing: 1, maintenance: 0, back: 10 }, 'maintenance', 1, 11)).toEqual({ missing: 1, maintenance: 1, back: 9 });
  });
  it('lowering Back home leaves the difference at the gig', () => {
    const s = adjustSplit(start, 'back', 8, 11);
    expect(s).toEqual({ missing: 0, maintenance: 0, back: 8 });
    expect(11 - s.missing - s.maintenance - s.back).toBe(3);
  });
  it('Back home can not be raised past what the others leave', () => {
    expect(adjustSplit({ missing: 2, maintenance: 1, back: 5 }, 'back', 20, 11).back).toBe(8);
  });
  it('a count can not go below zero or above what is out', () => {
    expect(adjustSplit(start, 'missing', -3, 11).missing).toBe(0);
    expect(adjustSplit(start, 'missing', 99, 11)).toEqual({ missing: 11, maintenance: 0, back: 0 });
  });
  it('raising missing keeps the pieces already left at the gig left', () => {
    const s = adjustSplit({ missing: 0, maintenance: 0, back: 8 }, 'missing', 1, 11);
    expect(s).toEqual({ missing: 1, maintenance: 0, back: 8 });
    expect(11 - s.missing - s.maintenance - s.back).toBe(2);
  });
});

describe('planRecords: what to write for each record', () => {
  it('gives each record its missing, maintenance and left, and the rest back', () => {
    const c = [lot('a', 8), lot('b', 3)];
    const plan = planRecords(c, { a: { missing: 1, maintenance: 0, left: 2 }, b: { missing: 0, maintenance: 1, left: 0 } });
    expect(plan).toEqual([
      { id: 'a', out: 8, missing: 1, maintenance: 0, left: 2, back: 5 },
      { id: 'b', out: 3, missing: 0, maintenance: 1, left: 0, back: 2 },
    ]);
  });
});

describe('anySlotNotes: a line already handled says so', () => {
  const row = (asset_id: string, status: string, quantity: number) => ({ gig_id: 'g', kit_id: 'k', asset_id, status, quantity, scanned_at: '2026-10-01T10:00:00Z', scanned_by: 'u' });

  it('counts the pieces left at the gig and those flagged for maintenance', () => {
    const list = {
      tracking: [row('a', NOT_RETURNED_STATUS, 2), row('b', RETURNED_STATUS, 3)],
      item_records: { item: [{ id: 'a', quantity: 11, maintenance_pending: true, maintenance_pending_quantity: 1 }, { id: 'b', quantity: 3 }] },
    };
    expect(anySlotNotes(list, { kit_id: 'k', item_id: 'item', item_name: 'XLR', quantity: 11 })).toEqual({ left: 2, maintenance: 1 });
  });

  it('is empty for an untouched line', () => {
    const list = { tracking: [row('a', 'On Site', 11)], item_records: { item: [{ id: 'a', quantity: 11 }] } };
    expect(anySlotNotes(list, { kit_id: 'k', item_id: 'item', item_name: 'XLR', quantity: 11 })).toEqual({ left: 0, maintenance: 0 });
  });
});

// Exceptions outside Unload: Take + Maintenance + Remain add up to the line's quantity. Take and Maintenance are totals that
// cannot go below what is already counted / flagged; together they cannot pass what is left at home.
describe('the checkout split (Take, Maintenance, Remain)', () => {
  const limits = (o: Partial<CheckoutLimits> = {}): CheckoutLimits => ({ total: 10, floorTake: 0, floorMaintenance: 0, limit: 10, ...o })
  const split = (take: number, maintenance: number): CheckoutSplit => ({ take, maintenance })

  it('Remain is what is neither taken nor sent to maintenance', () => {
    expect(checkoutRemain(split(4, 1), 10)).toBe(5)
  })

  it('Take and Maintenance raise and lower, and the counts always add up to the line', () => {
    const a = adjustCheckout(split(0, 0), 'take', 4, limits())
    expect(a).toEqual({ take: 4, maintenance: 0 })
    const b = adjustCheckout(a, 'maintenance', 1, limits())
    expect(b).toEqual({ take: 4, maintenance: 1 })
    expect(checkoutRemain(b, 10)).toBe(5)
    expect(adjustCheckout(b, 'take', 30, limits())).toEqual({ take: 9, maintenance: 1 }) // never past the line
    expect(adjustCheckout(b, 'maintenance', -3, limits())).toEqual({ take: 4, maintenance: 0 })
  })

  it('cannot go below what is already counted or flagged', () => {
    const l = limits({ floorTake: 4, floorMaintenance: 1 })
    expect(adjustCheckout(split(4, 1), 'take', 0, l)).toEqual({ take: 4, maintenance: 1 })
    expect(adjustCheckout(split(4, 1), 'maintenance', 0, l)).toEqual({ take: 4, maintenance: 1 })
  })

  it('cannot take or flag more than is left at home', () => {
    const l = limits({ floorTake: 4, limit: 7 }) // 3 more pieces at home
    expect(adjustCheckout(split(4, 0), 'take', 9, l)).toEqual({ take: 7, maintenance: 0 })
    expect(adjustCheckout(split(7, 0), 'maintenance', 2, l)).toEqual({ take: 7, maintenance: 0 })
    expect(adjustCheckout(split(5, 0), 'maintenance', 2, l)).toEqual({ take: 5, maintenance: 2 })
  })

  it('setting Remain moves Take first, and only down to what is already counted', () => {
    expect(adjustCheckout(split(0, 0), 'remain', 6, limits())).toEqual({ take: 4, maintenance: 0 })
    expect(adjustCheckout(split(6, 2), 'remain', 5, limits())).toEqual({ take: 3, maintenance: 2 })
    expect(adjustCheckout(split(6, 2), 'remain', 9, limits({ floorTake: 2, floorMaintenance: 1 }))).toEqual({ take: 2, maintenance: 1 })
    // Remain cannot be made smaller than the line less what can still go out
    expect(adjustCheckout(split(0, 0), 'remain', 0, limits({ limit: 7 }))).toEqual({ take: 7, maintenance: 0 })
  })

  it('reads as one line', () => {
    expect(checkoutSummary(split(4, 1), 10)).toBe('4 take · 1 maintenance · 5 remain (10 in all)')
    expect(checkoutSummary(split(4, 0), 10)).toBe('4 take · 6 remain (10 in all)')
    expect(checkoutSummary(split(0, 0), 10)).toBe('0 take · 10 remain (10 in all)')
  })

  // X3b: Missing is a third total. It can't go below what this gig already wrote off, and shares the pieces at home with the others.
  describe('with Missing', () => {
    const three = (take: number, maintenance: number, missing: number): CheckoutSplit => ({ take, maintenance, missing })

    it('Remain is what is neither taken, missing nor in maintenance', () => {
      expect(checkoutRemain(three(4, 1, 2), 10)).toBe(3)
    })

    it('Missing raises and lowers; the counts add up to the line and never pass what is at home', () => {
      const l = limits({ floorMissing: 1, limit: 8 })
      expect(adjustCheckout(three(0, 0, 1), 'missing', 3, l)).toEqual({ take: 0, maintenance: 0, missing: 3 })
      expect(adjustCheckout(three(0, 0, 1), 'missing', 0, l)).toEqual({ take: 0, maintenance: 0, missing: 1 }) // not below what was written off
      expect(adjustCheckout(three(4, 1, 1), 'missing', 9, l)).toEqual({ take: 4, maintenance: 1, missing: 3 }) // only 8 in all
      expect(adjustCheckout(three(4, 1, 1), 'take', 9, l)).toEqual({ take: 6, maintenance: 1, missing: 1 })
      expect(adjustCheckout(three(4, 1, 1), 'maintenance', 9, l)).toEqual({ take: 4, maintenance: 3, missing: 1 })
    })

    it('Remain moves Take first, then Maintenance, then Missing, each down to its floor', () => {
      const l = limits({ floorMissing: 1 })
      expect(adjustCheckout(three(3, 2, 2), 'remain', 5, l)).toEqual({ take: 1, maintenance: 2, missing: 2 })
      expect(adjustCheckout(three(1, 2, 2), 'remain', 9, l)).toEqual({ take: 0, maintenance: 0, missing: 1 })
    })

    it('reads as one line, Missing after Maintenance, only when there is some', () => {
      expect(checkoutSummary(three(4, 1, 2), 10)).toBe('4 take · 1 maintenance · 2 missing · 3 remain (10 in all)')
      expect(checkoutSummary(three(4, 0, 0), 10)).toBe('4 take · 6 remain (10 in all)')
    })
  })
})

describe('anySlotMaintenance: what an "any" line already has in maintenance (#660)', () => {
  const slot = { kit_id: 'k', item_id: 'item', item_name: 'XLR', quantity: 11 }
  it('counts pieces in Maintenance and pieces flagged for it, and nothing else', () => {
    const list = { item_records: { item: [
      { id: 'a', quantity: 4, status: 'Active' },
      { id: 'b', quantity: 1, status: 'Maintenance' },
      { id: 'c', quantity: 5, status: 'Active', maintenance_pending: true, maintenance_pending_quantity: 2 },
      { id: 'd', quantity: 3, status: 'Active', maintenance_pending: true, maintenance_pending_quantity: null },
    ] } }
    expect(anySlotMaintenance(list, slot)).toBe(1 + 2 + 3)
    expect(anySlotMaintenance({ item_records: { item: [{ id: 'a', quantity: 4, status: 'Active' }] } }, slot)).toBe(0)
    expect(anySlotMaintenance(null, slot)).toBe(0)
  })
})
