import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

// PostgREST refuses an embed when two relationships join the same pair of tables ("Could not embed because more than one
// relationship was found"). kit_components has two foreign keys to kits (kit_id and child_kit_id), so a select that embeds
// `kit_components(` from kits, or `kits(` from kit_components, must name the one it means (`kit_components!kit_assets_kit_id_fkey(`).
// An assignment's kit (`kit:kits(` under gig_kit_assignments) has a single relationship and is the one bare form allowed.
// A caller that catches the error and carries on hides it, so the form is checked here, where no database is needed.

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' || name === 'test' ? [] : sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.|database\.types|\.d\.ts/.test(name) ? [path] : [];
  });
}

/** Bare embeds of the two tables that are joined twice: `kit_components(` anywhere, and `kits(` unless it is the assignment's `kit:kits(`. */
export function ambiguousEmbeds(text: string): string[] {
  const out: string[] = [];
  const re = /(?<![.\w!])(?:(\w+):)?(kit_components|kits)\(/g;
  const lines = text.split('\n');
  const starts: number[] = [];
  lines.reduce((pos, l) => { starts.push(pos); return pos + l.length + 1; }, 0);
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const [, alias, table] = m;
    if (table === 'kits' && alias === 'kit') continue;
    const line = starts.findIndex((s, i) => s <= m!.index && (i === starts.length - 1 || starts[i + 1] > m!.index));
    out.push(`line ${line + 1}: ${lines[line].trim().slice(0, 100)}`);
  }
  return out;
}

describe('embeds of kits and kit_components name their relationship', () => {
  it('the check flags a bare embed and passes a named one', () => {
    expect(ambiguousEmbeds("select('id, lines:kit_components(id)')")).toHaveLength(1);
    expect(ambiguousEmbeds("select('id, kit_components(id)')")).toHaveLength(1);
    expect(ambiguousEmbeds("select('id, child:kits(id)')")).toHaveLength(1);
    expect(ambiguousEmbeds("select('id, lines:kit_components!kit_assets_kit_id_fkey(id)')")).toEqual([]);
    expect(ambiguousEmbeds("select('kit_id, kit:kits(id, name)')")).toEqual([]);
    expect(ambiguousEmbeds("select('kit_id, kit:kits!inner(id, name)')")).toEqual([]);
    expect(ambiguousEmbeds('queryKeys.kits(orgId)')).toEqual([]);
  });

  it('no select in src or the edge functions embeds them bare', () => {
    const root = process.cwd();
    const hits: string[] = [];
    for (const dir of ['src', 'supabase/functions']) {
      for (const file of sources(join(root, dir))) {
        for (const h of ambiguousEmbeds(readFileSync(file, 'utf8'))) hits.push(`${relative(root, file)} ${h}`);
      }
    }
    expect(hits).toEqual([]);
  });
});
