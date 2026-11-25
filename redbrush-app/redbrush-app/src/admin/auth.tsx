import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  type ReactNode,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as fbSignOut,
  type User,
} from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { auth, functions, googleProvider } from './firebase';

/**
 * Auth lifecycle for the dashboard:
 *  - loading      — resolving the initial auth state
 *  - anon         — no user signed in
 *  - provisioning — signed in, asking the grantAdmin function for the claim
 *  - denied       — signed in but not on the admin allowlist
 *  - ready        — signed in AND carrying the admin custom claim
 *  - error        — an unexpected failure (network, popup blocked, etc.)
 */
export type AuthStatus =
  | 'loading'
  | 'anon'
  | 'provisioning'
  | 'denied'
  | 'ready'
  | 'error';

interface AuthValue {
  status: AuthStatus;
  user: User | null;
  error: string | null;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within <AuthProvider>');
  return ctx;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      setError(null);
      if (!u) {
        setUser(null);
        setStatus('anon');
        return;
      }
      setUser(u);
      try {
        let token = await u.getIdTokenResult();
        // Already an admin — straight in.
        if (token.claims.admin === true) {
          setStatus('ready');
          return;
        }
        // Not yet an admin: try to self-provision from the server allowlist.
        setStatus('provisioning');
        try {
          await httpsCallable(functions, 'grantAdmin')();
          token = await u.getIdTokenResult(true); // force refresh to pick up the claim
        } catch (err) {
          const code = (err as { code?: string })?.code ?? '';
          if (code.includes('permission-denied')) {
            setStatus('denied');
            return;
          }
          setError('Could not verify admin access. Please try again.');
          setStatus('error');
          return;
        }
        if (token.claims.admin === true) {
          setStatus('ready');
        } else {
          setStatus('denied');
        }
      } catch {
        setError('Could not read your session. Please sign in again.');
        setStatus('error');
      }
    });
    return unsub;
  }, []);

  const signIn = useCallback(async () => {
    setError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      // onAuthStateChanged takes over from here.
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code.includes('popup-closed-by-user') || code.includes('cancelled')) {
        return; // user dismissed — no error banner
      }
      setError('Sign-in failed. Please try again.');
      setStatus('error');
    }
  }, []);

  const signOut = useCallback(async () => {
    await fbSignOut(auth);
  }, []);

  return (
    <AuthContext.Provider value={{ status, user, error, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}
