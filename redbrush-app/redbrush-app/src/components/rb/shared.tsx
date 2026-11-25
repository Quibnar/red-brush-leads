import { ReactNode, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { useTheme } from '@/theme/theme';

// ─── Buttons ───────────────────────────────────────────────────────────────

interface BtnProps {
  children: ReactNode;
  to?: string;
  onClick?: () => void;
  style?: React.CSSProperties;
  type?: 'button' | 'submit';
  fullWidth?: boolean;
  hoverBackground?: string;
  hoverColor?: string;
}

export function BtnPrimary({ children, to, onClick, style, type = 'button', fullWidth, hoverBackground, hoverColor }: BtnProps) {
  const base: React.CSSProperties = {
    background: 'var(--rb-brand)',
    color: '#fff',
    fontWeight: 600,
    fontSize: 15,
    padding: '14px 28px',
    borderRadius: 10,
    border: 'none',
    cursor: 'pointer',
    textDecoration: 'none',
    display: 'inline-block',
    fontFamily: "'DM Sans', sans-serif",
    transition: 'all 0.18s',
    width: fullWidth ? '100%' : undefined,
    textAlign: fullWidth ? 'center' : undefined,
    ...style,
  };
  const hover = (e: React.MouseEvent<HTMLElement>) => {
    (e.currentTarget as HTMLElement).style.background = hoverBackground ?? 'var(--rb-accent)';
    (e.currentTarget as HTMLElement).style.color = hoverColor ?? '#fff';
    (e.currentTarget as HTMLElement).style.transform = 'translateY(-1px)';
    (e.currentTarget as HTMLElement).style.boxShadow = hoverBackground ? 'none' : '0 6px 24px rgba(192,57,43,0.4)';
  };
  const leave = (e: React.MouseEvent<HTMLElement>) => {
    (e.currentTarget as HTMLElement).style.background = (style?.background as string) ?? 'var(--rb-brand)';
    (e.currentTarget as HTMLElement).style.color = (style?.color as string) ?? '#fff';
    (e.currentTarget as HTMLElement).style.transform = 'translateY(0)';
    (e.currentTarget as HTMLElement).style.boxShadow = 'none';
  };
  if (to) return <Link to={to} style={base} onMouseEnter={hover} onMouseLeave={leave} onClick={onClick}>{children}</Link>;
  return <button type={type} style={base} onMouseEnter={hover} onMouseLeave={leave} onClick={onClick}>{children}</button>;
}

export function BtnSecondary({ children, to, onClick, style }: BtnProps) {
  const { version } = useTheme();
  // On Version 2 the surfaces this button sits on (hero, CTA) are light or
  // mid-tone, so a translucent-white chip disappears. Use a light chip with
  // dark ink instead; V1/V3 keep the on-dark treatment.
  const light = version === 'v2';
  const restBg = light ? '#ffffff' : 'rgba(255,255,255,0.08)';
  const hoverBg = light ? '#f2f4f8' : 'rgba(255,255,255,0.14)';
  const base: React.CSSProperties = {
    background: restBg,
    color: light ? '#1b1a24' : '#fff',
    fontWeight: light ? 600 : 500,
    fontSize: 15,
    padding: '14px 28px',
    borderRadius: 10,
    border: light ? '1px solid #d9dee6' : '1px solid rgba(255,255,255,0.18)',
    cursor: 'pointer',
    textDecoration: 'none',
    display: 'inline-block',
    fontFamily: "'DM Sans', sans-serif",
    transition: 'all 0.18s',
    ...style,
  };
  const hover = (e: React.MouseEvent<HTMLElement>) => {
    (e.currentTarget as HTMLElement).style.background = hoverBg;
    (e.currentTarget as HTMLElement).style.transform = 'translateY(-1px)';
  };
  const leave = (e: React.MouseEvent<HTMLElement>) => {
    (e.currentTarget as HTMLElement).style.background = restBg;
    (e.currentTarget as HTMLElement).style.transform = 'translateY(0)';
  };
  if (to) return <Link to={to} style={base} onMouseEnter={hover} onMouseLeave={leave}>{children}</Link>;
  return <button style={base} onMouseEnter={hover} onMouseLeave={leave} onClick={onClick}>{children}</button>;
}

// ─── Stat ──────────────────────────────────────────────────────────────────

export function HeroStat({ number, label, onLight }: { number: string; label: string; onLight?: boolean }) {
  const { palette } = useTheme();
  const numColor = onLight ? '#1a0a0a' : palette.hero.statNum;
  const labelColor = onLight ? '#3a2020' : palette.hero.statLabel;
  return (
    <div>
      <span style={{ fontFamily: "'DM Serif Display', serif", fontSize: 36, color: numColor, display: 'block', lineHeight: 1, marginBottom: 4 }}>{number}</span>
      <span style={{ fontSize: 13, color: labelColor, fontFamily: "'DM Sans', sans-serif" }}>{label}</span>
    </div>
  );
}

// ─── Trust Bar ─────────────────────────────────────────────────────────────

export function TrustBar({ items }: { items: { icon: ReactNode; text: string }[] }) {
  return (
    <div className="rb-trustbar" style={{ background: '#f5eaea', borderTop: '1px solid #f0dada', borderBottom: '1px solid #f0dada', padding: '28px 32px' }}>
      <div style={{ maxWidth: 1100, margin: '0 auto', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 48, flexWrap: 'wrap' }}>
        {items.map((item, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, fontWeight: 500, color: '#4a2f2f', fontFamily: "'DM Sans', sans-serif" }}>
            <span style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>{item.icon}</span>
            {item.text}
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Section Header ────────────────────────────────────────────────────────

export function SectionHeader({ label, title, subtitle, dark, center = true }: { label: string; title: ReactNode; subtitle?: string; dark?: boolean; center?: boolean }) {
  const { palette } = useTheme();
  return (
    <div style={{ textAlign: center ? 'center' : 'left' }}>
      <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: '1.4px', textTransform: 'uppercase', color: dark ? palette.band.label : palette.brand, marginBottom: 12, display: 'block', fontFamily: "'DM Sans', sans-serif" }}>{label}</span>
      <h2 style={{ fontSize: 'clamp(28px, 3.5vw, 42px)', color: dark ? palette.band.text : palette.ink, marginBottom: 16, fontFamily: "'DM Serif Display', serif", lineHeight: 1.2 }}>{title}</h2>
      {subtitle && <p style={{ fontSize: 17, color: dark ? palette.band.sub : palette.body, maxWidth: 560, margin: center ? '0 auto' : undefined, fontFamily: "'DM Sans', sans-serif" }}>{subtitle}</p>}
    </div>
  );
}

// ─── Animated Card ─────────────────────────────────────────────────────────

export function AnimCard({ children, delay = 0, dark, style }: { children: ReactNode; delay?: number; dark?: boolean; style?: React.CSSProperties }) {
  const { palette } = useTheme();
  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ duration: 0.45, delay, ease: 'easeOut' as const }}
      whileHover={{ y: -4 }}
      style={{
        background: dark ? palette.band.cardBg : palette.card.bg,
        border: `1px solid ${dark ? palette.band.cardBorder : palette.card.border}`,
        borderRadius: 14,
        padding: 32,
        boxShadow: dark ? 'none' : palette.card.shadow,
        transition: 'box-shadow 0.22s, border-color 0.22s',
        ...style,
      }}
    >
      {children}
    </motion.div>
  );
}

