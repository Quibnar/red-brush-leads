import { createContext, useContext, useEffect, type ReactNode } from 'react';

/**
 * Style-version system — LOCKED to V1 (Heritage) for production.
 *
 * The client reviewed three directions and approved V1. The site is now hard-set
 * to 'v1': the on-screen StyleSwitcher and the ?style= / sessionStorage selection
 * logic have been removed. The palette map for all three versions is retained so
 * the historical directions remain in source, but only v1 is ever active, which
 * keeps the prerendered HTML and first client paint identical (no hydration
 * mismatch).
 *
 * Colors that live in inline styles read `palette` from useTheme(); brand/accent/
 * tint also flow through CSS variables (tokens.css + themes.css).
 */

export type StyleVersion = 'v1' | 'v2' | 'v3';
export const STYLE_VERSIONS: StyleVersion[] = ['v1', 'v2', 'v3'];
export const STYLE_META: Record<StyleVersion, { name: string; blurb: string }> = {
  v1: { name: 'Heritage', blurb: 'The approved Phase 1 look, plus feature imagery.' },
  v2: { name: 'White Shell Gallery', blurb: 'Airy, white, image-accented — no dark panels.' },
  v3: { name: 'Red Emersion', blurb: 'Full-bleed photography under a strong red identity.' },
};
export interface Palette {
  brand: string;
  brandStrong: string;
  accent: string;
  ink: string;
  body: string;
  tint: string;
  card: { bg: string; border: string; shadow: string };
  hero: {
    bg: string; image?: string; overlay?: string;
    text: string; sub: string;
    badgeBg: string; badgeBorder: string; badgeText: string;
    statNum: string; statLabel: string;
  };
  band: {
    bg: string; image?: string; overlay?: string;
    text: string; sub: string; faint: string; label: string;
    cardBg: string; cardBorder: string;
  };
  cta: { bg: string; text: string; sub: string; border?: string };
  footer: { bg: string; text: string; faint: string; heading: string; border: string };
}

export const palettes: Record<StyleVersion, Palette> = {
  v1: {
    brand: 'var(--rb-brand)', brandStrong: '#7b1a1a', accent: 'var(--rb-accent)',
    ink: '#1a0a0a', body: '#3a2020', tint: 'var(--rb-tint)',
    card: { bg: '#fff', border: '#f5eaea', shadow: '0 4px 24px rgba(100,20,20,0.10)' },
    hero: {
      bg: '#1a0a0a', text: '#fff', sub: 'rgba(255,255,255,0.72)',
      badgeBg: 'rgba(255,255,255,0.15)', badgeBorder: 'rgba(255,255,255,0.4)', badgeText: '#fff',
      statNum: '#fff', statLabel: 'rgba(255,255,255,0.55)',
    },
    band: {
      bg: '#1a0a0a', text: '#fff', sub: 'rgba(255,255,255,0.75)', faint: 'rgba(255,255,255,0.45)',
      label: '#e07060', cardBg: 'rgba(255,255,255,0.05)', cardBorder: 'rgba(255,255,255,0.08)',
    },
    cta: { bg: 'linear-gradient(135deg, var(--rb-brand) 0%, #7b1a1a 100%)', text: '#fff', sub: 'rgba(255,255,255,0.72)' },
    footer: { bg: '#1a0a0a', text: 'rgba(255,255,255,0.85)', faint: 'rgba(255,255,255,0.55)', heading: '#fff', border: 'rgba(255,255,255,0.1)' },
  },
  v2: {
    brand: '#d0453a', brandStrong: '#b23a30', accent: '#e0655a',
    ink: '#1b1a24', body: '#4a4a58', tint: '#f4f6fa',
    card: { bg: '#fff', border: '#e7eaf1', shadow: '0 12px 40px -16px rgba(30,30,60,0.16)' },
    hero: {
      bg: 'linear-gradient(180deg, #fdfdff 0%, #eef1f7 100%)', text: '#1b1a24', sub: '#5b5b6a',
      badgeBg: '#ffffff', badgeBorder: '#e3e7ee', badgeText: '#d0453a',
      statNum: '#1b1a24', statLabel: '#7a7a88',
    },
    band: {
      bg: '#f4f6fa', text: '#1b1a24', sub: '#4a4a58', faint: '#8a8a97',
      label: '#d0453a', cardBg: '#ffffff', cardBorder: '#e7eaf1',
    },
    cta: { bg: 'linear-gradient(135deg, #820b00 0%, #d0453a 100%)', text: '#fff', sub: 'rgba(255,255,255,0.88)' },
    footer: { bg: '#eef1f7', text: '#3f3f4c', faint: '#8a8a97', heading: '#1b1a24', border: '#e0e4ec' },
  },
  v3: {
    brand: '#e2111a', brandStrong: '#a50d14', accent: '#ff4d4d',
    ink: '#1a0a0a', body: '#3a2020', tint: '#ffffff',
    card: { bg: '#fff', border: '#f0dede', shadow: '0 10px 30px rgba(180,10,15,0.12)' },
    hero: {
      bg: '#ae2828', image: '/stock/stock_3.png',
      overlay: 'linear-gradient(180deg, rgba(226,17,26,0.74) 0%, rgba(120,6,10,0.88) 100%)',
      text: '#fff', sub: 'rgba(255,255,255,0.92)',
      badgeBg: 'rgba(255,255,255,0.18)', badgeBorder: 'rgba(255,255,255,0.55)', badgeText: '#fff',
      statNum: '#fff', statLabel: 'rgba(255,255,255,0.8)',
    },
    band: {
      bg: '#ae2828', image: '/stock/stock_4.png',
      overlay: 'linear-gradient(0deg, rgba(226,17,26,0.9) 0%, rgba(226,17,26,0.7) 100%)',
      text: '#fff', sub: 'rgba(255,255,255,0.92)', faint: 'rgba(255,255,255,0.75)',
      label: '#ffd6d6', cardBg: 'rgba(0,0,0,0.30)', cardBorder: 'rgba(255,255,255,0.28)',
    },
    cta: { bg: '#ae2828', text: '#fff', sub: 'rgba(255,255,255,0.85)' },
    footer: { bg: '#1a0a0a', text: 'rgba(255,255,255,0.85)', faint: 'rgba(255,255,255,0.6)', heading: '#fff', border: 'rgba(255,255,255,0.1)' },
  },
};

interface ThemeCtxValue {
  version: StyleVersion;
  setVersion: (v: StyleVersion) => void;
  palette: Palette;
}

const ThemeCtx = createContext<ThemeCtxValue>({ version: 'v1', setVersion: () => {}, palette: palettes.v1 });

export function useTheme() {
  return useContext(ThemeCtx);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  // Locked to the approved V1 (Heritage) design. No runtime switching.
  useEffect(() => {
    try { document.documentElement.setAttribute('data-theme', 'v1'); } catch { /* noop */ }
  }, []);

  return (
    <ThemeCtx.Provider value={{ version: 'v1', setVersion: () => {}, palette: palettes.v1 }}>
      {children}
    </ThemeCtx.Provider>
  );
}
