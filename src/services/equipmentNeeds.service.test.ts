import { describe, it, expect, vi } from 'vitest';
import { createClient } from '../utils/supabase/client';
import { loadEquipmentNeeds, needsOf } from './equipmentNeeds.service';

vi.mock('../utils/supabase/client', () => ({ createClient: vi.fn() }));

/** A query that filters rows by .in() and .eq(), like PostgREST. */
function table(rows: any[]) {
  let out = rows;
  const q: any = {
    select: () => q,
    in: (col: string, vals: any[]) => { out = out.filter((r) => vals.includes(r[col])); return q; },
    eq: (col: string, val: any) => { out = out.filter((r) => r[col] === val); return q; },
    then: (res: any, rej: any) => Promise.resolve({ data: out, error: null }).then(res, rej),
  };
  return q;
}

describe('loadEquipmentNeeds (#184)', () => {
  it('follows nested kits, maps units to items, and counts owned, available and in containers', async () => {
    const db: Record<string, any[]> = {
      kits: [
        { id: 'band', name: 'Full Band', is_container: false, organization_id: 'org' },
        { id: 'pa', name: 'Main PA', is_container: false, organization_id: 'org' },
        { id: 'box', name: 'XLR Cable Box', is_container: true, organization_id: 'org' },
      ],
      kit_components: [
        { kit_id: 'band', child_kit_id: 'pa', quantity: 1 },
        { kit_id: 'band', equipment_item_id: 'xlr', quantity: 4 },
        { kit_id: 'pa', equipment_item_id: 'k12', quantity: 2 },
        { kit_id: 'pa', asset_id: 'amp-1', quantity: 1 },
        { kit_id: 'box', asset_id: 'xlr-lot', quantity: 4 },
      ],
      assets: [{ id: 'amp-1', equipment_item_id: 'amp' }],
      equipment_items: [
        { id: 'k12', manufacturer_model: 'QSC K12.2', records: [{ id: 'k1', status: 'Active', tag_number: 'K1' }, { id: 'k2', status: 'Maintenance', tag_number: 'K2' }] },
        { id: 'amp', manufacturer_model: 'Amp', records: [{ id: 'amp-1', status: 'Active', tag_number: 'A1' }] },
        { id: 'xlr', manufacturer_model: 'XLR 50 ft', records: [{ id: 'xlr-lot', status: 'Active', quantity: 10 }] },
      ],
      kit_flattened_cache: [{ kit_id: 'box', asset_id: 'xlr-lot', total_quantity: 4 }],
      kit_flattened_item_cache: [],
    };
    vi.mocked(createClient).mockReturnValue({ from: (t: string) => table(db[t] ?? []) } as any);

    const data = await loadEquipmentNeeds(['band']);
    expect(Object.fromEntries([...needsOf(['band'], data)].map(([k, v]) => [k, v.total]))).toEqual({ k12: 2, amp: 1, xlr: 4 });
    expect(data.counts.get('k12')).toEqual({ name: 'QSC K12.2', owned: 2, available: 1, inMaintenance: 1, inContainers: 0 });
    expect(data.counts.get('xlr')).toEqual({ name: 'XLR 50 ft', owned: 10, available: 6, inMaintenance: 0, inContainers: 4 });
  });

  it('only Active pieces in a container come off what\'s free; containers are the viewing organization\'s', async () => {
    const db: Record<string, any[]> = {
      kits: [
        { id: 'pa', name: 'PA', is_container: false, organization_id: 'org-1' },
        { id: 'case', name: 'Case', is_container: true, organization_id: 'org-1' },
        { id: 'their-case', name: 'Their case', is_container: true, organization_id: 'org-2' },
      ],
      kit_components: [
        { kit_id: 'pa', equipment_item_id: 'k12', quantity: 2 },
        { kit_id: 'case', asset_id: 'k4', quantity: 1 },
        { kit_id: 'their-case', asset_id: 'k1', quantity: 1 },
      ],
      assets: [],
      equipment_items: [{ id: 'k12', manufacturer_model: 'QSC K12.2', records: [
        { id: 'k1', status: 'Active', tag_number: 'K1' }, { id: 'k2', status: 'Active', tag_number: 'K2' },
        { id: 'k3', status: 'Active', tag_number: 'K3' }, { id: 'k4', status: 'Maintenance', tag_number: 'K4' },
      ] }],
      kit_flattened_cache: [
        { kit_id: 'case', asset_id: 'k4', total_quantity: 1 },
        { kit_id: 'their-case', asset_id: 'k1', total_quantity: 1 },
      ],
      kit_flattened_item_cache: [],
    };
    vi.mocked(createClient).mockReturnValue({ from: (t: string) => table(db[t] ?? []) } as any);

    const data = await loadEquipmentNeeds(['pa'], 'org-1');
    // 3 Active; K4 is in a container but in Maintenance, so it doesn't take one off; org-2's case isn't counted.
    expect(data.counts.get('k12')).toEqual({ name: 'QSC K12.2', owned: 4, available: 3, inMaintenance: 1, inContainers: 1 });
  });

  it('counts kits that aren\'t in the kits table: what a gig had added at pack-out (#185)', async () => {
    const queried: string[][] = [];
    const db: Record<string, any[]> = {
      kits: [{ id: 'pa', name: 'Main PA', is_container: false, organization_id: 'org' }],
      kit_components: [{ kit_id: 'pa', equipment_item_id: 'k12', quantity: 2 }],
      assets: [],
      equipment_items: [{ id: 'k12', manufacturer_model: 'QSC K12.2', records: [{ id: 'k1', status: 'Active', tag_number: 'K1' }, { id: 'k2', status: 'Active', tag_number: 'K2' }, { id: 'k3', status: 'Active', tag_number: 'K3' }] }],
    };
    vi.mocked(createClient).mockReturnValue({ from: (t: string) => {
      const q = table(db[t] ?? []);
      const inner = q.in;
      q.in = (col: string, vals: any[]) => { if (t === 'kits') queried.push(vals); return inner(col, vals); };
      return q;
    } } as any);

    const extra = {
      kits: [{ id: 'loose:g1', name: 'Added at pack-out', is_container: false }],
      lines: new Map([['loose:g1', [{ asset_id: 'k3', quantity: 1 }]]]),
      assetItem: new Map([['k3', 'k12']]),
    };
    const data = await loadEquipmentNeeds(['pa'], 'org', extra);
    expect(queried.flat()).toEqual(['pa']);
    expect(needsOf(['pa', 'loose:g1'], data).get('k12')).toEqual({ total: 3, kits: [{ kit_name: 'Main PA', quantity: 2 }, { kit_name: 'Added at pack-out', quantity: 1 }] });
    expect(data.counts.get('k12')).toMatchObject({ owned: 3, available: 3 });
  });
});

