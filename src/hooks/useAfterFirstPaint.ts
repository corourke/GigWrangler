import { useEffect, useState } from 'react';

/**
 * False until the screen has drawn and the browser is idle, then true. For background work that should not compete with a screen's own
 * first requests (#453). It never waits longer than `maxWaitMs`, and where the browser has no idle callback it goes after a short
 * while.
 */
export function useAfterFirstPaint(maxWaitMs = 1500): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let done = false;
    const go = () => { if (!done) { done = true; setReady(true); } };
    const hasIdle = typeof requestIdleCallback === 'function';
    const idle = hasIdle ? requestIdleCallback(go, { timeout: maxWaitMs }) : undefined;
    // The safety timer: an idle moment that never comes must not hold the work back for good.
    const timer = setTimeout(go, hasIdle ? maxWaitMs : Math.min(maxWaitMs, 300));
    return () => {
      done = true;
      clearTimeout(timer);
      if (idle !== undefined && typeof cancelIdleCallback === 'function') cancelIdleCallback(idle);
    };
  }, [maxWaitMs]);
  return ready;
}
