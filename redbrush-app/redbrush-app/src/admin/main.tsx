import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './auth';
import { AdminApp } from './AdminApp';
import { Toaster } from '@/components/ui/sonner';
import '../styles/globals.css';

// Admin is a client-only SPA (no SSR/prerender). It is served from
// /admin via a hosting rewrite to admin.html and must stay out of search.
const meta = document.createElement('meta');
meta.name = 'robots';
meta.content = 'noindex, nofollow';
document.head.appendChild(meta);

const root = document.getElementById('admin-root');
if (!root) throw new Error('admin-root element not found');

createRoot(root).render(
  <StrictMode>
    <BrowserRouter basename="/admin">
      <AuthProvider>
        <AdminApp />
        <Toaster richColors position="top-center" />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
