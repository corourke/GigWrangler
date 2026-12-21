#!/usr/bin/env node
// After `supabase db push`, every migration in supabase/migrations must show as applied on the remote.
// Reads the output of `supabase migration list --linked` on stdin; exits 1 and names what is missing
// (and on anything it cannot read). A row counts only when its Local and Remote columns both hold the version.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Versions (the leading number) of the migration files, in order. */
export function migrationVersions(files) {
  return files.map((f) => /^(\d+)_.*\.sql$/.exec(f)?.[1]).filter(Boolean).sort();
}

/** The versions not applied on the remote according to the list output; fails closed. */
export function missingMigrations(listOutput, versions) {
  if (versions.length === 0) return ['(no migrations found)'];
  const applied = new Set();
  // A cell may be wrapped (CLI v3 prints a markdown table with backticks; quotes and colour codes too).
  const clean = (cell) => cell.replace(/\u001b\[[0-9;]*m/g, '').replace(/^[\s`'"]+|[\s`'"]+$/g, '');
  for (const line of String(listOutput).split('\n')) {
    const cols = line.split('|').map(clean);
    if (line.trim().startsWith('|')) cols.shift(); // a leading pipe makes an empty first cell
    if (cols.length >= 2 && /^\d+$/.test(cols[0]) && cols[0] === cols[1]) applied.add(cols[0]);
  }
  return versions.filter((v) => !applied.has(v));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = join(fileURLToPath(import.meta.url), '..', '..', 'supabase', 'migrations');
  const versions = migrationVersions(readdirSync(dir));
  const missing = missingMigrations(readFileSync(0, 'utf8'), versions);
  if (missing.length > 0) {
    console.error(`Not applied on the remote: ${missing.join(', ')}`);
    process.exit(1);
  }
  console.log(`All ${versions.length} migrations are applied on the remote.`);
}
