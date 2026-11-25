import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { initJourney, pageView } from '@/lib/journey';

/**
 * Mounts inside the router (see RootLayout) so it can observe route changes.
 * Initializes the first-party journey tracker once, then fires a page_view on
 * every navigation. Renders nothing.
 *
 * SSR/prerender-safe: initJourney() and pageView() no-op when window is absent,
 * and everything here runs inside useEffect (client-only).
 */
export default function JourneyTracker(): null {
  const location = useLocation();
  const started = useRef(false);

  useEffect(() => {
    if (!started.current) {
      initJourney();
      started.current = true;
      // initJourney already emits the first page as part of session_start
      // context; emit an explicit page_view for the landing route too.
      pageView(location.pathname);
      return;
    }
    pageView(location.pathname);
    // Fire on pathname changes only (ignore search/hash churn).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  return null;
}
