import { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';

const navLinks = [
  { label: 'Home', to: '/' },
  { label: 'How It Works', to: '/how-it-works' },
  { label: 'FAQ', to: '/faq' },
  { label: 'About Us', to: '/about' },
];

export default function Header() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const location = useLocation();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 10);
    window.addEventListener('scroll', onScroll);
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  return (
    <header
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 100,
        background: '#ffffff',
        backdropFilter: 'blur(8px)',
        borderBottom: scrolled ? '1px solid #e8d5d5' : '1px solid #f0e0e0',
        transition: 'border-color 0.2s',
      }}
    >
      <div
        style={{
          maxWidth: 1200,
          margin: '0 auto',
          padding: '0 32px',
          height: 84,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
        className="header-bar"
      >
        {/* Left: Logo + tap-to-call CTA */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 18 }} className="header-left">
          <Link
            to="/"
            style={{
              display: 'flex',
              alignItems: 'center',
              textDecoration: 'none',
            }}
          >
            <img
              src="/assets/red-brush-logo-2026.png"
              alt="Red Brush"
              className="header-logo"
              style={{ height: 56, width: 'auto', objectFit: 'contain', flexShrink: 0 }}
            />
          </Link>

          {/* Phone CTA commented out pending automated Twilio call service (was tap-to-call (839) 888-2388):
          <a
            href="tel:+18398882388"
            aria-label="Call Red Brush for a free quote at (839) 888-2388"
            className="header-phone"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              textDecoration: 'none',
              paddingLeft: 18,
              borderLeft: '1px solid #f0e0e0',
            }}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="var(--rb-brand)"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              style={{ flexShrink: 0 }}
            >
              <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />
            </svg>
            <span style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.05 }}>
              <span
                className="header-phone-num"
                style={{
                  color: 'var(--rb-brand)',
                  fontWeight: 700,
                  fontSize: 18,
                  fontFamily: "'DM Sans', sans-serif",
                  whiteSpace: 'nowrap',
                }}
              >
                (839) 888-2388
              </span>
              <span
                style={{
                  color: 'rgba(26,10,10,0.55)',
                  fontSize: 10.5,
                  fontWeight: 600,
                  letterSpacing: 0.8,
                  textTransform: 'uppercase',
                  fontFamily: "'DM Sans', sans-serif",
                }}
              >
                Free Quotes
              </span>
            </span>
          </a>
          */}
        </div>

        {/* Desktop Nav */}
        <nav
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
          }}
          className="hidden-mobile"
        >
          {navLinks.map((link) => {
            const isActive = location.pathname === link.to;
            return (
              <Link
                key={link.to}
                to={link.to}
                style={{
                  color: isActive ? 'var(--rb-brand)' : 'rgba(26,10,10,0.7)',
                  textDecoration: 'none',
                  fontSize: 14,
                  fontWeight: 500,
                  padding: '7px 14px',
                  borderRadius: 6,
                  background: isActive ? 'rgba(192,57,43,0.08)' : 'transparent',
                  transition: 'all 0.18s',
                  fontFamily: "'DM Sans', sans-serif",
                }}
                onMouseEnter={(e) => {
                  if (!isActive) {
                    (e.target as HTMLElement).style.color = 'var(--rb-brand)';
                    (e.target as HTMLElement).style.background = 'rgba(192,57,43,0.06)';
                  }
                }}
                onMouseLeave={(e) => {
                  if (!isActive) {
                    (e.target as HTMLElement).style.color = 'rgba(26,10,10,0.7)';
                    (e.target as HTMLElement).style.background = 'transparent';
                  }
                }}
              >
                {link.label}
              </Link>
            );
          })}
          {/* News lives at /news (server-rendered by the news function), so it must
              be a full-navigation anchor, not a react-router Link. */}
          <a
            href="/news"
            style={{
              color: 'rgba(26,10,10,0.7)',
              textDecoration: 'none',
              fontSize: 14,
              fontWeight: 500,
              padding: '7px 14px',
              borderRadius: 6,
              background: 'transparent',
              transition: 'all 0.18s',
              fontFamily: "'DM Sans', sans-serif",
            }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.color = 'var(--rb-brand)'; (e.currentTarget as HTMLElement).style.background = 'rgba(192,57,43,0.06)'; }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.color = 'rgba(26,10,10,0.7)'; (e.currentTarget as HTMLElement).style.background = 'transparent'; }}
          >
            News
          </a>
          <Link
            to="/contact"
            style={{
              background: 'var(--rb-brand)',
              color: '#fff',
              fontWeight: 600,
              fontSize: 14,
              padding: '9px 20px',
              borderRadius: 8,
              textDecoration: 'none',
              marginLeft: 8,
              transition: 'background 0.18s',
              fontFamily: "'DM Sans', sans-serif",
            }}
            onMouseEnter={(e) => {
              (e.target as HTMLElement).style.background = 'var(--rb-accent)';
            }}
            onMouseLeave={(e) => {
              (e.target as HTMLElement).style.background = 'var(--rb-brand)';
            }}
          >
            Free Quotes
          </Link>
        </nav>

        {/* Mobile Hamburger */}
        <button
          onClick={() => setMenuOpen(!menuOpen)}
          className="show-mobile"
          style={{
            background: 'none',
            border: 'none',
            color: '#1a0a0a',
            fontSize: 24,
            cursor: 'pointer',
            padding: '4px 8px',
            display: 'none',
          }}
          aria-label="Toggle menu"
        >
          {menuOpen ? '✕' : '☰'}
        </button>
      </div>

      {/* Mobile Menu */}
      {menuOpen && (
        <div
          style={{
            background: '#ffffff',
            borderBottom: '1px solid #f0e0e0',
            padding: '12px 16px 20px',
          }}
        >
          {navLinks.map((link) => {
            const isActive = location.pathname === link.to;
            return (
              <Link
                key={link.to}
                to={link.to}
                style={{
                  display: 'block',
                  color: isActive ? 'var(--rb-brand)' : 'rgba(26,10,10,0.7)',
                  textDecoration: 'none',
                  fontSize: 15,
                  fontWeight: 500,
                  padding: '12px 16px',
                  borderRadius: 6,
                  background: isActive ? 'rgba(192,57,43,0.08)' : 'transparent',
                  fontFamily: "'DM Sans', sans-serif",
                }}
              >
                {link.label}
              </Link>
            );
          })}
          <a
            href="/news"
            style={{
              display: 'block',
              color: 'rgba(26,10,10,0.7)',
              textDecoration: 'none',
              fontSize: 15,
              fontWeight: 500,
              padding: '12px 16px',
              borderRadius: 6,
              background: 'transparent',
              fontFamily: "'DM Sans', sans-serif",
            }}
          >
            News
          </a>
          <Link
            to="/contact"
            style={{
              display: 'block',
              background: 'var(--rb-brand)',
              color: '#fff',
              fontWeight: 600,
              fontSize: 15,
              padding: '12px 16px',
              borderRadius: 8,
              textDecoration: 'none',
              marginTop: 8,
              textAlign: 'center',
              fontFamily: "'DM Sans', sans-serif",
            }}
          >
            Free Quotes
          </Link>
        </div>
      )}

      <style>{`
        @media (max-width: 820px) {
          .hidden-mobile { display: none !important; }
          .show-mobile { display: block !important; }
        }
        @media (max-width: 560px) {
          .header-bar { padding: 0 16px !important; }
          .header-logo { height: 42px !important; }
          .header-left { gap: 12px !important; }
          .header-phone { padding-left: 12px !important; gap: 6px !important; }
          .header-phone-num { font-size: 15px !important; }
        }
        @media (max-width: 360px) {
          .header-phone-num { font-size: 13.5px !important; }
        }
      `}</style>
    </header>
  );
}
