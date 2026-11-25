import { Link } from 'react-router-dom';
import { indexableCities } from '@/lib/cities';

export default function Footer() {
  return (
    <footer
      className="rb-footer"
      style={{
        background: '#1a0a0a',
        color: 'rgba(255,255,255,0.6)',
        padding: '56px 32px 32px',
      }}
    >
      <div
        style={{
          maxWidth: 1200,
          margin: '0 auto',
          display: 'grid',
          gridTemplateColumns: '2fr 1fr 1fr 1fr',
          gap: 40,
          marginBottom: 48,
        }}
        className="footer-grid"
      >
        {/* Brand */}
        <div>
          <Link
            to="/"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 10,
              textDecoration: 'none',
              marginBottom: 14,
            }}
          >
            <img
              className="rb-footer-logo"
              src="/red-brush-icon-logo.svg"
              alt="Red Brush"
              style={{ width: 40, height: 40, flexShrink: 0, objectFit: 'contain' }}
            />
            <div>
              <div className="rb-footer-brand" style={{ fontFamily: "'DM Serif Display', serif", fontSize: 20, color: '#fff', lineHeight: 1.1 }}>
                Red Brush
              </div>
              <div className="rb-footer-brand-sub" style={{ fontFamily: "'DM Sans', sans-serif", fontSize: 10, fontWeight: 500, color: 'rgba(255,255,255,0.5)', letterSpacing: '0.8px', textTransform: 'uppercase' }}>
                Painting Leads
              </div>
            </div>
          </Link>
          <p
            style={{
              fontSize: 14,
              lineHeight: 1.7,
              maxWidth: 280,
              color: 'rgba(255,255,255,0.6)',
              fontFamily: "'DM Sans', sans-serif",
            }}
          >
            A painting-specific lead generation platform connecting qualified homeowners with vetted local painters. Built for the trades. Powered by real performance.
          </p>
          <div style={{ marginTop: 16, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {['Painting-Specific', 'Max 3–4 Per Lead', 'No Contracts'].map((tag) => (
              <span
                key={tag}
                style={{
                  display: 'inline-block',
                  background: 'rgba(192,57,43,0.2)',
                  color: '#e07060',
                  fontSize: 12,
                  fontWeight: 600,
                  padding: '4px 12px',
                  borderRadius: 100,
                  fontFamily: "'DM Sans', sans-serif",
                }}
              >
                {tag}
              </span>
            ))}
          </div>
        </div>

        {/* Platform */}
        <div>
          <h4
            style={{
              color: '#fff',
              fontFamily: "'DM Sans', sans-serif",
              fontWeight: 600,
              fontSize: 14,
              marginBottom: 16,
              letterSpacing: '0.3px',
            }}
          >
            Platform
          </h4>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {[
              { label: 'Get Free Quotes', to: '/contact' },
              { label: 'How It Works', to: '/how-it-works' },
              { label: 'FAQ', to: '/faq' },
              { label: 'News', to: '/news', external: true },
            ].map((item) => (
              <li key={item.to} style={{ marginBottom: 10 }}>
                {(item as { external?: boolean }).external ? (
                  <a
                    href={item.to}
                    style={{
                      color: 'rgba(255,255,255,0.55)',
                      fontSize: 14,
                      textDecoration: 'none',
                      fontFamily: "'DM Sans', sans-serif",
                      transition: 'color 0.18s',
                    }}
                    onMouseEnter={(e) => ((e.currentTarget as HTMLElement).style.color = '#fff')}
                    onMouseLeave={(e) => ((e.currentTarget as HTMLElement).style.color = 'rgba(255,255,255,0.55)')}
                  >
                    {item.label}
                  </a>
                ) : (
                  <Link
                    to={item.to}
                    style={{
                      color: 'rgba(255,255,255,0.55)',
                      fontSize: 14,
                      textDecoration: 'none',
                      fontFamily: "'DM Sans', sans-serif",
                      transition: 'color 0.18s',
                    }}
                    onMouseEnter={(e) => ((e.currentTarget as HTMLElement).style.color = '#fff')}
                    onMouseLeave={(e) => ((e.currentTarget as HTMLElement).style.color = 'rgba(255,255,255,0.55)')}
                  >
                    {item.label}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </div>

        {/* Company */}
        <div>
          <h4
            style={{
              color: '#fff',
              fontFamily: "'DM Sans', sans-serif",
              fontWeight: 600,
              fontSize: 14,
              marginBottom: 16,
              letterSpacing: '0.3px',
            }}
          >
            Company
          </h4>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {[
              { label: 'About Us', to: '/about' },
            ].map((item) => (
              <li key={item.label} style={{ marginBottom: 10 }}>
                <Link
                  to={item.to}
                  style={{
                    color: 'rgba(255,255,255,0.55)',
                    fontSize: 14,
                    textDecoration: 'none',
                    fontFamily: "'DM Sans', sans-serif",
                    transition: 'color 0.18s',
                  }}
                  onMouseEnter={(e) => ((e.target as HTMLElement).style.color = '#fff')}
                  onMouseLeave={(e) => ((e.target as HTMLElement).style.color = 'rgba(255,255,255,0.55)')}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        {/* Contact */}
        <div>
          <h4
            style={{
              color: '#fff',
              fontFamily: "'DM Sans', sans-serif",
              fontWeight: 600,
              fontSize: 14,
              marginBottom: 16,
              letterSpacing: '0.3px',
            }}
          >
            Contact
          </h4>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {['info@redbrushpainting.com', '(839) 888-2388', 'Sacramento, CA'].map((item) => (
              <li key={item} style={{ marginBottom: 10 }}>
                <span
                  style={{
                    color: 'rgba(255,255,255,0.55)',
                    fontSize: 14,
                    fontFamily: "'DM Sans', sans-serif",
                  }}
                >
                  {item}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Service Areas — links every indexable city page so none is orphaned. */}
      {indexableCities.length > 0 && (
        <div style={{ maxWidth: 1200, margin: '0 auto 40px', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: 28 }}>
          <h4 style={{ color: '#fff', fontFamily: "'DM Sans', sans-serif", fontWeight: 600, fontSize: 14, marginBottom: 14, letterSpacing: '0.3px' }}>
            Service Areas
          </h4>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 22px' }}>
            {indexableCities.map((c) => (
              <Link
                key={c.slug}
                to={`/${c.slug}`}
                style={{ color: 'rgba(255,255,255,0.55)', fontSize: 14, textDecoration: 'none', fontFamily: "'DM Sans', sans-serif" }}
              >
                {c.name} Painters
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Bottom */}
      <div
        style={{
          maxWidth: 1200,
          margin: '0 auto',
          paddingTop: 24,
          borderTop: '1px solid rgba(255,255,255,0.08)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontSize: 13,
          flexWrap: 'wrap',
          gap: 12,
          fontFamily: "'DM Sans', sans-serif",
        }}
      >
        <span>© {new Date().getFullYear()} Red Brush. All rights reserved.</span>
        <span style={{ display: 'flex', gap: 16 }}>
          <a href="/legal/privacy-policy" style={{ color: 'rgba(255,255,255,0.55)', textDecoration: 'none' }}>Privacy Policy</a>
          <span style={{ color: 'rgba(255,255,255,0.3)' }}>·</span>
          <a href="/legal/terms-of-service" style={{ color: 'rgba(255,255,255,0.55)', textDecoration: 'none' }}>Terms of Service</a>
          <span style={{ color: 'rgba(255,255,255,0.3)' }}>·</span>
          <a href="/legal/sms-alerts" style={{ color: 'rgba(255,255,255,0.55)', textDecoration: 'none' }}>SMS Staff Alerts</a>
        </span>
      </div>

      <style>{`
        @media (max-width: 768px) {
          .footer-grid { grid-template-columns: 1fr 1fr !important; }
        }
        @media (max-width: 480px) {
          .footer-grid { grid-template-columns: 1fr !important; }
        }
      `}</style>
    </footer>
  );
}
