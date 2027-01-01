/**
 * Start downloading the screen the app lands on, so the first navigation after
 * sign-in doesn't flash the loading spinner. Dynamic imports share the
 * browser's module cache with the lazy routes in screens.tsx. A failure here is
 * harmless: the route's own import (and its ChunkLoadBoundary) handles it.
 */
// Each screen is its own import statement: written as one ternary over two import() calls, the bundler gave both branches one
// merged list of files to preload, so a phone fetched the desktop screen's files too (#669).
const loadPhoneList = () => import('../components/mobile/MobileGigList').catch(() => {});
const loadDesktopList = () => import('../components/GigListScreen').catch(() => {});
const loadDashboard = () => import('../components/Dashboard').catch(() => {});

export function prefetchLandingScreen(isMobile: boolean = window.innerWidth < 768): void {
  if (isMobile) void loadPhoneList();
  else void loadDashboard();
}

/**
 * Whether this browser holds a saved sign-in: only that the library's key is in storage (`sb-<project>-auth-token`), never what it
 * holds. Nothing is read, parsed, sent or printed.
 */
export function hasSavedSession(storage: Storage = window.localStorage): boolean {
  try {
    for (let i = 0; i < storage.length; i += 1) {
      if (/^sb-.+-auth-token$/.test(storage.key(i) ?? '')) return true;
    }
  } catch {
    // storage is not available: no saved sign-in to speak of
  }
  return false;
}

/** The addresses that only redirect to a first screen (the landing screen's files are for them, and for nothing else). */
export const isLandingPath = (pathname: string) => pathname === '/' || pathname === '/dashboard' || pathname === '/today';

/**
 * At boot (#453), start downloading the screen the address is about to show, while the sign-in data is still on its way, so the
 * screen mounts as soon as the data arrives instead of after its own files. Only for a browser with a saved sign-in, only for
 * addresses it knows, and the phone/desktop rule is the router's (narrower than 768 px). The files are the same public build
 * files everyone gets. A failure is swallowed: the route's own import handles it.
 */
export function prefetchForUrl(
  pathname: string,
  isMobile: boolean = window.innerWidth < 768,
  signedInBefore: boolean = hasSavedSession(),
): void {
  if (!signedInBefore) return;
  const path = pathname.replace(/\/+$/, '') || '/';
  if (isLandingPath(path)) {
    prefetchLandingScreen(isMobile);
    return;
  }
  if (path === '/gigs') {
    if (isMobile) void loadPhoneList();
    else void loadDesktopList();
  }
}
