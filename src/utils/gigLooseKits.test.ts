import { describe, it, expect, vi } from 'vitest';
import { LOOSE_KIT_NAME, looseKitLabel, isGigLooseKit, excludeGigLooseKits, withoutGigLooseAssignments } from './gigLooseKits';

describe('gig-loose kits (Stage 3)', () => {
  it('the stored name is "Loose items"; its label names the gig', () => {
    expect(LOOSE_KIT_NAME).toBe('Loose items');
    expect(looseKitLabel('Spring Gala')).toBe('Loose items (Spring Gala)');
    expect(looseKitLabel(null)).toBe('Loose items');
    expect(looseKitLabel('  ')).toBe('Loose items');
  });

  it('knows a hidden kit', () => {
    expect(isGigLooseKit({ loose_for_gig_id: 'g1' })).toBe(true);
    expect(isGigLooseKit({ loose_for_gig_id: null })).toBe(false);
    expect(isGigLooseKit({})).toBe(false);
    expect(isGigLooseKit(null)).toBe(false);
  });

  it('excludeGigLooseKits asks for kits that belong to no gig, on the kit or on an embedded kit', () => {
    const q = { is: vi.fn().mockReturnThis() };
    expect(excludeGigLooseKits(q)).toBe(q);
    expect(q.is).toHaveBeenCalledWith('loose_for_gig_id', null);
    excludeGigLooseKits(q, 'kit');
    expect(q.is).toHaveBeenCalledWith('kit.loose_for_gig_id', null);
  });

  it('a copy of a gig leaves out the hidden kit\'s assignment', () => {
    const rows = [
      { kit_id: 'k1', organization_id: 'o1', kit: { loose_for_gig_id: null } },
      { kit_id: 'k2', organization_id: 'o1', kit: { loose_for_gig_id: 'g1' } },
      { kit_id: 'k3', organization_id: 'o1' },
    ];
    expect(withoutGigLooseAssignments(rows).map((r) => r.kit_id)).toEqual(['k1', 'k3']);
  });
});
