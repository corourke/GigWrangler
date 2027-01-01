import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';

// Which screen files a page load starts downloading at boot (#453): the one the address is about to show, and only for a
// browser that already holds a saved sign-in.
const loaded = vi.hoisted(() => ({ list: vi.fn(), mobileList: vi.fn(), dashboard: vi.fn() }));
vi.mock('../components/GigListScreen', () => { loaded.list(); return { default: () => null }; });
vi.mock('../components/mobile/MobileGigList', () => { loaded.mobileList(); return { default: () => null }; });
vi.mock('../components/Dashboard', () => { loaded.dashboard(); return { default: () => null }; });

import { prefetchForUrl, hasSavedSession, isLandingPath } from './prefetch';

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('hasSavedSession: only whether a sign-in is stored, never what it holds', () => {
  it('is true for the sign-in library\'s stored key and false for anything else', () => {
    const store = (keys: string[]) => ({ length: keys.length, key: (i: number) => keys[i] ?? null, getItem: vi.fn() }) as unknown as Storage;
    const withKey = store(['theme', 'sb-abcdefgh-auth-token']);
    expect(hasSavedSession(withKey)).toBe(true);
    expect(withKey.getItem).not.toHaveBeenCalled(); // the value is never read
    expect(hasSavedSession(store(['theme', 'selectedOrganizationId']))).toBe(false);
    expect(hasSavedSession(store([]))).toBe(false);
  });

  it('is false when storage is not available', () => {
    const broken = { get length(): number { throw new Error('denied'); }, key: () => null } as unknown as Storage;
    expect(hasSavedSession(broken)).toBe(false);
  });
});

describe('isLandingPath', () => {
  it('is the address that redirects to a first screen, and no deep link', () => {
    for (const p of ['/', '/dashboard', '/today']) expect(isLandingPath(p)).toBe(true);
    for (const p of ['/gigs', '/gigs/123', '/equipment']) expect(isLandingPath(p)).toBe(false);
  });
});

describe('prefetchForUrl', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('/gigs on a desktop starts the gig list; on a phone the phone list, never the other', async () => {
    prefetchForUrl('/gigs', false, true);
    await settle();
    expect(loaded.list).toHaveBeenCalledTimes(1);
    expect(loaded.mobileList).not.toHaveBeenCalled();
    prefetchForUrl('/gigs/', true, true);
    await settle();
    expect(loaded.mobileList).toHaveBeenCalledTimes(1);
  });

  it('the landing address starts the landing screen as before', async () => {
    prefetchForUrl('/', false, true);
    await settle();
    expect(loaded.dashboard).toHaveBeenCalledTimes(1);
  });

  it('without a saved sign-in nothing is fetched', async () => {
    prefetchForUrl('/gigs', false, false);
    prefetchForUrl('/', true, false);
    await settle();
    expect(loaded.list).not.toHaveBeenCalled();
    expect(loaded.mobileList).not.toHaveBeenCalled();
    expect(loaded.dashboard).not.toHaveBeenCalled();
  });

  it('an address it does not know starts nothing', async () => {
    for (const p of ['/equipment', '/gigs/abc/edit', '/login', '/reset-password']) prefetchForUrl(p, false, true);
    await settle();
    expect(loaded.list).not.toHaveBeenCalled();
    expect(loaded.mobileList).not.toHaveBeenCalled();
    expect(loaded.dashboard).not.toHaveBeenCalled();
  });
});

// Forge's measurement of #669: written as one ternary over two import() calls, the bundler gave BOTH branches one merged list of files
// to preload, so a phone fetched the desktop screen's files too (phone cold 2710 -> 3007 ms). Each screen is its own import statement.
describe('prefetch.ts keeps the phone path free of the desktop screens', () => {
  const source = readFileSync(`${process.cwd()}/src/routes/prefetch.ts`, 'utf8')
    .split('\n').filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line)).join('\n');

  it('never chooses between two import() calls in one expression', () => {
    expect(source).not.toMatch(/\?\s*import\(/);
    expect(source).not.toMatch(/:\s*import\(/);
  });

  it('names each import() exactly once, in its own branch', () => {
    for (const name of ['mobile/MobileGigList', 'GigListScreen', 'Dashboard']) {
      expect(source.split(`import('../components/${name}')`).length - 1).toBe(1);
    }
  });
});
