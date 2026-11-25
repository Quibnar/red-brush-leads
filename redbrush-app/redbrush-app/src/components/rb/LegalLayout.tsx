import { ReactNode } from 'react';
import { Link } from 'react-router-dom';

interface Section {
  title: string;
  content: ReactNode;
}

interface LegalLayoutProps {
  title: string;
  subtitle: string;
  lastUpdated: string;
  sections: Section[];
  placeholder?: boolean;
}

export default function LegalLayout({ title, subtitle, lastUpdated, sections, placeholder = false }: LegalLayoutProps) {
  return (
    <>
      {/* Hero */}
      <section style={{ background: '#1a0a0a', padding: '128px 32px 64px' }}>
        <div style={{ maxWidth: 860, margin: '0 auto' }}>
          <Link to="/" style={{ fontSize: 13, color: 'rgba(255,255,255,0.5)', textDecoration: 'none', fontFamily: "'DM Sans', sans-serif", display: 'inline-flex', alignItems: 'center', gap: 6, marginBottom: 24 }}>
            ← Back to Home
          </Link>
          <h1 style={{ fontSize: 'clamp(32px, 4vw, 52px)', color: '#fff', fontFamily: "'DM Serif Display', serif", marginBottom: 12 }}>{title}</h1>
          <p style={{ fontSize: 16, color: 'rgba(255,255,255,0.6)', fontFamily: "'DM Sans', sans-serif", marginBottom: 16 }}>{subtitle}</p>
          <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.35)', fontFamily: "'DM Sans', sans-serif" }}>Last updated: {lastUpdated}</p>
        </div>
      </section>

      {/* Content */}
      <section style={{ padding: '64px 32px 96px' }}>
        <div style={{ maxWidth: 860, margin: '0 auto' }}>

          {/* Placeholder notice */}
          {placeholder && (
            <div style={{ background: '#fff8e1', border: '1px solid #ffe082', borderRadius: 10, padding: '16px 20px', marginBottom: 48, display: 'flex', gap: 12, alignItems: 'flex-start' }}>
              <span style={{ fontSize: 18, flexShrink: 0 }}>⚠️</span>
              <p style={{ fontSize: 14, color: '#5d4037', fontFamily: "'DM Sans', sans-serif", margin: 0, lineHeight: 1.6 }}>
                <strong>Placeholder content.</strong> This page is a structural preview. The final legal copy has not been written yet and will be filled in before this site goes live.
              </p>
            </div>
          )}

          {sections.map((section, i) => (
            <div key={i} style={{ marginBottom: 48 }}>
              <h2 style={{ fontSize: 22, color: '#1a0a0a', fontFamily: "'DM Serif Display', serif", marginBottom: 14, paddingBottom: 10, borderBottom: '1px solid #f5eaea' }}>
                {section.title}
              </h2>
              <div style={{ fontSize: 15, color: '#3a2020', fontFamily: "'DM Sans', sans-serif", lineHeight: 1.8 }}>
                {section.content}
              </div>
            </div>
          ))}

          {/* Footer nav */}
          <div style={{ marginTop: 64, paddingTop: 32, borderTop: '1px solid #f5eaea' }}>
            <p style={{ fontSize: 13, color: '#4a2f2f', fontFamily: "'DM Sans', sans-serif", marginBottom: 12 }}>Other legal documents:</p>
            <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
              {[
                { label: 'Privacy Policy', to: '/legal/privacy-policy' },
                { label: 'Terms of Service', to: '/legal/terms-of-service' },
                { label: 'Contractor Terms', to: '/legal/contractor-terms' },
                { label: 'Lead Quality Standards', to: '/legal/lead-quality-standards' },
                { label: 'SMS Staff Alerts', to: '/legal/sms-alerts' },
              ].map((link) => (
                <Link key={link.to} to={link.to} style={{ fontSize: 14, color: 'var(--rb-brand)', textDecoration: 'none', fontFamily: "'DM Sans', sans-serif", fontWeight: 500 }}>
                  {link.label}
                </Link>
              ))}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
