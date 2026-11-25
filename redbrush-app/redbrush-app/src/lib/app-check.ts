import type { AppCheck } from 'firebase/app-check';

/**
 * Firebase App Check for the public site (reCAPTCHA Enterprise, invisible —
 * no puzzles). It proves to /api/leads that a quote submission came from our
 * real website, not a script posting straight to the API.
 *
 * Loaded ONLY by the quote forms (contact page + city-page inline form), lazily
 * and after the page is idle, so the home page and articles never pay for the
 * Firebase SDK or the reCAPTCHA script.
 *
 * It must never cost us a lead: every step is wrapped, time-boxed, and simply
 * returns "no token" on failure. The server decides what a missing token means
 * (monitor mode logs it; enforce mode rejects it — see functions/src/index.ts).
 *
 * Local dev: `npm run dev` turns on Firebase's debug provider. The browser
 * console prints "AppCheck debug token: …" — register it once in Firebase
 * console → App Check → Apps → ⋮ → Manage debug tokens, or put it in
 * .env.local as VITE_APPCHECK_DEBUG_TOKEN so it stays the same.
 */

const SITE_KEY = import.meta.env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY as string | undefined;

const FIREBASE_CONFIG = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
};

let ready: Promise<AppCheck | null> | null = null;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}

/** Start App Check (idempotent). Safe to call during render paths' effects. */
export function warmAppCheck(): Promise<AppCheck | null> {
  if (typeof window === 'undefined' || !SITE_KEY || !FIREBASE_CONFIG.apiKey || !FIREBASE_CONFIG.appId) {
    return Promise.resolve(null);
  }
  if (!ready) {
    ready = (async () => {
      try {
        const [{ initializeApp, getApps }, { initializeAppCheck, ReCaptchaEnterpriseProvider }] = await Promise.all([
          import('firebase/app'),
          import('firebase/app-check'),
        ]);
        if (import.meta.env.DEV) {
          (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN =
            (import.meta.env.VITE_APPCHECK_DEBUG_TOKEN as string | undefined) || true;
        }
        // A named app, so it never collides with the admin dashboard's default app.
        const app = getApps().find((a) => a.name === 'rb-public') ?? initializeApp(FIREBASE_CONFIG, 'rb-public');
        return initializeAppCheck(app, {
          provider: new ReCaptchaEnterpriseProvider(SITE_KEY),
          isTokenAutoRefreshEnabled: true,
        });
      } catch (err) {
        console.warn('appcheck.init.failed', err);
        return null;
      }
    })();
  }
  return ready;
}

/** Warm App Check once the browser is idle (keeps it off the critical path). */
export function warmAppCheckWhenIdle(): void {
  if (typeof window === 'undefined') return;
  const go = () => { void warmAppCheck(); };
  const w = window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(go, { timeout: 3000 });
  else setTimeout(go, 1500);
}

/** Header carrying a current App Check token, or {} if none could be had in time. */
export async function appCheckHeaders(): Promise<Record<string, string>> {
  try {
    const ac = await withTimeout(warmAppCheck(), 5000);
    if (!ac) return {};
    const { getToken } = await import('firebase/app-check');
    const res = await withTimeout(getToken(ac, false), 5000);
    return res && res.token ? { 'X-Firebase-AppCheck': res.token } : {};
  } catch {
    return {};
  }
}
