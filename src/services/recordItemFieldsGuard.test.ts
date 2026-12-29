import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

// A unit or lot (an `assets` row) no longer carries its category, name, type or insurance class: they are
// its item's (#529). A select that asks the record for them by name fails, and one that takes `*` and no item
// leaves them empty, so a screen that reads them shows blanks. A read of records has to bring the item with
// it (ITEM_EMBED) and pass the rows through withItemFields, or say on the line that something else merges them.

const ITEM_FIELD_NAMES = ['category', 'manufacturer_model', 'type', 'insurance_class'];
const MARK = 'item fields merged';

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' || name === 'test' ? [] : sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.|database\.types|\.d\.ts/.test(name) ? [path] : [];
  });
}

/** The text between the parenthesis that opens at `open` and its match. */
function balanced(text: string, open: number): string {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '(') depth++;
    if (text[i] === ')' && --depth === 0) return text.slice(open + 1, i);
  }
  return text.slice(open + 1);
}

/** The top level of a select list: whatever sits inside a nested embed is dropped. */
function topLevel(body: string): string {
  let depth = 0;
  let out = '';
  for (const ch of body) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (depth === 0) out += ch;
  }
  return out;
}

function problem(body: string): string | null {
  const top = topLevel(body);
  const named = ITEM_FIELD_NAMES.filter((f) => new RegExp(`(^|[\\s,])${f}(\\s*,|\\s*$)`).test(top));
  if (named.length) return `asks the record for ${named.join(', ')}`;
  const wantsAll = /(^|[\s,])\*(\s*,|\s*$)/.test(top);
  if (wantsAll && !/ITEM_EMBED|\$\{embed\}|item:equipment_items/.test(body)) return 'takes * and no item';
  return null;
}

/** Every read of assets rows in a source: `.from('assets').select(...)` and an `assets(...)` embed. */
export function recordReads(text: string): { line: number; body: string; marked: boolean }[] {
  const out: { line: number; body: string; marked: boolean }[] = [];
  const lines = text.split('\n');
  const lineOf = (index: number) => text.slice(0, index).split('\n').length;
  const add = (index: number, body: string) => {
    const line = lineOf(index);
    out.push({ line, body, marked: lines.slice(Math.max(0, line - 3), line).some((l) => l.includes(MARK)) });
  };
  for (const m of text.matchAll(/from\('assets'\)(?: as any)?\s*\.select\(/g)) {
    add(m.index!, balanced(text, m.index! + m[0].length - 1));
  }
  for (const m of text.matchAll(/(?<![.\w])(?:\w+:)?assets(?:!\w+)?\(/g)) {
    add(m.index!, balanced(text, m.index! + m[0].length - 1));
  }
  return out;
}

describe('a read of unit and lot rows brings their item with it', () => {
  it('the check flags a record read that leaves the item fields empty', () => {
    const flagged = (code: string) => recordReads(code).map((r) => problem(r.body));
    expect(flagged("supabase.from('assets').select('id, category, quantity')")).toEqual(['asks the record for category']);
    expect(flagged("select('id, records:assets(*)')")).toEqual(['takes * and no item']);
    expect(flagged("select('id, asset:assets(id, manufacturer_model, quantity)')")).toEqual(['asks the record for manufacturer_model']);
    expect(flagged("select(`*, asset:assets(*, ${ITEM_EMBED})`)")).toEqual([null]);
    expect(flagged("supabase.from('assets').select('id, item:equipment_items(category, type)')")).toEqual([null]);
    expect(flagged("select('item:equipment_items(id, records:assets(quantity, status))')")).toEqual([null]);
    expect(flagged("select('kit_id, asset:assets(tag_number, item:equipment_items(manufacturer_model))')")).toEqual([null]);
  });

  it('no select in src or the edge functions leaves a record without them', () => {
    const root = process.cwd();
    const hits: string[] = [];
    for (const dir of ['src', 'supabase/functions']) {
      for (const file of sources(join(root, dir))) {
        for (const r of recordReads(readFileSync(file, 'utf8'))) {
          const why = problem(r.body);
          if (why && !r.marked) hits.push(`${relative(root, file)}:${r.line} ${why}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });
});
