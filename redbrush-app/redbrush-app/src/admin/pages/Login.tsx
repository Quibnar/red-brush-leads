import { Loader2, ShieldAlert } from 'lucide-react';
import { useAuth } from '../auth';
import { Button } from '@/components/ui/button';

export function LoginScreen() {
  const { status, user, error, signIn, signOut } = useAuth();

  return (
    <div className="min-h-screen grid place-items-center bg-muted/30 p-6">
      <div className="w-full max-w-sm rounded-xl border bg-background p-8 shadow-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <img src="/red-brush-icon-logo.svg" alt="Red Brush" className="mb-3 h-12 w-12" />
          <h1 className="text-lg font-semibold text-foreground">Red Brush Admin</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Sign in to manage incoming leads.
          </p>
        </div>

        {status === 'provisioning' && (
          <div className="flex flex-col items-center gap-2 py-4 text-sm text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
            Verifying access…
          </div>
        )}

        {status === 'denied' && (
          <div className="space-y-4">
            <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <strong>{user?.email}</strong> isn’t on the admin allowlist. Ask an
                administrator to add this address, or sign in with an approved account.
              </span>
            </div>
            <Button variant="outline" className="w-full" onClick={() => void signOut()}>
              Use a different account
            </Button>
          </div>
        )}

        {(status === 'anon' || status === 'error') && (
          <div className="space-y-3">
            {error && (
              <p className="rounded-md border border-red-200 bg-red-50 p-2 text-center text-sm text-red-700">
                {error}
              </p>
            )}
            <Button className="w-full" onClick={() => void signIn()}>
              Sign in with Google
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
