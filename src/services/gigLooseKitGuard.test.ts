import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Stage 3: each organization's hidden per-gig kit (kits.loose_for_gig_id) holds a gig's own loose items. It must never
// show in kit lists, pickers, nesting or counts, yet must be part of packing, conflicts and equipment needs. So every
// place that reads kits (or a gig's kit assignments) says which: it filters the hidden kit out (excludeGigLooseKits, or
// loose_for_gig_id in the statement) or carries `// includes gig-loose kits` on a line just above it.
const ROOTS = [join(__dirname, '..'), join(__dirname, '..', '..', 'supabase', 'functions')];
const MARKER = '// includes gig-loose kits';

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'test' || name === 'node_modules' ? [] : sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.|database\.types|\.d\.ts/.test(name) ? [path] : [];
  });
}

// What reads kits: the table, a gig's assignments of them, and every embed of either (alias:fk(, concatenated strings too).
const READS = [
  /from\(\s*['"](kits|gig_kit_assignments)['"]\s*\)/g,
  /\b(?:getRecord|listRecords)(?:<[^>]*>)?\(\s*['"](kits|gig_kit_assignments)['"]/g,
  /(?::|(?<![.\w]))(?:kits|gig_kit_assignments)(?:![\w]+)?\(/g,
];

/** The text of the statement a read starts: up to the next semicolon, at most 1500 characters. */
function statementFrom(text: string, start: number): string {
  const end = text.indexOf(';', start);
  return text.slice(start, end === -1 || end - start > 1500 ? start + 1500 : end);
}

export function undecidedKitReads(text: string): string[] {
  const lines = text.split('\n');
  const lineStarts: number[] = [];
  lines.reduce((pos, l) => { lineStarts.push(pos); return pos + l.length + 1; }, 0);
  const lineOf = (index: number) => lineStarts.findIndex((s, i) => s <= index && (i === lines.length - 1 || lineStarts[i + 1] > index));
  const seen = new Set<number>();
  const out: string[] = [];
  for (const re of READS) {
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const line = lineOf(m.index);
      if (seen.has(line)) continue;
      seen.add(line);
      // The statement, and a little before it (a wrapper such as excludeGigLooseKits( ... ) starts earlier).
      const statement = text.slice(Math.max(0, m.index - 120), m.index) + statementFrom(text, m.index);
      if (/loose_for_gig_id|excludeGigLooseKits/.test(statement)) continue;
      // A plain write (insert, update, delete or upsert before any select) acts on rows by id; the database rules guard the hidden kit.
      const written = /\.(insert|update|delete|upsert)\(/.exec(statement);
      if (written && !/\.select\(/.test(statement.slice(0, written.index))) continue;
      const above = lines.slice(Math.max(0, line - 3), line + 1).join('\n');
      // A marker above the statement covers the embeds inside it too.
      if (above.includes(MARKER) || text.slice(text.lastIndexOf(';', m.index) + 1, m.index).includes(MARKER)) continue;
      out.push(`line ${line + 1}: ${lines[line].trim().slice(0, 110)}`);
    }
  }
  return out;
}

describe('gig-loose kits are decided at every kit read (Stage 3)', () => {
  it('the check flags an undecided read and lets filtered or marked ones through', () => {
    expect(undecidedKitReads("supabase.from('kits').select('id').eq('organization_id', o);")).toHaveLength(1);
    expect(undecidedKitReads("supabase.from('gig_kit_assignments').select('kit_id');")).toHaveLength(1);
    expect(undecidedKitReads("'id, kit:kits(id, name)'")).toHaveLength(1);
    expect(undecidedKitReads("'id, asset:asset_id(id), kit_assignments:gig_kit_assignments(*)'")).toHaveLength(1);
    expect(undecidedKitReads("'id, ' + 'kit:kits!inner(id, loose_for_gig_id)'")).toEqual([]);
    expect(undecidedKitReads("excludeGigLooseKits(supabase.from('kits').select('id'));")).toEqual([]);
    expect(undecidedKitReads("supabase.from('kits').select('id').is('loose_for_gig_id', null);")).toEqual([]);
    expect(undecidedKitReads("// includes gig-loose kits: the packing list\nsupabase.from('gig_kit_assignments').select('kit_id');")).toEqual([]);
    expect(undecidedKitReads("supabase.from('kits').insert({ name });")).toEqual([]);
    expect(undecidedKitReads("supabase.from('kits').delete().eq('id', kit.id);")).toEqual([]);
    expect(undecidedKitReads("queryKeys.kits(organizationId)")).toEqual([]);
    expect(undecidedKitReads("const hasKits(x) = 1")).toEqual([]);
    expect(undecidedKitReads("const x = getRecord<any>('kits', id, { select: '*' });")).toHaveLength(1);
  });

  it('every kit read in src and the edge functions filters the hidden kit or says it includes it', () => {
    const hits: string[] = [];
    for (const root of ROOTS) {
      for (const file of sources(root)) {
        for (const h of undecidedKitReads(readFileSync(file, 'utf8'))) hits.push(`${file.slice(root.length + 1)} ${h}`);
      }
    }
    expect(hits).toEqual([]);
  });
});
