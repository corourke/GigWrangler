import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// #529: a unit or lot has no category, name or insurance class of its own: they are its item's. So no
// query or write to `assets` may name them except inside the item's own embed (equipment_items(...)).
const ROOT = join(__dirname, '..');
const NAMES = /\b(category|manufacturer_model|insurance_class|type)\b/;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'test' ? [] : sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.|database\.types/.test(name) ? [path] : [];
  });
}

/** The text between the parentheses that open at `open` (balanced). */
function inParens(text: string, open: number): string {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return text.slice(open + 1, i);
  }
  return text.slice(open + 1);
}

/** What each read or write of `assets` names: an embed's list, or the select / insert / update that follows from('assets'). */
function assetStatements(text: string): string[] {
  const out: string[] = [];
  const clean = (t: string) => t.replace(/\$\{ITEM_EMBED\}/g, '').replace(/item:equipment_items(!inner)?\([^)]*\)/g, '');
  // Every way an embed names the assets table: assets(, asset:assets(, asset:asset_id(, asset_id(, assets!fk(, and the
  // same inside a select string built from pieces ('...' + '...'; the parentheses still balance).
  const embed = /(?::|\b)(?:assets|asset_id)(?:![\w]+)?\(/g;
  for (let m = embed.exec(text); m; m = embed.exec(text)) out.push(clean(inParens(text, m.index + m[0].length - 1)));
  const table = /from\('assets'\)/g;
  for (let m = table.exec(text); m; m = table.exec(text)) {
    const rest = text.slice(m.index + m[0].length, m.index + m[0].length + 600);
    const call = /\.(select|insert|update)\(/.exec(rest);
    if (call) out.push(clean(inParens(rest, call.index + call[0].length - 1)));
  }
  return out;
}

describe('equipment records carry no item text (#529)', () => {
  it('the check itself flags a record read or write that names them, and lets the item\'s own embed through', () => {
    const flagged = (code: string) => assetStatements(code).some((s) => NAMES.test(s));
    expect(flagged("supabase.from('assets').select('id, category')")).toBe(true);
    expect(flagged("kit_components(asset:assets(id, manufacturer_model))")).toBe(true);
    expect(flagged("'scanned_by_user:users(first_name), asset:asset_id(equipment_item_id, tag_number, manufacturer_model, quantity)'")).toBe(true);
    expect(flagged("'id, ' + 'asset:asset_id(tag_number, ' + 'category)'")).toBe(true);
    expect(flagged("'id, asset_id(category)'")).toBe(true);
    expect(flagged("'id, asset:assets!inventory_tracking_asset_id_fkey(id, insurance_class)'")).toBe(true);
    expect(flagged("'id, asset:asset_id(id, item:equipment_items(category, manufacturer_model))'")).toBe(false);
    expect(flagged("'id, asset:asset_id(id, tag_number)'")).toBe(false);
    expect(flagged("supabase.from('assets').insert({ insurance_class: 'A' })")).toBe(true);
    expect(flagged("supabase.from('assets').select('id, item:equipment_items(category, manufacturer_model)')")).toBe(false);
    expect(flagged("asset:assets(*, ${ITEM_EMBED})")).toBe(false);
    expect(flagged("supabase.from('equipment_items').select('category').order('manufacturer_model')")).toBe(false);
  });

  it('no query or write names the item\'s category, name or insurance class on assets', () => {
    const hits: string[] = [];
    for (const file of sources(ROOT)) {
      for (const statement of assetStatements(readFileSync(file, 'utf8'))) {
        const match = statement.match(NAMES);
        if (match) hits.push(`${file.slice(ROOT.length + 1)}: ${match[0]} in "${statement.slice(0, 90).replace(/\s+/g, ' ')}"`);
      }
    }
    expect(hits).toEqual([]);
  });
});