// ─── Card Icon ─────────────────────────────────────────────────────────────

export function CardIcon({ children }: { children: ReactNode }) {
  return (
    <div style={{ width: 52, height: 52, background: '#fff0f0', border: '1.5px solid rgba(192,57,43,0.15)', borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 20, flexShrink: 0 }}>
      {children}
    </div>
  );
}

// ─── Checklist ─────────────────────────────────────────────────────────────

export function Checklist({ items, variant = 'check' }: { items: string[]; variant?: 'check' | 'cross' }) {
  return (
    <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
      {items.map((item, i) => (
        <li key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '10px 0', fontSize: 15, color: '#4a2f2f', borderBottom: i < items.length - 1 ? '1px solid #f5eaea' : 'none', fontFamily: "'DM Sans', sans-serif" }}>
          {variant === 'check' ? (
            <span style={{ width: 22, height: 22, background: 'rgba(192,57,43,0.1)', color: 'var(--rb-brand)', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, flexShrink: 0, marginTop: 1 }}>✓</span>
          ) : (
            <span style={{ color: 'var(--rb-brand)', fontWeight: 700, flexShrink: 0, marginTop: 1 }}>✗</span>
          )}
          {item}
        </li>
      ))}
    </ul>
  );
}

// ─── FAQ Accordion ─────────────────────────────────────────────────────────

