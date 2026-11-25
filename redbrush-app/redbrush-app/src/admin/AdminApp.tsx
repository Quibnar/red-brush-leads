import { NavLink, Route, Routes, Navigate } from 'react-router-dom';
import { Loader2, LogOut, Inbox, Footprints, Settings as SettingsIcon } from 'lucide-react';
import { useAuth } from './auth';
import { LoginScreen } from './pages/Login';
import { LeadsPage } from './pages/Leads';
import { LeadDetailPage } from './pages/LeadDetail';
import { JourneysPage } from './pages/Journeys';
import { JourneyDetailPage } from './pages/JourneyDetail';
import { SettingsPage } from './pages/Settings';
import { Button } from '@/components/ui/button';
import { missingConfig } from './firebase';

function ConfigError() {
  return (
    <div className="min-h-screen grid place-items-center bg-muted/30 p-6">
      <div className="max-w-md text-center space-y-3">
        <h1 className="text-xl font-semibold text-foreground">Admin not configured</h1>
        <p className="text-sm text-muted-foreground">
          The Firebase web configuration is missing. Set the{' '}
          <code className="rounded bg-muted px-1">VITE_FIREBASE_*</code> environment
          variables and rebuild. Run{' '}
          <code className="rounded bg-muted px-1">firebase apps:sdkconfig web</code> to
          get the values.
        </p>
      </div>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const { user, signOut } = useAuth();
  const linkCls = ({ isActive }: { isActive: boolean }) =>
    [
      'inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors',
      isActive
        ? 'bg-foreground text-background'
        : 'text-muted-foreground hover:bg-muted hover:text-foreground',
    ].join(' ');

  return (
    <div className="min-h-screen bg-muted/20">
      <header className="border-b bg-background">
        <div className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-3">
          <div className="flex items-center gap-2">
            <img src="/red-brush-icon-logo.svg" alt="" className="h-7 w-7" />
            <span className="font-semibold text-foreground">Red Brush Admin</span>
          </div>
          <nav className="ml-4 flex items-center gap-1">
            <NavLink to="/" end className={linkCls}>
              <Inbox className="h-4 w-4" /> Leads
            </NavLink>
            <NavLink to="/journeys" className={linkCls}>
              <Footprints className="h-4 w-4" /> Journeys
            </NavLink>
            <NavLink to="/settings" className={linkCls}>
              <SettingsIcon className="h-4 w-4" /> Settings
            </NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden text-sm text-muted-foreground sm:inline">
              {user?.email}
            </span>
            <Button variant="outline" size="sm" onClick={() => void signOut()}>
              <LogOut className="h-4 w-4" /> Sign out
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}

export function AdminApp() {
  const { status } = useAuth();

  if (missingConfig) return <ConfigError />;

  if (status === 'loading') {
    return (
      <div className="min-h-screen grid place-items-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (status !== 'ready') {
    return <LoginScreen />;
  }

  return (
    <Shell>
      <Routes>
        <Route index element={<LeadsPage />} />
        <Route path="leads/:id" element={<LeadDetailPage />} />
        <Route path="journeys" element={<JourneysPage />} />
        <Route path="journeys/:id" element={<JourneyDetailPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}
