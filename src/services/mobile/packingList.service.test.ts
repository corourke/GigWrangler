import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../utils/idb/store', () => ({
  idbStore: {
    getPackingList: vi.fn().mockResolvedValue(null),
    putPackingList: vi.fn(),
    putGigs: vi.fn(),
    getOutbox: vi.fn().mockResolvedValue([]),
    getHeldScans: vi.fn().mockResolvedValue([]),
    removeHeldScans: vi.fn(),
  },
}))

function createSupabaseMock(tableResponses: Record<string, any>, rpcResponse: any) {
  return {
    from: vi.fn().mockImplementation((table: string) => {
      const response = tableResponses[table] ?? { data: [], error: null };
      const builder: any = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        in: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        range: vi.fn().mockReturnThis(),
        is: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue(response),
        then: (resolve: any, reject?: any) => Promise.resolve(response).then(resolve, reject),
      };
      return builder;
    }),
    rpc: vi.fn().mockResolvedValue(rpcResponse),
  };
}

vi.mock('../../utils/supabase/client', () => ({
  createClient: vi.fn(),
}));

describe('packingListService.fetchGigPackingList', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // packingList.service.ts captures `const supabase = createClient()` at
    // module scope, evaluated once on first import — without resetting the
    // module registry, every test after the first would keep reusing the
    // first test's mock client instead of its own.
    vi.resetModules();
  });

  it('gives a nested container sub-kit its own entry with its own flattened assets', async () => {
    // "Rack" (not a container) is assigned to the gig and directly contains
    // "Mic Case" (a container). Scanning Mic Case's own tag should be
    // recognizable, and its assets should resolve to just its own subtree.
    const tableResponses: Record<string, any> = {
      gig_kit_assignments: {
        data: [{ kit_id: 'rack', notes: null, kit: { id: 'rack', name: 'Rack', tag_number: 'RACK-1', is_container: false } }],
        error: null,
      },
      kits: {
        data: [{ id: 'mic-case', name: 'Mic Case', tag_number: 'MIC-CASE-1', is_container: true }],
        error: null,
      },
      kit_flattened_cache: {
        data: [
          { kit_id: 'rack', asset_id: 'mic-1', total_quantity: 2 },
          { kit_id: 'mic-case', asset_id: 'mic-1', total_quantity: 2 },
        ],
        error: null,
      },
      assets: {
        data: [{ id: 'mic-1', manufacturer_model: 'SM58' }],
        error: null,
      },
      inventory_tracking: { data: [], error: null },
      gigs: { data: { title: 'Test Gig' }, error: null },
    };
    const rpcResponse = {
      data: [{ parent_kit_id: 'rack', child_kit_id: 'mic-case', quantity: 1, depth: 1 }],
      error: null,
    };

    const { createClient } = await import('../../utils/supabase/client');
    vi.mocked(createClient).mockReturnValue(createSupabaseMock(tableResponses, rpcResponse) as any);

    const { packingListService } = await import('./packingList.service');
    const result = await packingListService.fetchGigPackingList('gig-1');

    const kitIds = result.kits.map((k: any) => k.kit_id);
    expect(kitIds).toContain('rack');
    expect(kitIds).toContain('mic-case');

    const micCaseEntry = result.kits.find((k: any) => k.kit_id === 'mic-case');
    expect(micCaseEntry?.kit.tag_number).toBe('MIC-CASE-1');
    expect(micCaseEntry?.kit.is_container).toBe(true);
    expect(micCaseEntry?.kit.assets).toEqual([
      { asset_id: 'mic-1', quantity: 2, asset: { id: 'mic-1', manufacturer_model: 'SM58' } },
    ]);

    // Rack's own entry also resolves to the same asset via the flattened cache.
    const rackEntry = result.kits.find((k: any) => k.kit_id === 'rack');
    expect(rackEntry?.kit.assets[0].asset_id).toBe('mic-1');
  });

  // Forge's dev test of #660: a lot line forgot the pieces it had sent to maintenance, because they are another record.
  it('carries, for each listed lot, the pieces split off it that are in Maintenance', async () => {
    const tableResponses: Record<string, any> = {
      gig_kit_assignments: { data: [{ kit_id: 'rack', notes: null, kit: { id: 'rack', name: 'Rack', tag_number: 'RACK-1', is_container: false } }], error: null },
      kits: { data: [], error: null },
      kit_flattened_cache: { data: [{ kit_id: 'rack', asset_id: 'lot-1', total_quantity: 6 }], error: null },
      assets: {
        data: [
          { id: 'lot-1', manufacturer_model: 'XLR Cable', quantity: 5 },
          { id: 'piece-1', manufacturer_model: 'XLR Cable', quantity: 1, status: 'Maintenance', maintenance_from: 'lot-1' },
          { id: 'other', manufacturer_model: 'Other', quantity: 2, status: 'Maintenance', maintenance_from: 'not-listed' },
        ],
        error: null,
      },
      inventory_tracking: { data: [], error: null },
      gigs: { data: { title: 'Test Gig' }, error: null },
    };
    const { createClient } = await import('../../utils/supabase/client');
    vi.mocked(createClient).mockReturnValue(createSupabaseMock(tableResponses, { data: [], error: null }) as any);
    const { packingListService } = await import('./packingList.service');
    const result = await packingListService.fetchGigPackingList('gig-1');
    expect(result.maintenance_split).toEqual({ 'lot-1': 1 });
  });

  // X3b: pieces written off as Missing from a checkout mode count toward that line. Read from the gig's own log rows, never the
  // notes or who did it, and only while the Missing record is still Missing (an undo removes it).
  it('carries the pieces written off from a checkout mode for this gig, still Missing, with no notes or names', async () => {
    const logRows = [
      { entity_id: 'miss-1', quantity: '2', item_id: 'item-1', kit_id: 'rack', split_from: 'lot-1', source: 'checkout' },
      { entity_id: 'lot-9', quantity: '1', item_id: 'item-9', kit_id: 'rack', split_from: null, source: 'checkout' },
      { entity_id: 'miss-2', quantity: '1', item_id: 'item-1', kit_id: 'rack', split_from: 'lot-1', source: null }, // Unload: never counts
      { entity_id: 'miss-3', quantity: '4', item_id: 'item-1', kit_id: 'rack', split_from: 'lot-1', source: 'checkout' }, // undone since
    ]
    const tableResponses: Record<string, any> = {
      gig_kit_assignments: { data: [{ kit_id: 'rack', notes: null, kit: { id: 'rack', name: 'Rack', tag_number: 'RACK-1', is_container: false } }], error: null },
      kits: { data: [], error: null },
      kit_flattened_cache: { data: [], error: null },
      activity_log: { data: logRows, error: null },
      // the assets query answers for every asset read: only these are still Missing
      assets: { data: [{ id: 'miss-1', status: 'Missing' }, { id: 'lot-9', status: 'Missing' }], error: null },
      inventory_tracking: { data: [], error: null },
      gigs: { data: { title: 'Test Gig' }, error: null },
    }
    const { createClient } = await import('../../utils/supabase/client')
    const supabase = createSupabaseMock(tableResponses, { data: [], error: null })
    vi.mocked(createClient).mockReturnValue(supabase as any)
    const { packingListService } = await import('./packingList.service')
    const result = await packingListService.fetchGigPackingList('gig-1')
    expect(result.written_off).toEqual([
      { id: 'miss-1', item_id: 'item-1', kit_id: 'rack', lot_id: 'lot-1', quantity: 2 },
      { id: 'lot-9', item_id: 'item-9', kit_id: 'rack', lot_id: 'lot-9', quantity: 1 },
    ])
    // Only the fields the count needs are asked for: no note, no actor.
    const logSelect = (supabase.from as any).mock.results[(supabase.from as any).mock.calls.findIndex((c: any[]) => c[0] === 'activity_log')].value.select.mock.calls[0][0] as string
    expect(logSelect).not.toMatch(/note|actor|context\)|\*/)
    // activity_log has occurred_at, not created_at (a select of a missing column fails the whole read).
    expect(logSelect).toMatch(/\boccurred_at\b/)
    expect(logSelect).not.toMatch(/created_at/)
  })

  // E10: an Unload line shows "N missing" too. An Unload write-off carries no "from" in the log; it is read into its own list, so it
  // never counts toward a checkout line (the done rule reads `written_off` only).
  it('carries the pieces written off at Unload for this gig separately, still Missing', async () => {
    const logRows = [
      { entity_id: 'miss-2', occurred_at: '2027-01-01T10:00:00Z', quantity: '1', item_id: 'item-1', kit_id: 'rack', split_from: 'lot-1', source: null },
      { entity_id: 'miss-3', occurred_at: '2027-01-01T10:00:00Z', quantity: '4', item_id: 'item-1', kit_id: 'rack', split_from: 'lot-1', source: null }, // undone since
      { entity_id: 'miss-1', occurred_at: '2027-01-01T10:00:00Z', quantity: '2', item_id: 'item-1', kit_id: 'rack', split_from: 'lot-1', source: 'checkout' },
    ]
    const tableResponses: Record<string, any> = {
      gig_kit_assignments: { data: [{ kit_id: 'rack', notes: null, kit: { id: 'rack', name: 'Rack', tag_number: 'RACK-1', is_container: false } }], error: null },
      kits: { data: [], error: null },
      kit_flattened_cache: { data: [], error: null },
      activity_log: { data: logRows, error: null },
      assets: { data: [{ id: 'miss-1', status: 'Missing' }, { id: 'miss-2', status: 'Missing' }], error: null },
      inventory_tracking: { data: [], error: null },
      gigs: { data: { title: 'Test Gig' }, error: null },
    }
    const { createClient } = await import('../../utils/supabase/client')
    const supabase = createSupabaseMock(tableResponses, { data: [], error: null })
    vi.mocked(createClient).mockReturnValue(supabase as any)
    const { packingListService } = await import('./packingList.service')
    const result = await packingListService.fetchGigPackingList('gig-1')
    expect(result.written_off_unload).toEqual([{ id: 'miss-2', item_id: 'item-1', kit_id: 'rack', lot_id: 'lot-1', quantity: 1 }])
    expect((result.written_off as any[]).map((w) => w.id)).toEqual(['miss-1'])
  })

  // Forge's dev test of #668: write a whole lot off, undo it, write it off again: the same record is Missing twice in the log.
  it('counts a record written off, undone and written off again once, and different partial write-offs separately', async () => {
    const logRows = [
      { entity_id: 'lot-9', occurred_at: '2027-01-01T10:00:00Z', quantity: '4', item_id: 'item-9', kit_id: 'rack', split_from: null, source: 'checkout' }, // first write-off (later undone)
      { entity_id: 'lot-9', occurred_at: '2027-01-01T11:00:00Z', quantity: '4', item_id: 'item-9', kit_id: 'rack', split_from: null, source: 'checkout' }, // the same lot again
      { entity_id: 'miss-1', occurred_at: '2027-01-01T10:30:00Z', quantity: '2', item_id: 'item-1', kit_id: 'rack', split_from: 'lot-1', source: 'checkout' },
      { entity_id: 'miss-2', occurred_at: '2027-01-01T10:40:00Z', quantity: '1', item_id: 'item-1', kit_id: 'rack', split_from: 'lot-1', source: 'checkout' },
    ]
    const tableResponses: Record<string, any> = {
      gig_kit_assignments: { data: [{ kit_id: 'rack', notes: null, kit: { id: 'rack', name: 'Rack', tag_number: 'RACK-1', is_container: false } }], error: null },
      kits: { data: [], error: null },
      kit_flattened_cache: { data: [], error: null },
      activity_log: { data: [...logRows].reverse(), error: null }, // the server may answer in any order
      assets: { data: [{ id: 'lot-9', status: 'Missing' }, { id: 'miss-1', status: 'Missing' }, { id: 'miss-2', status: 'Missing' }], error: null },
      inventory_tracking: { data: [], error: null },
      gigs: { data: { title: 'Test Gig' }, error: null },
    }
    const { createClient } = await import('../../utils/supabase/client')
    vi.mocked(createClient).mockReturnValue(createSupabaseMock(tableResponses, { data: [], error: null }) as any)
    const { packingListService } = await import('./packingList.service')
    const result = await packingListService.fetchGigPackingList('gig-1')
    const byId = Object.fromEntries((result.written_off as any[]).map((w) => [w.id, w.quantity]))
    expect(byId).toEqual({ 'lot-9': 4, 'miss-1': 2, 'miss-2': 1 })
    expect((result.written_off as any[])).toHaveLength(3)
  })

  it('when a record has two log rows, the newest one says how many', async () => {
    const row = (occurred_at: string, quantity: string) => ({ entity_id: 'lot-9', occurred_at, quantity, item_id: 'item-9', kit_id: 'rack', split_from: null, source: 'checkout' })
    const tableResponses: Record<string, any> = {
      gig_kit_assignments: { data: [{ kit_id: 'rack', notes: null, kit: { id: 'rack', name: 'Rack', tag_number: 'RACK-1', is_container: false } }], error: null },
      kits: { data: [], error: null },
      kit_flattened_cache: { data: [], error: null },
      activity_log: { data: [row('2027-01-01T11:00:00Z', '5'), row('2027-01-01T10:00:00Z', '3')], error: null },
      assets: { data: [{ id: 'lot-9', status: 'Missing' }], error: null },
      inventory_tracking: { data: [], error: null },
      gigs: { data: { title: 'Test Gig' }, error: null },
    }
    const { createClient } = await import('../../utils/supabase/client')
    vi.mocked(createClient).mockReturnValue(createSupabaseMock(tableResponses, { data: [], error: null }) as any)
    const { packingListService } = await import('./packingList.service')
    const result = await packingListService.fetchGigPackingList('gig-1')
    expect((result.written_off as any[])).toEqual([{ id: 'lot-9', item_id: 'item-9', kit_id: 'rack', lot_id: 'lot-9', quantity: 5 }])
  })

  it('returns hierarchy edges and per-kit direct (non-flattened) assets, for rendering a true nested tree', async () => {
    // "Rack" (not a container) directly contains both "Mic Case" (a nested
    // sub-kit) and its own direct asset "Cable Snake" — the tree view needs
    // to tell those apart from Mic Case's own assets, which the fully
    // flattened `assets` list (used for scan-cascade) folds together.
    const tableResponses: Record<string, any> = {
      gig_kit_assignments: {
        data: [{ kit_id: 'rack', notes: null, kit: { id: 'rack', name: 'Rack', tag_number: 'RACK-1', is_container: false } }],
        error: null,
      },
      kits: {
        data: [{ id: 'mic-case', name: 'Mic Case', tag_number: 'MIC-CASE-1', is_container: true }],
        error: null,
      },
      kit_flattened_cache: {
        data: [
          { kit_id: 'rack', asset_id: 'mic-1', total_quantity: 2 },
          { kit_id: 'rack', asset_id: 'snake-1', total_quantity: 1 },
          { kit_id: 'mic-case', asset_id: 'mic-1', total_quantity: 2 },
        ],
        error: null,
      },
      kit_components: {
        data: [
          { kit_id: 'rack', asset_id: 'snake-1', quantity: 1, asset: { id: 'snake-1', manufacturer_model: 'Cable Snake' } },
          { kit_id: 'rack', asset_id: null, quantity: 1, asset: null }, // the child_kit_id row for Mic Case — not an asset
          { kit_id: 'mic-case', asset_id: 'mic-1', quantity: 2, asset: { id: 'mic-1', manufacturer_model: 'SM58' } },
        ],
        error: null,
      },
      assets: {
        data: [{ id: 'mic-1', manufacturer_model: 'SM58' }, { id: 'snake-1', manufacturer_model: 'Cable Snake' }],
        error: null,
      },
      inventory_tracking: { data: [], error: null },
      gigs: { data: { title: 'Test Gig' }, error: null },
    };
    const rpcResponse = {
      data: [{ parent_kit_id: 'rack', child_kit_id: 'mic-case', quantity: 1, depth: 1 }],
      error: null,
    };

    const { createClient } = await import('../../utils/supabase/client');
    vi.mocked(createClient).mockReturnValue(createSupabaseMock(tableResponses, rpcResponse) as any);

    const { packingListService } = await import('./packingList.service');
    const result = await packingListService.fetchGigPackingList('gig-1');

    expect(result.hierarchy_edges).toEqual([{ parent_kit_id: 'rack', child_kit_id: 'mic-case', quantity: 1 }]);
    expect(result.top_level_kit_ids).toEqual(['rack']);

    const rackEntry = result.kits.find((k: any) => k.kit_id === 'rack');
    // Direct assets: just Cable Snake — Mic Case's own SM58 isn't Rack's direct asset, it belongs to Mic Case's own entry.
    expect(rackEntry?.kit.direct_assets).toEqual([
      { asset_id: 'snake-1', quantity: 1, asset: { id: 'snake-1', manufacturer_model: 'Cable Snake' } },
    ]);
    // The flattened list (unchanged, still used for scan-cascade) still includes both.
    expect(rackEntry?.kit.assets.map((a: any) => a.asset_id).sort()).toEqual(['mic-1', 'snake-1']);

    const micCaseEntry = result.kits.find((k: any) => k.kit_id === 'mic-case');
    expect(micCaseEntry?.kit.direct_assets).toEqual([
      { asset_id: 'mic-1', quantity: 2, asset: { id: 'mic-1', manufacturer_model: 'SM58' } },
    ]);
  });

  // #185: "any" lines are packed from the item's units and lots; the phone needs the lines,
  // how many of each item's records are at home, and nested kits' quantities.
  it('lists each kit\'s "any" lines, and each item\'s units and lots with how many are at home (#185)', async () => {
    const tableResponses: Record<string, any> = {
      gig_kit_assignments: { data: [{ kit_id: 'rack', notes: null, kit: { id: 'rack', name: 'Rack', tag_number: null, is_container: false } }], error: null },
      kit_flattened_cache: { data: [], error: null },
      kit_components: { data: [
        { kit_id: 'rack', asset_id: null, child_kit_id: null, equipment_item_id: 'item-xlr', quantity: 10, asset: null, item: { id: 'item-xlr', manufacturer_model: 'XLR Cable, 50 ft' } },
      ], error: null },
      equipment_items: { data: [{ id: 'item-xlr', manufacturer_model: 'XLR Cable, 50 ft', records: [
        { id: 'lot-a', tag_number: null, serial_number: null, quantity: 10, status: 'Active', retired_on: null, created_at: '2026-01-01T00:00:00Z' },
        { id: 'lot-gone', tag_number: null, serial_number: null, quantity: 2, status: 'Missing', retired_on: '2026-10-09', created_at: '2026-01-02T00:00:00Z' },
      ] }], error: null },
      inventory_tracking: { data: [
        { id: 't1', gig_id: 'other-gig', kit_id: 'k', asset_id: 'lot-a', status: 'On Site', quantity: 1, scanned_at: '2026-10-01T10:00:00Z', created_at: '2026-10-01T10:00:00Z' },
        { id: 't2', gig_id: 'gig-1', kit_id: 'rack', asset_id: 'lot-a', status: 'Checked Out', quantity: 3, scanned_at: '2026-10-02T10:00:00Z', created_at: '2026-10-02T10:00:00Z' },
      ], error: null },
      gigs: { data: { title: 'Test Gig' }, error: null },
    };
    const { createClient } = await import('../../utils/supabase/client');
    vi.mocked(createClient).mockReturnValue(createSupabaseMock(tableResponses, { data: [], error: null }) as any);
    const { packingListService } = await import('./packingList.service');
    const result: any = await packingListService.fetchGigPackingList('gig-1');

    expect(result.kits[0].kit.any_lines).toEqual([{ item_id: 'item-xlr', item_name: 'XLR Cable, 50 ft', quantity: 10 }]);
    expect(result.item_records['item-xlr']).toEqual([
      expect.objectContaining({ id: 'lot-a', quantity: 10, at_home: 6, at_gig: 3 }),
    ]);
  });

  // #185 guard rail: Pack-Out warns before packing a unit that's still out at another gig.
  it('says which units are still out at another gig, and which gig', async () => {
    const tableResponses: Record<string, any> = {
      gig_kit_assignments: { data: [{ kit_id: 'rack', notes: null, kit: { id: 'rack', name: 'Rack', tag_number: null, is_container: false } }], error: null },
      kit_flattened_cache: { data: [
        { kit_id: 'rack', asset_id: 'k12', total_quantity: 1 },
        { kit_id: 'rack', asset_id: 'k12-b', total_quantity: 1 },
        { kit_id: 'rack', asset_id: 'xlr', total_quantity: 10 },
      ], error: null },
      kit_components: { data: [], error: null },
      assets: { data: [
        { id: 'k12', manufacturer_model: 'K12', tag_number: 'K12-1', quantity: 1, status: 'Active' },
        { id: 'k12-b', manufacturer_model: 'K12', tag_number: 'K12-2', quantity: 1, status: 'Active' },
        { id: 'xlr', manufacturer_model: 'XLR', tag_number: null, quantity: 20, status: 'Active' },
      ], error: null },
      inventory_tracking: { data: [
        { id: 't1', gig_id: 'other-gig', kit_id: 'k', asset_id: 'k12', status: 'On Site', quantity: 1, scanned_at: '2026-10-01T10:00:00Z', created_at: '2026-10-01T10:00:00Z' },
        { id: 't2', gig_id: 'old-gig', kit_id: 'k', asset_id: 'k12-b', status: 'In Warehouse', quantity: 1, scanned_at: '2026-09-01T10:00:00Z', created_at: '2026-09-01T10:00:00Z' },
        { id: 't3', gig_id: 'other-gig', kit_id: 'k', asset_id: 'xlr', status: 'On Site', quantity: 4, scanned_at: '2026-10-01T10:00:00Z', created_at: '2026-10-01T10:00:00Z' },
      ], error: null },
      gigs: { data: [{ id: 'other-gig', title: 'Other Gig' }], error: null },
    };
    const { createClient } = await import('../../utils/supabase/client');
    vi.mocked(createClient).mockReturnValue(createSupabaseMock(tableResponses, { data: [], error: null }) as any);
    const { packingListService } = await import('./packingList.service');
    const result: any = await packingListService.fetchGigPackingList('gig-1');

    // Units only: a lot's pieces elsewhere show in what's at home, not as a warning.
    expect(result.elsewhere).toEqual({ k12: { gig_id: 'other-gig', gig_title: 'Other Gig', status: 'On Site' } });
    // #186 step 3: each lot's pieces at home and at this gig, by the Locations rule, so the phone
    // never sends more of a lot to maintenance than are home.
    expect(result.lot_places).toEqual({ xlr: { at_home: 16, at_gig: 0 } });
  });

  // #246 (Cameron, 10-10): a note carries the newest record from anywhere, for units and containers.
  it('keeps each unit\'s and container\'s newest record from any gig', async () => {
    const tableResponses: Record<string, any> = {
      gig_kit_assignments: { data: [
        { kit_id: 'rack', notes: null, kit: { id: 'rack', name: 'Rack', tag_number: null, is_container: false } },
        { kit_id: 'case', notes: null, kit: { id: 'case', name: 'Case', tag_number: null, is_container: true } },
      ], error: null },
      kit_flattened_cache: { data: [{ kit_id: 'rack', asset_id: 'k12', total_quantity: 1 }, { kit_id: 'rack', asset_id: 'xlr', total_quantity: 10 }], error: null },
      kit_components: { data: [], error: null },
      assets: { data: [
        { id: 'k12', manufacturer_model: 'K12', tag_number: 'K12-1', quantity: 1, status: 'Active' },
        { id: 'xlr', manufacturer_model: 'XLR', tag_number: null, quantity: 20, status: 'Active' },
      ], error: null },
      inventory_tracking: { data: [
        { id: 't1', gig_id: 'old-gig', kit_id: 'k', asset_id: 'k12', status: 'In Warehouse', quantity: 1, scanned_at: '2026-09-01T10:00:00Z', created_at: '2026-09-01T10:00:00Z' },
        { id: 't2', gig_id: 'other-gig', kit_id: 'k', asset_id: 'k12', status: 'On Site', quantity: 1, location: 'Stage left', notes: 'Grille dented', scanned_by: 'user-3', scanned_at: '2026-10-01T10:00:00Z', created_at: '2026-10-01T10:00:00Z' },
        { id: 't3', gig_id: 'other-gig', kit_id: 'k', asset_id: 'xlr', status: 'On Site', quantity: 4, scanned_at: '2026-10-01T10:00:00Z', created_at: '2026-10-01T10:00:00Z' },
        { id: 't4', gig_id: 'old-gig', kit_id: 'case', asset_id: null, status: 'In Warehouse', quantity: 1, scanned_at: '2026-09-01T10:00:00Z', created_at: '2026-09-01T10:00:00Z' },
        { id: 't5', gig_id: 'other-gig', kit_id: 'case', asset_id: null, status: 'Checked Out', quantity: 1, scanned_by: 'user-4', scanned_at: '2026-10-02T10:00:00Z', created_at: '2026-10-02T10:00:00Z' },
      ], error: null },
      gigs: { data: [{ id: 'other-gig', title: 'Other Gig' }], error: null },
    };
    const { createClient } = await import('../../utils/supabase/client');
    vi.mocked(createClient).mockReturnValue(createSupabaseMock(tableResponses, { data: [], error: null }) as any);
    const { packingListService } = await import('./packingList.service');
    const result: any = await packingListService.fetchGigPackingList('gig-1');
    // With what the note popup shows: who, place, notes and the gig's name (Cameron, 10-10).
    expect(result.last_records).toEqual({
      assets: { k12: { gig_id: 'other-gig', gig_title: 'Other Gig', status: 'On Site', location: 'Stage left', notes: 'Grille dented', scanned_by: 'user-3', scanned_at: '2026-10-01T10:00:00Z' } },
      kits: { case: { gig_id: 'other-gig', gig_title: 'Other Gig', status: 'Checked Out', location: null, notes: null, scanned_by: 'user-4', scanned_at: '2026-10-02T10:00:00Z' } },
    });
  });

  // #246 review: a kit added at pack-out offline stays on the list until its add has synced.
  it('keeps a kit added at pack-out whose add is still queued', async () => {
    const tableResponses: Record<string, any> = {
      gig_kit_assignments: { data: [{ kit_id: 'rack', notes: null, kit: { id: 'rack', name: 'Rack', tag_number: null, is_container: false } }], error: null },
      kit_components: { data: [], error: null },
    };
    const pending = { kit_id: 'case-9', added_at_pack_out: true, assigned_by: 'user-1', contents_pending: true, kit: { id: 'case-9', name: 'Case 9', is_container: true, assets: [] } };
    const { idbStore } = await import('../../utils/idb/store');
    vi.mocked(idbStore.getPackingList).mockResolvedValue({ gig_id: 'gig-1', top_level_kit_ids: ['rack', 'case-9'], kits: [pending], tracking: [] });
    vi.mocked(idbStore.getOutbox).mockResolvedValue([
      { id: 1, type: 'KIT_ASSIGNMENT_ADD', payload: { gig_id: 'gig-1', kit_id: 'case-9' }, timestamp: 1, attempts: 0 },
      { id: 2, type: 'KIT_ASSIGNMENT_ADD', payload: { gig_id: 'gig-2', kit_id: 'other' }, timestamp: 2, attempts: 0 },
    ] as any);
    const { createClient } = await import('../../utils/supabase/client');
    vi.mocked(createClient).mockReturnValue(createSupabaseMock(tableResponses, { data: [], error: null }) as any);
    const { packingListService } = await import('./packingList.service');
    const result: any = await packingListService.fetchGigPackingList('gig-1');
    expect(result.kits.map((k: any) => k.kit_id)).toEqual(['rack', 'case-9']);
    expect(result.top_level_kit_ids).toEqual(['rack', 'case-9']);
    vi.mocked(idbStore.getPackingList).mockResolvedValue(null);
    vi.mocked(idbStore.getOutbox).mockResolvedValue([]);
  });

  // #623: a row on the phone that the server doesn't have is real only while its change is waiting to send.
  describe('rows on the phone that the server does not have (#623)', () => {
    const tables = (serverRows: any[]) => ({
      gig_kit_assignments: { data: [{ kit_id: 'rack', notes: null, kit: { id: 'rack', name: 'Rack', tag_number: null, is_container: false } }], error: null },
      kit_components: { data: [], error: null },
      inventory_tracking: { data: serverRows, error: null },
    })
    const localRow = (client_id: string) => ({ gig_id: 'gig-1', kit_id: 'rack', asset_id: null, status: 'Checked Out', scanned_at: '2026-12-02T10:00:00Z', scanned_by: 'user-1', client_id })
    const entry = (id: number, client_id: string, over: Record<string, unknown> = {}) => ({ id, type: 'INVENTORY_SCAN', payload: { gig_id: 'gig-1', kit_id: 'rack', client_id }, timestamp: 1, attempts: 0, actor_id: 'user-1', ...over })
    const run = async (cached: any[], outbox: any[], serverRows: any[] = []) => {
      const { idbStore } = await import('../../utils/idb/store')
      vi.mocked(idbStore.getPackingList).mockResolvedValue({ gig_id: 'gig-1', kits: [], tracking: cached })
      vi.mocked(idbStore.getOutbox).mockResolvedValue(outbox as any)
      const { createClient } = await import('../../utils/supabase/client')
      vi.mocked(createClient).mockReturnValue(createSupabaseMock(tables(serverRows), { data: [], error: null }) as any)
      const { packingListService } = await import('./packingList.service')
      const result: any = await packingListService.fetchGigPackingList('gig-1')
      vi.mocked(idbStore.getPackingList).mockResolvedValue(null)
      vi.mocked(idbStore.getOutbox).mockResolvedValue([])
      return result
    }

    it('keeps a row whose change is still waiting, marked pending', async () => {
      const result = await run([localRow('c1')], [entry(1, 'c1')])
      expect(result.tracking).toEqual([expect.objectContaining({ client_id: 'c1', pending: true })])
      expect(result.unsent).toEqual([])
    })

    it('does not keep a row nothing is waiting to send: it is held apart, not deleted, and is not the status', async () => {
      const result = await run([localRow('c1')], [])
      expect(result.tracking).toEqual([])
      expect(result.unsent).toEqual([expect.objectContaining({ reason: 'orphan', row: expect.objectContaining({ client_id: 'c1' }) })])
    })

    it('holds a row whose change gave up (failed) apart, with its change id', async () => {
      const result = await run([localRow('c1')], [entry(7, 'c1', { failed: true, attempts: 5 })])
      expect(result.tracking).toEqual([])
      expect(result.unsent).toEqual([expect.objectContaining({ reason: 'failed', outbox_id: 7 })])
    })

    it('holds unsent rows from an earlier fetch too, until someone deals with them', async () => {
      const { idbStore } = await import('../../utils/idb/store')
      vi.mocked(idbStore.getPackingList).mockResolvedValue({ gig_id: 'gig-1', kits: [], tracking: [],
        unsent: [{ reason: 'orphan', row: localRow('c5') }] })
      vi.mocked(idbStore.getOutbox).mockResolvedValue([])
      const { createClient } = await import('../../utils/supabase/client')
      vi.mocked(createClient).mockReturnValue(createSupabaseMock(tables([]), { data: [], error: null }) as any)
      const { packingListService } = await import('./packingList.service')
      const result: any = await packingListService.fetchGigPackingList('gig-1')
      vi.mocked(idbStore.getPackingList).mockResolvedValue(null)
      expect(result.unsent).toEqual([expect.objectContaining({ reason: 'orphan', row: expect.objectContaining({ client_id: 'c5' }) })])
    })

    it('brings back scans parked at sign-out, holds them again, and unparks them once the list is saved', async () => {
      const { idbStore } = await import('../../utils/idb/store')
      vi.mocked(idbStore.getPackingList).mockResolvedValue(null)
      vi.mocked(idbStore.getOutbox).mockResolvedValue([])
      vi.mocked(idbStore.getHeldScans).mockResolvedValue([{ reason: 'orphan', row: localRow('c8') }] as any)
      const { createClient } = await import('../../utils/supabase/client')
      vi.mocked(createClient).mockReturnValue(createSupabaseMock(tables([]), { data: [], error: null }) as any)
      const { packingListService } = await import('./packingList.service')
      const result: any = await packingListService.fetchGigPackingList('gig-1')
      vi.mocked(idbStore.getHeldScans).mockResolvedValue([])
      expect(result.unsent).toEqual([expect.objectContaining({ reason: 'orphan', row: expect.objectContaining({ client_id: 'c8' }) })])
      expect(idbStore.removeHeldScans).toHaveBeenCalledWith([expect.objectContaining({ client_id: 'c8' })])
    })

    it('a row marked sent that the server no longer has is dropped (cleared elsewhere), not held', async () => {
      const result = await run([{ ...localRow('c1'), synced: true }], [])
      expect(result.tracking).toEqual([])
      expect(result.unsent).toEqual([])
    })

    it('a row marked sent is replaced by the server\'s row with its client id', async () => {
      const result = await run([{ ...localRow('c1'), synced: true }], [], [{ id: 's1', gig_id: 'gig-1', kit_id: 'rack', asset_id: null, status: 'Checked Out', scanned_at: '2026-12-02T10:00:00+00:00', created_at: '2026-12-02T10:00:01Z', client_id: 'c1' }])
      expect(result.tracking.map((t: any) => t.id)).toEqual(['s1'])
    })

    it('drops a local row once the server has it (same client id)', async () => {
      const result = await run([localRow('c1')], [], [{ id: 's1', gig_id: 'gig-1', kit_id: 'rack', asset_id: null, status: 'Checked Out', scanned_at: '2026-12-02T10:00:00Z', created_at: '2026-12-02T10:00:01Z', client_id: 'c1' }])
      expect(result.tracking.map((t: any) => t.id)).toEqual(['s1'])
      expect(result.unsent).toEqual([])
    })
  })

  // #246 review: where things are now reads every row, a page at a time.
  it('reads every placement row, past the first page', async () => {
    const tableResponses: Record<string, any> = {
      gig_kit_assignments: { data: [{ kit_id: 'rack', notes: null, kit: { id: 'rack', name: 'Rack', tag_number: null, is_container: false } }], error: null },
      kit_flattened_cache: { data: [{ kit_id: 'rack', asset_id: 'k12', total_quantity: 1 }], error: null },
      kit_components: { data: [], error: null },
      assets: { data: [{ id: 'k12', manufacturer_model: 'K12', tag_number: 'K12-1', quantity: 1, status: 'Active' }], error: null },
      gigs: { data: [{ id: 'other-gig', title: 'Other Gig' }], error: null },
    };
    const old = Array.from({ length: 1000 }, (_, i) => ({ id: `old-${i}`, gig_id: 'old-gig', kit_id: 'k', asset_id: 'k12', status: 'In Warehouse', quantity: 1, scanned_at: '2026-09-01T10:00:00Z', created_at: '2026-09-01T10:00:00Z' }));
    const newest = { id: 'new', gig_id: 'other-gig', kit_id: 'k', asset_id: 'k12', status: 'On Site', quantity: 1, scanned_at: '2026-10-01T10:00:00Z', created_at: '2026-10-01T10:00:00Z' };
    const base = createSupabaseMock(tableResponses, { data: [], error: null });
    const client: any = {
      ...base,
      from: vi.fn((table: string) => {
        if (table !== 'inventory_tracking') return base.from(table);
        let cols = '';
        let from: number | null = null;
        const b: any = {
          select: vi.fn((c: string) => { cols = c; return b; }),
          eq: vi.fn(() => b), in: vi.fn(() => b), order: vi.fn(() => b),
          range: vi.fn((a: number) => { from = a; return b; }),
          then: (res: any, rej?: any) => Promise.resolve({ data: cols === '*' ? [] : from === 1000 ? [newest] : old, error: null }).then(res, rej),
        };
        return b;
      }),
    };
    const { createClient } = await import('../../utils/supabase/client');
    vi.mocked(createClient).mockReturnValue(client);
    const { packingListService } = await import('./packingList.service');
    const result: any = await packingListService.fetchGigPackingList('gig-1');
    expect(result.elsewhere).toEqual({ k12: { gig_id: 'other-gig', gig_title: 'Other Gig', status: 'On Site' } });
  });

  // #185: a unit added as an extra or swapped in isn't on the list; the phone still needs its name and item.
  it('loads what is tracked at the gig but not on the list', async () => {
    const tableResponses: Record<string, any> = {
      gig_kit_assignments: { data: [{ kit_id: 'rack', notes: null, kit: { id: 'rack', name: 'Rack', tag_number: null, is_container: false } }], error: null },
      kit_flattened_cache: { data: [{ kit_id: 'rack', asset_id: 'k12', total_quantity: 1 }], error: null },
      kit_components: { data: [], error: null },
      assets: { data: [
        { id: 'k12', manufacturer_model: 'K12', tag_number: 'K12-1', quantity: 1, status: 'Active', equipment_item_id: 'item-k12' },
        { id: 'k12-b', manufacturer_model: 'K12', tag_number: 'K12-2', quantity: 1, status: 'Active', equipment_item_id: 'item-k12' },
      ], error: null },
      inventory_tracking: { data: [
        { id: 't1', gig_id: 'gig-1', kit_id: 'rack', asset_id: 'k12-b', status: 'Checked Out', quantity: 1, scanned_at: '2026-10-09T10:00:00Z', created_at: '2026-10-09T10:00:00Z' },
      ], error: null },
      gigs: { data: { title: 'Test Gig' }, error: null },
    };
    const { createClient } = await import('../../utils/supabase/client');
    vi.mocked(createClient).mockReturnValue(createSupabaseMock(tableResponses, { data: [], error: null }) as any);
    const { packingListService } = await import('./packingList.service');
    const result: any = await packingListService.fetchGigPackingList('gig-1');

    expect(Object.keys(result.extra_assets)).toEqual(['k12-b']);
    expect(result.extra_assets['k12-b']).toEqual(expect.objectContaining({ tag_number: 'K12-2', equipment_item_id: 'item-k12' }));
  });

  // #185 PR 2: kits added at pack-out are marked, with who added them (only they can remove one).
  it('marks kits added at pack-out, with who added them', async () => {
    const tableResponses: Record<string, any> = {
      gig_kit_assignments: { data: [
        { kit_id: 'rack', notes: null, added_at_pack_out: false, assigned_by: 'mgr', kit: { id: 'rack', name: 'Rack', tag_number: null, is_container: false } },
        { kit_id: 'case', notes: null, added_at_pack_out: true, assigned_by: 'user-1', kit: { id: 'case', name: 'Mic Case', tag_number: 'C-1', is_container: true } },
      ], error: null },
      gigs: { data: { title: 'Test Gig' }, error: null },
    };
    const { createClient } = await import('../../utils/supabase/client');
    vi.mocked(createClient).mockReturnValue(createSupabaseMock(tableResponses, { data: [], error: null }) as any);
    const { packingListService } = await import('./packingList.service');
    const result: any = await packingListService.fetchGigPackingList('gig-1');
    expect(result.kits.map((k: any) => [k.kit_id, k.added_at_pack_out, k.assigned_by])).toEqual([['rack', false, 'mgr'], ['case', true, 'user-1']]);
  });

  // #175 review: the phone reads Inactive from the gig's own participants, cached with the list.
  it("carries each participant's Inactive flag for the gig", async () => {
    const tableResponses: Record<string, any> = {
      gig_kit_assignments: { data: [], error: null },
      gigs: { data: { title: 'Test Gig', participants: [{ organization_id: 'org-1', inactive: true }] }, error: null },
    };
    const { createClient } = await import('../../utils/supabase/client');
    vi.mocked(createClient).mockReturnValue(createSupabaseMock(tableResponses, { data: [], error: null }) as any);
    const { packingListService } = await import('./packingList.service');
    const result: any = await packingListService.fetchGigPackingList('gig-1');
    expect(result.participants).toEqual([{ organization_id: 'org-1', inactive: true }]);
  });
});

