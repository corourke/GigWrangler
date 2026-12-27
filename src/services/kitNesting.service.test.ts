import { describe, it, expect, vi } from 'vitest';
import { createClient } from '../utils/supabase/client';
import { getKitNesting } from './kitNesting.service';
import { includedKits } from '../utils/kitNesting';

vi.mock('../utils/supabase/client', () => ({ createClient: vi.fn() }));

function table(rows: any[]) {
  let out = rows;
  const q: any = {
    select: () => q,
    in: (col: string, vals: any[]) => { out = out.filter((r) => vals.includes(r[col])); return q; },
    eq: (col: string, val: any) => { out = out.filter((r) => r[col] === val); return q; },
    is: (col: string, val: any) => { out = out.filter((r) => (r[col] ?? null) === val); return q; },
    not: (col: string, _op: string, val: any) => { out = out.filter((r) => r[col] !== val); return q; },
    then: (res: any, rej: any) => Promise.resolve({ data: out, error: null }).then(res, rej),
  };
  return q;
}
const clientWith = (db: Record<string, any[]>) => vi.mocked(createClient).mockReturnValue({ from: (t: string) => table(db[t] ?? []) } as any);

describe('getKitNesting (#494)', () => {
  it('reads the organization\'s kit names and child-kit links, ignoring other organizations and equipment lines', async () => {
    clientWith({
      kits: [{ id: 'a', name: 'Stage Rack', organization_id: 'org' }, { id: 'b', name: 'Power Case', organization_id: 'org' }, { id: 'z', name: 'Other', organization_id: 'other' }],
      kit_components: [
        { kit_id: 'a', child_kit_id: 'b' },
        { kit_id: 'a', child_kit_id: null, asset_id: 'x' },
        { kit_id: 'z', child_kit_id: 'b' },
      ],
    });
    const { links, names } = await getKitNesting('org');
    expect(includedKits('a', links).map((k) => k.id)).toEqual(['b']);
    expect(links.has('z')).toBe(false);
    expect(names.get('b')).toBe('Power Case');
    expect(names.has('z')).toBe(false);
  });

  it('gives no nesting, instead of throwing, when the read fails', async () => {
    vi.mocked(createClient).mockImplementation(() => { throw new Error('down'); });
    const { links, names } = await getKitNesting('org');
    expect(links.size).toBe(0);
    expect(names.size).toBe(0);
  });
});