export function FAQ({ items }: { items: { q: string; a: string }[] }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div style={{ marginTop: 40 }}>
      {items.map((item, i) => (
        <div
          key={i}
          onClick={() => setOpen(open === i ? null : i)}
          style={{ borderBottom: '1px solid rgba(255,255,255,0.1)', padding: '22px 0', cursor: 'pointer' }}
        >
          <div style={{ fontWeight: 600, fontSize: 16, color: '#1a0a0a', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, fontFamily: "'DM Sans', sans-serif" }}>
            {item.q}
            <span style={{ fontSize: 22, color: 'var(--rb-brand)', flexShrink: 0, fontWeight: 300 }}>{open === i ? '−' : '+'}</span>
          </div>
          <motion.div
            initial={false}
            animate={{ height: open === i ? 'auto' : 0, opacity: open === i ? 1 : 0 }}
            transition={{ duration: 0.25, ease: 'easeInOut' as const }}
            style={{ overflow: 'hidden' }}
          >
            <p style={{ paddingTop: 12, fontSize: 15, color: '#4a2020', lineHeight: 1.7, fontFamily: "'DM Sans', sans-serif" }}>{item.a}</p>
          </motion.div>
        </div>
      ))}
    </div>
  );
}

// ─── CTA Banner ────────────────────────────────────────────────────────────

export function CTABanner({ title, subtitle, actions }: { title: string; subtitle: string; actions: ReactNode }) {
  const { palette } = useTheme();
  return (
    <div
      style={{
        background: palette.cta.bg,
        border: palette.cta.border ? `1px solid ${palette.cta.border}` : undefined,
        borderRadius: 18,
        padding: '56px 48px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 32,
        flexWrap: 'wrap',
      }}
      className="cta-banner-responsive rb-cta"
    >
      <div>
        <h2 style={{ fontSize: 30, color: palette.cta.text, marginBottom: 8, fontFamily: "'DM Serif Display', serif" }}>{title}</h2>
        <p style={{ color: palette.cta.sub, fontSize: 16, fontFamily: "'DM Sans', sans-serif" }}>{subtitle}</p>
      </div>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>{actions}</div>
      <style>{`
        @media (max-width: 768px) {
          .cta-banner-responsive { padding: 40px 28px !important; }
        }
      `}</style>
    </div>
  );
}

// ─── Process Visual ────────────────────────────────────────────────────────

