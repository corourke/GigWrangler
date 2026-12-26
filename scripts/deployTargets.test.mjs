import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { missingMigrations, migrationVersions } from './checkMigrationsApplied.mjs';

const root = join(import.meta.dirname, '..');
const lines = (file) => readFileSync(join(root, file), 'utf8').split('\n')
  .map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

// On CLI v3 a database command with no target goes to the LOCAL stack when one is running (a prod
// deploy once applied its migrations there and carried on). Every one names where it goes.
describe.each(['deploy_prod.sh', 'deploy_dev.sh'])('%s names the target of every database command', (file) => {
  const db = lines(file).filter((l) => /^supabase (db (push|dump|pull|reset)|migration (list|up|repair))\b/.test(l));
  it('has database commands to check', () => expect(db.length).toBeGreaterThan(0));
  it.each(db)('%s', (line) => expect(line).toMatch(/--(linked|db-url)\b/));
});

describe('deploy_prod.sh', () => {
  const script = readFileSync(join(root, 'deploy_prod.sh'), 'utf8');
  it('pushes migrations to the linked project, answering the CLI\'s prompt', () => {
    expect(script).toMatch(/^supabase db push --linked --yes$/m);
  });
  it('checks after the push that every migration is applied on the remote, before anything else is deployed', () => {
    const push = script.indexOf('supabase db push');
    const check = script.indexOf('checkMigrationsApplied.mjs');
    expect(check).toBeGreaterThan(push);
    expect(check).toBeLessThan(script.indexOf('supabase functions deploy'));
    expect(script).toMatch(/supabase migration list --linked/);
  });
});

describe('migrationVersions', () => {
  it('reads the version from each migration file name, in order', () => {
    expect(migrationVersions(['20261221000000_a.sql', '20261217310000_b.sql', 'README.md'])).toEqual(['20261217310000', '20261221000000']);
  });
});

describe('missingMigrations', () => {
  const list = (rows) => ['   Local          | Remote         | Time (UTC)', '  ---------------|----------------|---------------------', ...rows].join('\n');
  const both = (v) => `   ${v} | ${v} | 2026-12-17 31:00:00`;
  it('is empty when every local migration is on the remote', () => {
    expect(missingMigrations(list([both('20261217310000'), both('20261221000000')]), ['20261217310000', '20261221000000'])).toEqual([]);
  });
  it('names a migration that is only local', () => {
    expect(missingMigrations(list([both('20261217310000'), '   20261221000000 |                | 2026-12-21 00:00:00']), ['20261217310000', '20261221000000']))
      .toEqual(['20261221000000']);
  });
  it('names one that is missing from the list entirely', () => {
    expect(missingMigrations(list([both('20261217310000')]), ['20261217310000', '20261221000000'])).toEqual(['20261221000000']);
  });
  it('does not count a remote-only row, or a row where the sides differ', () => {
    expect(missingMigrations(list(['                | 20261221000000 | 2026-12-21 00:00:00', '   20261221000000 | 20261217310000 | x']), ['20261221000000']))
      .toEqual(['20261221000000']);
  });
  it('fails closed on empty or unreadable output', () => {
    expect(missingMigrations('', ['20261221000000'])).toEqual(['20261221000000']);
    expect(missingMigrations('Cannot connect to the Docker daemon', ['20261221000000'])).toEqual(['20261221000000']);
  });
  it('ignores colour codes', () => {
    expect(missingMigrations(list([`\u001b[32m   20261221000000 | 20261221000000 | t\u001b[0m`]), ['20261221000000'])).toEqual([]);
  });
  // CLI v3 prints the table as markdown, each cell wrapped in backticks.
  const v3 = (rows) => ['| Local | Remote | Time (UTC) |', '|---|---|---|', ...rows].join('\n');
  const v3both = (v) => `| \`${v}\` | \`${v}\` | \`2026-12-17 31:00:00\` |`;
  it('reads a v3 table with backticks round every cell', () => {
    expect(missingMigrations(v3([v3both('20261217310000'), v3both('20261221000000')]), ['20261217310000', '20261221000000'])).toEqual([]);
  });
  it('names a backtick-wrapped row that is missing on the remote', () => {
    expect(missingMigrations(v3([v3both('20261217310000'), '| `20261221000000` | | `2026-12-21 00:00:00` |']), ['20261217310000', '20261221000000']))
      .toEqual(['20261221000000']);
    expect(missingMigrations(v3([v3both('20261217310000')]), ['20261217310000', '20261221000000'])).toEqual(['20261221000000']);
  });
  it('still reads the plain v2 table, and quotes or a dim colour round a cell', () => {
    expect(missingMigrations(list([both('20261221000000')]), ['20261221000000'])).toEqual([]);
    expect(missingMigrations(v3(['| "20261221000000" | \'20261221000000\' | t |']), ['20261221000000'])).toEqual([]);
    expect(missingMigrations(v3([`| \u001b[2m\`20261221000000\`\u001b[0m | \`20261221000000\` | t |`]), ['20261221000000'])).toEqual([]);
  });
  it('v3 header and divider rows never count, and garbled output still fails closed', () => {
    expect(missingMigrations(v3([]), ['20261221000000'])).toEqual(['20261221000000']);
    expect(missingMigrations('| `` | `` | `` |', ['20261221000000'])).toEqual(['20261221000000']);
  });
  it('with no local migrations at all, fails closed', () => {
    expect(missingMigrations(list([]), [])).toEqual(['(no migrations found)']);
  });
});
