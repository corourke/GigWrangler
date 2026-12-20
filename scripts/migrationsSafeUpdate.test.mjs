import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// The hosted database rejects an UPDATE or DELETE with no WHERE (the safeupdate extension), but the plain
// Postgres the SQL tests run on does not, so such a statement passes CI and fails on dev. Every migration
// from FIRST_CHECKED on is read for one. (Older migrations already ran.)
const FIRST_CHECKED = '20261221000000';
const DIR = join(import.meta.dirname, '..', 'supabase', 'migrations');

/** Statements that start UPDATE <table> SET or DELETE FROM <table> and have no WHERE of their own. */
export function statementsWithoutWhere(sql) {
  const text = sql
    .replace(/--[^\n]*/g, '')        // comments
    .replace(/'(?:[^']|'')*'/g, "''"); // string contents
  const found = [];
  const re = /\b(?:UPDATE\s+(?:ONLY\s+)?[\w."]+(?:\s+(?:AS\s+)?\w+)?\s+SET\b|DELETE\s+FROM\s+(?:ONLY\s+)?[\w."]+)/gi;
  let m;
  while ((m = re.exec(text))) {
    if (/\bDO\s+$/i.test(text.slice(Math.max(0, m.index - 4), m.index))) continue;
    let depth = 0;
    let hasWhere = false;
    for (let i = m.index; i < text.length && !(text[i] === ';' && depth <= 0); i++) {
      if (text[i] === '(') depth++;
      else if (text[i] === ')') depth--;
      else if (depth === 0 && /^WHERE\b/i.test(text.slice(i, i + 6)) && !/\w/.test(text[i - 1] ?? ' ')) { hasWhere = true; break; }
    }
    if (!hasWhere) found.push(text.slice(m.index, m.index + 80).replace(/\s+/g, ' '));
  }
  return found;
}

describe('statementsWithoutWhere', () => {
  it('flags an UPDATE or DELETE with no WHERE', () => {
    expect(statementsWithoutWhere('UPDATE public.t SET a = 1;')).toHaveLength(1);
    expect(statementsWithoutWhere('DELETE FROM public.t;')).toHaveLength(1);
    expect(statementsWithoutWhere('BEGIN UPDATE t SET a = (SELECT 1 FROM u WHERE u.x = 1); END')).toHaveLength(1);
  });
  it('lets the ones with a WHERE through, and what only looks like one', () => {
    expect(statementsWithoutWhere('UPDATE public.t SET a = 1 WHERE id;')).toEqual([]);
    expect(statementsWithoutWhere('DELETE FROM t USING u WHERE t.id = u.id;')).toEqual([]);
    expect(statementsWithoutWhere('INSERT INTO t VALUES (1) ON CONFLICT (a) DO UPDATE SET b = 1;')).toEqual([]);
    expect(statementsWithoutWhere('x uuid REFERENCES u(id) ON DELETE SET NULL ON UPDATE CASCADE')).toEqual([]);
    expect(statementsWithoutWhere('SELECT 1 FROM t FOR UPDATE;')).toEqual([]);
    expect(statementsWithoutWhere("-- UPDATE t SET a = 1;\nSELECT 'DELETE FROM t';")).toEqual([]);
  });
});

describe('migrations and the hosted database', () => {
  const files = readdirSync(DIR).filter((f) => f.endsWith('.sql') && f.slice(0, 14) >= FIRST_CHECKED).sort();
  it.each(files)('%s has no UPDATE or DELETE without a WHERE', (file) => {
    expect(statementsWithoutWhere(readFileSync(join(DIR, file), 'utf8'))).toEqual([]);
  });
});