describe('packingListService.fetchGigPackingList: the gig\'s loose-items kit (Stage 3)', () => {
  beforeEach(() => { vi.clearAllMocks(); vi.resetModules(); });
  const assignments = (loose: boolean) => ({
    data: [
      { kit_id: 'hidden', notes: null, added_at_pack_out: false, assigned_by: 'u', kit: { id: 'hidden', name: 'Loose items', tag_number: null, is_container: false, loose_for_gig_id: loose ? 'gig-1' : null } },
      { kit_id: 'rack', notes: null, added_at_pack_out: false, assigned_by: 'u', kit: { id: 'rack', name: 'Rack', tag_number: 'R1', is_container: false, loose_for_gig_id: null } },
    ],
    error: null,
  });
  const load = async (loose: boolean) => {
    const { createClient } = await import('../../utils/supabase/client');
    vi.mocked(createClient).mockReturnValue(createSupabaseMock({ gig_kit_assignments: assignments(loose), kits: { data: [], error: null }, gigs: { data: { title: 'G' }, error: null } }, { data: [], error: null }) as any);
    const { packingListService } = await import('./packingList.service');
    return packingListService.fetchGigPackingList('gig-1');
  };

  it('is the "Loose Items" card, after the kits, and says it is the gig\'s loose items', async () => {
    const result = await load(true);
    expect(result.kits.map((k: any) => k.kit.name)).toEqual(['Rack', 'Loose Items']);
    expect(result.top_level_kit_ids).toEqual(['rack', 'hidden']);
    expect(result.kits[1].kit.loose_for_gig_id).toBe('gig-1');
  });
  it('asks for which kit is the hidden one', async () => {
    const { createClient } = await import('../../utils/supabase/client');
    const client = createSupabaseMock({ gig_kit_assignments: assignments(true) }, { data: [], error: null });
    vi.mocked(createClient).mockReturnValue(client as any);
    const { packingListService } = await import('./packingList.service');
    await packingListService.fetchGigPackingList('gig-1');
    const select = (client.from.mock.results[0].value.select as any).mock.calls[0][0] as string;
    expect(select).toContain('loose_for_gig_id');
  });
  it('a kit that merely has that name is left as it was, in its place (no change for gigs without a hidden kit)', async () => {
    const result = await load(false);
    expect(result.kits.map((k: any) => k.kit.name)).toEqual(['Loose items', 'Rack']);
    expect(result.top_level_kit_ids).toEqual(['hidden', 'rack']);
  });
});

