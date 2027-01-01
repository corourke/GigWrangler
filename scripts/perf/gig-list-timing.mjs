#!/usr/bin/env node
/**
 * Gig list timing (#453): how long the Gigs list takes to show and to finish loading, in a real browser against a running
 * build that talks to the DEV Supabase project. Run it once per build (main, and the build from before #454) and compare.
 *
 *   npm install --no-save playwright && npx playwright install chromium     (once, in the checkout you run from)
 *   EMAIL=... PASSWORD=... node scripts/perf/gig-list-timing.mjs login   --base http://localhost:4173
 *   node scripts/perf/gig-list-timing.mjs measure --base http://localhost:4173 --label main --view both
 *
 * Options: --latency 150 (ms added to every request), --runs 5, --gig-text "Perf Gig" (text of a gig that must appear in the
 * list), --auth scripts/perf/.auth.json (saved sign-in), --headed. Secrets stay in the environment and in the saved sign-in
 * file, which is git-ignored. See scripts/perf/README.md.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const command = args[0];
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};
const flag = (name) => args.includes(`--${name}`);

const base = opt('base', 'http://localhost:4173').replace(/\/$/, '');
const authFile = opt('auth', path.join('scripts', 'perf', '.auth.json'));
const latency = Number(opt('latency', '150'));
const runs = Number(opt('runs', '5'));
const label = opt('label', 'build');
const view = opt('view', 'desktop');
const gigText = opt('gig-text', 'Perf Gig');
const headed = flag('headed');

const VIEWS = {
  desktop: { viewport: { width: 1280, height: 800 } },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
};

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

async function throttle(context, page) {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency, downloadThroughput: -1, uploadThroughput: -1 });
}

async function login() {
  const email = process.env.EMAIL;
  const password = process.env.PASSWORD;
  if (!email || !password) throw new Error('Set EMAIL and PASSWORD in the environment (the dev demo login).');
  const browser = await chromium.launch({ headless: !headed });
  const context = await browser.newContext({ ...VIEWS[view === 'phone' ? 'phone' : 'desktop'] });
  const page = await context.newPage();
  await page.goto(base);
  await page.locator('input[type="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(password);
  await page.getByRole('button', { name: /sign in/i }).first().click();
  await page.waitForLoadState('networkidle');
  fs.mkdirSync(path.dirname(authFile), { recursive: true });
  await context.storageState({ path: authFile });
  await browser.close();
  console.log(`Signed in; saved to ${authFile}. If the app asked you to pick an organization, run login again with --headed and pick it.`);
}

/** One load of /gigs: ms to the first gig appearing, ms until the last data request finished, and what was fetched. */
async function timeOnce(page) {
  const started = performance.now();
  const open = new Map();
  const waterfall = [];
  let lastDone = started;
  let requests = 0;
  let gigsBytes = 0;
  const isData = (url) => /supabase\.co\/(rest|functions|auth)\//.test(url);
  // Only the table or function name is recorded, never the query (it holds ids).
  const nameOf = (url) => {
    const u = new URL(url);
    return `${u.pathname.replace(/^\/(rest|functions|auth)\/v1\//, '$1 ')}`;
  };
  const onDone = async (request, response) => {
    const entry = open.get(request);
    if (!isData(request.url()) || !entry) return;
    open.delete(request);
    entry.end = Math.round(performance.now() - started);
    entry.status = response ? response.status() : 'failed';
    waterfall.push(entry);
    lastDone = performance.now();
    if (response && /\/rest\/v1\/gigs\?/.test(request.url())) {
      try { gigsBytes += (await response.body()).length; } catch { /* a cancelled request has no body */ }
    }
  };
  page.on('request', (r) => {
    if (isData(r.url())) { open.set(r, { what: `${r.method()} ${nameOf(r.url())}`, start: Math.round(performance.now() - started) }); requests += 1; }
  });
  page.on('requestfinished', async (r) => onDone(r, await r.response()));
  page.on('requestfailed', (r) => onDone(r, null));

  // The page's own timeline (measurement branch): long tasks from the very start, marks and resource timings read afterwards.
  await page.addInitScript(() => {
    window.__gwLong = [];
    try {
      new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__gwLong.push({ s: Math.round(e.startTime), d: Math.round(e.duration) }); })
        .observe({ type: 'longtask', buffered: true });
    } catch { /* long tasks are not reported by this browser */ }
  });
  await page.goto(`${base}/gigs`);
  await page.getByText(new RegExp(gigText)).first().waitFor({ state: 'visible', timeout: 60_000 });
  const listMs = Math.round(performance.now() - started);
  // Settled: no data request in flight for a full second. If that never happens within 90 s the run is flagged.
  let timedOut = false;
  for (;;) {
    await page.waitForTimeout(250);
    if (open.size === 0 && performance.now() - lastDone > 1000) break;
    if (performance.now() - started > 90_000) { timedOut = true; break; }
  }
  // Settled can't be earlier than the list showing: a request that finished before the screen drew is not "later".
  const settledMs = Math.max(listMs, Math.round(lastDone - started));
  waterfall.sort((a, b) => a.start - b.start);
  // Page-side timeline, ms from navigation start: marks (gw:*), long tasks, and every request the page made (names only, no queries).
  const timeline = await page.evaluate(() => {
    const out = [];
    for (const m of performance.getEntriesByType('mark')) if (m.name.startsWith('gw:')) out.push({ at: Math.round(m.startTime), end: null, kind: 'mark', what: m.name.slice(3) });
    for (const l of window.__gwLong || []) out.push({ at: l.s, end: l.s + l.d, kind: 'LONG TASK', what: `${l.d} ms` });
    for (const r of performance.getEntriesByType('resource')) {
      let what;
      try { const u = new URL(r.name); what = u.pathname.split('/').slice(-2).join('/'); } catch { what = r.name.slice(0, 40); }
      out.push({ at: Math.round(r.startTime), end: Math.round(r.responseEnd), kind: r.initiatorType, what });
    }
    return out.sort((a, b) => a.at - b.at);
  }).catch(() => []);
  return { listMs, settledMs, requests, gigsKB: Math.round(gigsBytes / 102.4) / 10, timedOut, waterfall, timeline };
}