export function ProcessVisual({ steps }: { steps: string[] }) {
  const { version } = useTheme();
  const light = version === 'v2';
  const red = version === 'v3'; // dark panel becomes solid red in V3
  const panelBg = light ? '#ffffff' : red ? '#ae2828' : '#1a0a0a';
  const panelBorder = light ? '1px solid #e7eaf1' : 'none';
  const panelShadow = light ? '0 14px 44px -16px rgba(30,30,60,0.16)' : 'none';
  const chipBg = light ? '#f4f6fa' : red ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.07)';
  const chipBorder = light ? '1px solid #e7eaf1' : red ? '1px solid rgba(255,255,255,0.35)' : '1px solid rgba(255,255,255,0.1)';
  const textColor = light ? '#1b1a24' : '#fff';
  const arrowColor = light ? '#c9ccd6' : red ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.25)';
  return (
    <div style={{ background: panelBg, border: panelBorder, boxShadow: panelShadow, borderRadius: 18, padding: 40, position: 'relative', overflow: 'hidden' }}>
      {!light && <div style={{ position: 'absolute', top: -40, right: -40, width: 200, height: 200, background: 'radial-gradient(circle, rgba(192,57,43,0.4) 0%, transparent 70%)', pointerEvents: 'none' }} />}
      <div style={{ position: 'relative', zIndex: 1 }}>
        {steps.map((step, i) => (
          <div key={i}>
            <div style={{ background: chipBg, border: chipBorder, borderRadius: 10, padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 14, color: textColor, fontSize: 14, fontFamily: "'DM Sans', sans-serif" }}>
              <div style={{ background: red ? '#1a0a0a' : 'var(--rb-brand)', color: '#fff', width: 26, height: 26, borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 12, flexShrink: 0, fontFamily: "'DM Sans', sans-serif" }}>{i + 1}</div>
              {step}
            </div>
            {i < steps.length - 1 && (
              <div style={{ textAlign: 'center', color: arrowColor, fontSize: 20, margin: '4px 0' }}>↓</div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Inline SVG Icons ──────────────────────────────────────────────────────

export const IconLock = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--rb-brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/></svg>;
export const IconBolt = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--rb-brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>;
export const IconTarget = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--rb-brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>;
export const IconRefresh = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--rb-brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 014-4h14M7 23l-4-4 4-4"/><path d="M21 13v2a4 4 0 01-4 4H3"/></svg>;
export const IconPin = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--rb-brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/></svg>;
export const IconUsers = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--rb-brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87"/><path d="M16 3.13a4 4 0 010 7.75"/></svg>;
export const IconCheck = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--rb-brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 11.08V12a10 10 0 11-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>;
export const IconCard = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--rb-brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>;
export const IconPhone = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--rb-brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="2" width="14" height="20" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18" strokeWidth="3"/><path d="M9 6h6"/></svg>;
export const IconDollar = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--rb-brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6"/></svg>;
export const IconSearch = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--rb-brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>;
export const IconPhoneCall = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--rb-brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07A19.5 19.5 0 013.07 9.8 19.79 19.79 0 01.22 1.22 2 2 0 012.2 0h3a2 2 0 012 1.72 12.84 12.84 0 00.7 2.81 2 2 0 01-.45 2.11L6.28 7.9a16 16 0 006.82 6.82l1.27-1.27a2 2 0 012.11-.45 12.84 12.84 0 002.81.7A2 2 0 0122 16.92z"/></svg>;
export const IconNoSpam = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--rb-brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>;
export const IconClock = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--rb-brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>;
export const IconClipboard = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--rb-brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><line x1="9" y1="12" x2="15" y2="12"/><line x1="9" y1="16" x2="13" y2="16"/></svg>;
export const IconCreditCard = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--rb-brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/><path d="M7 15h2m4 0h4"/></svg>;
export const IconEmail = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--rb-brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>;
export const IconBarChart = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--rb-brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>;
export const IconHeart = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--rb-brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z"/></svg>;
export const IconCalendar = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--rb-brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>;
export const IconMonitor = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--rb-brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>;
export const IconTrendUp = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--rb-brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>;
export const IconTrendDown = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--rb-brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="23 18 13.5 8.5 8.5 13.5 1 6"/><polyline points="17 18 23 18 23 12"/></svg>;
export const IconText = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--rb-brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7V4h16v3"/><path d="M9 20h6"/><line x1="12" y1="4" x2="12" y2="20"/></svg>;
export const IconGrid = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--rb-brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="3" x2="12" y2="21"/><path d="M3 6l9-3 9 3"/><path d="M3 18l9 3 9-3"/><line x1="3" y1="12" x2="21" y2="12"/></svg>;