describe('packingListService.fetchGigPackingList: each kit line carries its id (Stage 3, so a line can be changed or removed)', () => {
  beforeEach(() => { vi.clearAllMocks(); vi.resetModules(); });
  it('puts the line\'s id on direct assets and "any" lines', async () => {
    const { createClient } = await import('../../utils/supabase/client');
    vi.mocked(createClient).mockReturnValue(createSupabaseMock({
      gig_kit_assignments: { data: [{ kit_id: 'hidden', notes: null, kit: { id: 'hidden', name: 'Loose items', tag_number: null, is_container: false, loose_for_gig_id: 'gig-1' } }], error: null },
      kit_flattened_cache: { data: [{ kit_id: 'hidden', asset_id: 'lot-1', total_quantity: 4 }], error: null },
      kit_components: { data: [
        { id: 'line-1', kit_id: 'hidden', asset_id: 'lot-1', equipment_item_id: null, quantity: 4, asset: { id: 'lot-1', manufacturer_model: 'XLR' }, item: null },
        { id: 'line-2', kit_id: 'hidden', asset_id: null, equipment_item_id: 'di', quantity: 2, asset: null, item: { id: 'di', manufacturer_model: 'DI Box' } },
      ], error: null },
      assets: { data: [{ id: 'lot-1', manufacturer_model: 'XLR' }], error: null },
      equipment_items: { data: [], error: null },
      gigs: { data: { title: 'G' }, error: null },
    }, { data: [], error: null }) as any);
    const { packingListService } = await import('./packingList.service');
    const result = await packingListService.fetchGigPackingList('gig-1');
    const kit = result.kits[0].kit;
    expect(kit.direct_assets.map((l: any) => [l.asset_id, l.line_id])).toEqual([['lot-1', 'line-1']]);
    expect(kit.any_lines.map((l: any) => [l.item_id, l.line_id])).toEqual([['di', 'line-2']]);
  });
});