// #242 item 7: each lot's size, a written-off lot at 0, for "asks for 6, lot has 4".
describe('loadEquipmentNeeds: lot sizes (#242)', () => {
  it('keeps each lot\'s size, a written-off lot at 0, and none for units', async () => {
    const db: Record<string, any[]> = {
      kits: [{ id: 'pa', name: 'PA', is_container: false, organization_id: 'org' }],
      kit_components: [
        { kit_id: 'pa', asset_id: 'xlr-lot', quantity: 6 },
        { kit_id: 'pa', asset_id: 'dmx-lot', quantity: 2 },
        { kit_id: 'pa', asset_id: 'amp-1', quantity: 1 },
      ],
      assets: [{ id: 'xlr-lot', equipment_item_id: 'xlr' }, { id: 'dmx-lot', equipment_item_id: 'dmx' }, { id: 'amp-1', equipment_item_id: 'amp' }],
      equipment_items: [
        { id: 'xlr', manufacturer_model: 'XLR', records: [{ id: 'xlr-lot', status: 'Active', quantity: 4 }] },
        { id: 'dmx', manufacturer_model: 'DMX', records: [{ id: 'dmx-lot', status: 'Missing', quantity: 5, retired_on: '2026-10-09' }] },
        { id: 'amp', manufacturer_model: 'Amp', records: [{ id: 'amp-1', status: 'Active', tag_number: 'A1' }] },
      ],
      kit_flattened_cache: [],
      kit_flattened_item_cache: [],
    };
    vi.mocked(createClient).mockReturnValue({ from: (t: string) => table(db[t] ?? []) } as any);
    const data = await loadEquipmentNeeds(['pa'], 'org');
    expect(data.lotHas).toEqual(new Map([['xlr-lot', 4], ['dmx-lot', 0]]));
  });
});

// Stage 3: whatever prints where a shortage comes from names a gig's loose items by the gig.
describe('loadEquipmentNeeds: a gig\'s loose-items kit (Stage 3)', () => {
  it('is named "Loose items (<gig title>)" wherever a shortage names its kits', async () => {
    const db: Record<string, any[]> = {
      kits: [
        { id: 'pa', name: 'Main PA', is_container: false, organization_id: 'org', loose_for_gig_id: null, gig: null },
        { id: 'hidden', name: 'Loose items', is_container: false, organization_id: 'org', loose_for_gig_id: 'g1', gig: { title: 'Spring Gala' } },
      ],
      kit_components: [
        { kit_id: 'pa', asset_id: 'xlr-lot', quantity: 4 },
        { kit_id: 'hidden', asset_id: 'xlr-lot', quantity: 4 },
      ],
      assets: [{ id: 'xlr-lot', equipment_item_id: 'xlr' }],
      equipment_items: [{ id: 'xlr', manufacturer_model: 'XLR 50 ft', records: [{ id: 'xlr-lot', status: 'Active', quantity: 6 }] }],
      kit_flattened_cache: [], kit_flattened_item_cache: [],
    };
    vi.mocked(createClient).mockReturnValue({ from: (t: string) => table(db[t] ?? []) } as any);
    const data = await loadEquipmentNeeds(['pa', 'hidden']);
    expect(data.ctx.kits.get('hidden')?.name).toBe('Loose items (Spring Gala)');
    expect(data.ctx.kits.get('pa')?.name).toBe('Main PA');
    const need = needsOf(['pa', 'hidden'], data).get('xlr')!;
    expect(need.kits.map((k) => k.kit_name)).toEqual(['Main PA', 'Loose items (Spring Gala)']);
  });
  it('asks for the gig\'s title along with the kit', async () => {
    const selects: string[] = [];
    vi.mocked(createClient).mockReturnValue({
      from: (t: string) => { const q: any = table([]); const sel = q.select; q.select = (s: string) => { if (t === 'kits') selects.push(s); return sel(); }; return q; },
    } as any);
    await loadEquipmentNeeds(['hidden']);
    expect(selects[0]).toContain('loose_for_gig_id');
    expect(selects[0]).toContain('title');
  });
});