async function measure() {
  if (!fs.existsSync(authFile)) throw new Error(`No saved sign-in at ${authFile}: run the login step first.`);
  const views = view === 'both' ? ['desktop', 'phone'] : [view];
  const browser = await chromium.launch({ headless: !headed });
  const report = [];
  for (const v of views) {
    const cold = [];
    for (let i = 0; i < runs; i++) {
      const context = await browser.newContext({ ...VIEWS[v], storageState: authFile });
      const page = await context.newPage();
      await throttle(context, page);
      cold.push(await timeOnce(page));
      await context.close();
    }
    report.push({ view: v, kind: 'cold', runs: cold });
    if (v === 'phone') {
      // Warm: the second visit in the same browser session (connections open, files cached).
      const warm = [];
      const context = await browser.newContext({ ...VIEWS[v], storageState: authFile });
      const page = await context.newPage();
      await throttle(context, page);
      await timeOnce(page);
      for (let i = 0; i < runs; i++) { page.removeAllListeners('request'); page.removeAllListeners('requestfinished'); page.removeAllListeners('requestfailed'); warm.push(await timeOnce(page)); }
      await context.close();
      report.push({ view: v, kind: 'warm', runs: warm });
    }
  }
  await browser.close();

  const timedOut = report.flatMap((r) => r.runs.map((x) => ({ view: r.view, kind: r.kind, timedOut: x.timedOut }))).filter((x) => x.timedOut);
  console.log(`\n${label}: latency ${latency} ms per request, ${runs} runs each (median)\n`);
  console.log('| Build | View | Load | List visible (ms) | Settled (ms) | Data requests | Gigs payload (KB) |');
  console.log('|---|---|---|---|---|---|---|');
  for (const r of report) {
    const col = (k) => Math.round(median(r.runs.map((x) => x[k])) * 10) / 10;
    console.log(`| ${label} | ${r.view} | ${r.kind} | ${col('listMs')} | ${col('settledMs')} | ${col('requests')} | ${col('gigsKB')} |`);
  }
  // The first cold run's requests in order (table or function name only): the critical path of the page.
  for (const r of report.filter((x) => x.kind === 'cold')) {
    console.log(`\nRequests in the first ${r.view} run (ms from the start; the list showed at ${r.runs[0].listMs} ms):`);
    for (const w of r.runs[0].waterfall) console.log(`  ${String(w.start).padStart(5)} to ${String(w.end).padStart(5)}  ${w.status}  ${w.what}`);
    console.log(`\nPage timeline of the first ${r.view} run (ms from navigation start: marks, long tasks, files and requests):`);
    for (const t of r.runs[0].timeline || []) console.log(`  ${String(t.at).padStart(5)} ${t.end == null ? '      ' : `to ${String(t.end).padStart(5)}`}  ${t.kind.padEnd(10)} ${t.what}`);
  }
  const out = path.join('scripts', 'perf', `results-${label}.json`);
  fs.writeFileSync(out, JSON.stringify({ label, latency, runs, base, report }, null, 2));
  console.log(`\nAll runs saved to ${out}`);
  if (timedOut.length > 0) {
    console.error(`\nFLAGGED: ${timedOut.length} run(s) never went quiet within 90 s, so their Settled time is not a real measurement (${timedOut.map((x) => `${x.view} ${x.kind}`).join(', ')}). Check for a request that keeps repeating.`);
    process.exitCode = 2;
  }
}

if (command === 'login') await login();
else if (command === 'measure') await measure();
else { console.error('Usage: node scripts/perf/gig-list-timing.mjs login|measure [options]; see the header of this file.'); process.exit(1); }
