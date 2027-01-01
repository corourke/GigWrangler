// TEMPORARY (#453 measurement branch, never merged): named marks in the page's timeline, read by scripts/perf/gig-list-timing.mjs.
export const perfMark = (name: string) => { try { performance.mark(`gw:${name}`); } catch { /* no timeline here */ } };
