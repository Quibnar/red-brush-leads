import { ReactNode } from 'react';
import { useTheme } from '@/theme/theme';

interface HeroSectionProps {
  badge: string;
  title: ReactNode;
  subtitle: string;
  actions?: ReactNode;
  stats?: ReactNode;
  /** Optional per-page photographic background for the hero header. */
  backgroundImage?: string;
  /**
   * Phones only (≤640px): the hero cards become solid black-on-white panels
   * that run edge to edge, stacked with no gaps, under a short strip of the
   * background photo — so the message and buttons fit on the first screen.
   * Desktop and tablet are unchanged.
   */
  mobileCards?: boolean;
}

export default function HeroSection({ badge, title, subtitle, actions, stats, backgroundImage, mobileCards }: HeroSectionProps) {
  const { palette, version } = useTheme();
  const h = palette.hero;
  const image = backgroundImage ?? h.image;
  // Overlay removed for per-page photo heroes — render the raw image.
  const overlay = backgroundImage ? undefined : h.overlay;
  // V2 "White Shell Gallery": the decorative glow shapes are white (not red)
  // and larger, so the hero reads as clean grey→white rather than grey→red.
  const glow = version === 'v2'
    ? { c1: 'rgba(255,255,255,0.95)', s1: 900, c2: 'rgba(255,255,255,0.75)', s2: 640 }
    : { c1: 'rgba(192,57,43,0.28)', s1: 600, c2: 'rgba(192,57,43,0.12)', s2: 400 };

  const bg: React.CSSProperties = image
    ? {
        backgroundImage: `${overlay ? overlay + ', ' : ''}url('${image}')`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }
    : { background: h.bg };

  return (
    <div
      className={mobileCards ? 'rb-hero rb-hero--mcards' : 'rb-hero'}
      style={{
        padding: '96px 32px 80px',
        position: 'relative',
        overflow: 'hidden',
        paddingTop: 'calc(68px + 96px)',
        ...bg,
      }}
    >
      {/* Decorative glows — only over solid/dark heroes, not over photos */}
      {!image && (
        <>
          <div style={{ position: 'absolute', top: -140, right: -160, width: glow.s1, height: glow.s1, background: `radial-gradient(circle, ${glow.c1} 0%, transparent 70%)`, pointerEvents: 'none' }} />
          <div style={{ position: 'absolute', bottom: -120, left: -120, width: glow.s2, height: glow.s2, background: `radial-gradient(circle, ${glow.c2} 0%, transparent 70%)`, pointerEvents: 'none' }} />
        </>
      )}

      <div style={{ maxWidth: 1200, margin: '0 auto', position: 'relative', zIndex: 1 }}>
        {/* Hero copy sits on a dark, slightly-transparent panel for legibility
            over the raw photo (badge → buttons). */}
        <div
          className="rb-hero-panel"
          style={{
            display: 'inline-block',
            background: 'rgba(26, 10, 10, 0.82)',
            padding: '34px 38px',
            borderRadius: 16,
            maxWidth: '100%',
          }}
        >
          <div
            className="rb-hero-badge"
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 8,
              background: h.badgeBg, border: `1px solid ${h.badgeBorder}`, color: h.badgeText,
              fontSize: 13, fontWeight: 600, padding: '6px 14px', borderRadius: 100,
              marginBottom: 28, letterSpacing: '0.3px', fontFamily: "'DM Sans', sans-serif",
            }}
          >
            <span style={{ fontSize: 8, color: 'var(--rb-accent)' }}>●</span>
            {badge}
          </div>

          <h1 className="rb-hero-title" style={{ fontSize: 'clamp(40px, 5vw, 64px)', color: '#fff', maxWidth: 740, marginBottom: 22, lineHeight: 1.2, fontFamily: "'DM Serif Display', serif" }}>
            {title}
          </h1>

          <p className="rb-hero-sub" style={{ fontSize: 18, color: '#fff', maxWidth: 560, marginBottom: actions ? 40 : 0, fontWeight: 300, fontFamily: "'DM Sans', sans-serif", lineHeight: 1.65 }}>
            {subtitle}
          </p>

          {actions && <div className="rb-hero-actions" style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center' }}>{actions}</div>}
        </div>

        {stats && (
          <div className="rb-hero-stats" style={{ display: 'inline-flex', gap: 40, marginTop: 28, padding: '20px 28px', background: 'rgba(26, 10, 10, 0.82)', borderRadius: 12, flexWrap: 'wrap' }}>
            {stats}
          </div>
        )}
      </div>

      {mobileCards && (
        // Inline styles above are the desktop design; on phones these rules
        // override them (hence !important). Text is near-black on solid white.
        <style>{`
          @media (max-width: 640px) {
            .rb-hero--mcards {
              padding: calc(84px + clamp(72px, 13vh, 128px)) 0 0 !important;
              /* Frame the house (not the sky) in the photo strip under the nav. */
              background-size: 140% auto !important;
              background-position: 70% calc(84px - 33vw) !important;
              background-repeat: no-repeat !important;
            }
            .rb-hero--mcards .rb-hero-panel {
              display: block !important;
              width: 100%;
              background: #ffffff !important;
              border-radius: 0 !important;
              padding: 24px 20px 26px !important;
            }
            .rb-hero--mcards .rb-hero-badge {
              background: #f2f2f2 !important;
              border-color: #e0e0e0 !important;
              color: #1a1a1a !important;
              margin-bottom: 14px !important;
              font-size: 12.5px !important;
            }
            .rb-hero--mcards .rb-hero-title {
              color: #111111 !important;
              font-size: clamp(32px, 9.4vw, 40px) !important;
              line-height: 1.12 !important;
              margin-bottom: 12px !important;
            }
            .rb-hero--mcards .rb-hero-sub {
              color: #2b2b2b !important;
              font-size: 16px !important;
              font-weight: 400 !important;
              line-height: 1.5 !important;
              margin-bottom: 20px !important;
            }
            .rb-hero--mcards .rb-hero-actions { gap: 10px !important; flex-wrap: nowrap !important; }
            .rb-hero--mcards .rb-hero-actions > * {
              flex: 1 1 0;
              text-align: center;
              padding: 14px 12px !important;
              white-space: nowrap;
            }
            .rb-hero--mcards .rb-hero-actions > * + * {
              background: #ffffff !important;
              color: #111111 !important;
              border: 1px solid #cfcfcf !important;
              font-weight: 600 !important;
            }
            .rb-hero--mcards .rb-hero-stats {
              display: grid !important;
              grid-template-columns: repeat(3, 1fr);
              gap: 14px !important;
              width: 100%;
              margin-top: 0 !important;
              padding: 18px 20px 20px !important;
              background: #ffffff !important;
              border-radius: 0 !important;
              border-top: 1px solid #e6e6e6;
            }
            .rb-hero--mcards .rb-hero-stats span:first-child {
              color: #111111 !important;
              font-size: 26px !important;
            }
            .rb-hero--mcards .rb-hero-stats span:last-child {
              color: #444444 !important;
              display: block;
              font-size: 12px !important;
              line-height: 1.35;
            }
          }
        `}</style>
      )}
    </div>
  );
}
