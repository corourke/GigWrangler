import type { ChangeView } from './offlineSync.service';
import { describeGigLists } from './listDiagnostic';

const STATE_LABEL: Record<ChangeView['state'], string> = {
  waiting: 'waiting', failed: 'failed', 'other-account': 'other account', 'signed-out': 'signed out',
};

const age = (ms: number) => {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h` : `${Math.round(hours / 24)} days`;
};

const short = (id: unknown) => (typeof id === 'string' && id ? id.slice(0, 8) : '-');

/**
 * Text to copy and send when scans are stuck: counts by state and kind, how old, how many tries, the database's error codes and
 * the connection and sign-in state. It has no names, notes or error messages (only codes), and gigs by the first characters of
 * their id, so it is safe to paste anywhere.
 */
export function buildDiagnostic(changes: readonly ChangeView[], env: { now: number; online: boolean; signedIn: boolean; lists?: readonly any[] }): string {
  const count = <K extends string>(keys: K[]) => keys.reduce<Record<string, number>>((m, k) => ({ ...m, [k]: (m[k] ?? 0) + 1 }), {});
  const byState = count(changes.map((c) => c.state));
  const byType = count(changes.map((c) => c.item.type));
  const lines = ['Pending scans', `online: ${env.online ? 'yes' : 'no'}`, `signed in: ${env.signedIn ? 'yes' : 'no'}`, `changes: ${changes.length}`];
  for (const state of Object.keys(STATE_LABEL) as ChangeView['state'][]) if (byState[state]) lines.push(`${STATE_LABEL[state]}: ${byState[state]}`);
  for (const [type, n] of Object.entries(byType)) lines.push(`${type}: ${n}`);
  if (changes.length > 0) lines.push(`oldest: ${age(env.now - Math.min(...changes.map((c) => c.item.timestamp)))}`);

  const codes = count(changes.map((c) => (c.item.last_error ?? '').match(/^([0-9A-Z]{5}):/)?.[1] ?? '').filter(Boolean) as string[]);
  if (Object.keys(codes).length > 0) lines.push(`error codes: ${Object.entries(codes).map(([code, n]) => `${code} x${n}`).join(', ')}`);
  const transport = changes.filter((c) => (c.item.transport_failures ?? 0) > 0).length;
  if (transport > 0) lines.push(`changes with failed requests: ${transport}`);

  const gigs = count(changes.map((c) => short(c.item.payload?.gig_id)));
  lines.push(`gigs: ${Object.entries(gigs).map(([id, n]) => `${id} x${n}`).join(', ') || '-'}`);
  for (const c of changes) {
    lines.push(`- ${c.item.type} ${STATE_LABEL[c.state]} attempts ${c.item.attempts ?? 0}, age ${age(env.now - c.item.timestamp)}, gig ${short(c.item.payload?.gig_id)}`);
  }
  if (env.lists?.length) lines.push('', 'Lists on this phone', ...describeGigLists(env.lists, env.now, 10, changes));
  return lines.join('\n');
}
