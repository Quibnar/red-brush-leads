import { useTheme, type StyleVersion } from './theme';

/**
 * Renders per-version placeholder imagery at named slots. The client supplies
 * final photography later; these stock images just show the intended treatment
 * per style version. Returns null when a slot has no image for the active
 * version.
 */

type Mode = 'banner' | 'wide' | 'framed';
interface ImgSpec { src: string; mode: Mode; alt: string; height?: number; caption?: string; overlay?: string; fullHeight?: boolean }

// The red "hue filter" used across V3 photography.
const RED_OVERLAY = 'linear-gradient(0deg, rgba(226,17,26,0.9) 0%, rgba(226,17,26,0.7) 100%)';

const MAP: Record<string, Partial<Record<StyleVersion, ImgSpec>>> = {
  // Wide/short band at the base of every page, above the footer.
  // V1 only — removed from V3 this round.
  pageFoot: {
    v1: { src: '/stock/colors_1.jpg', mode: 'banner', alt: 'Paint color samples', height: 200 },
  },
  // V1 only: image directly above the "Homeowner Experience" section, framed
  // to match the About-page hero image (contained, rounded, shadowed).
  homeTopBanner: {
    v1: { src: '/stock/interior_2.jpg', mode: 'wide', alt: 'A room being freshly painted' },
  },
  // V3 full-bleed content bands (like the header, but WITHOUT the red filter).
  // fullHeight → render the whole image at natural aspect (not cover-cropped).
  homeBand: {
    v3: { src: '/stock/stock_2.png', mode: 'banner', alt: 'A bright room mid-project', fullHeight: true },
  },
  hiwBand: {
    v3: { src: '/stock/stock_4.png', mode: 'banner', alt: 'Close-up of a brush painting a wall', fullHeight: true },
  },
  aboutBand: {
    v3: { src: '/stock/stock_3.png', mode: 'banner', alt: 'A freshly painted, finished living room', fullHeight: true },
  },
  // About: image directly below the hero, fit to the content width beneath it.
  aboutHero: {
    v1: { src: '/stock/paint_1.jpg', mode: 'wide', alt: 'A freshly painted, finished living room' },
    v2: { src: '/stock/stock_3.png', mode: 'framed', alt: 'A freshly painted, finished living room' },
  },
  // Thank-you: image beneath the header on the "what happens next" view.
  thankyou: {
    v1: { src: '/stock/interior_1.jpg', mode: 'wide', alt: 'A room being freshly painted' },
    v2: { src: '/stock/stock_2.png', mode: 'framed', alt: 'A room being freshly painted' },
    v3: { src: '/stock/stock_2.png', mode: 'banner', alt: 'A room being freshly painted', height: 300, overlay: RED_OVERLAY },
  },
  // Version 2 compositional images that break up the white space on the home page.
  homeShowcase: {
    v2: { src: '/stock/stock_3.png', mode: 'framed', alt: 'A beautifully finished interior', caption: 'Real projects, real painters — the result homeowners actually want.' },
  },
  homeMid: {
    v2: { src: '/stock/stock_2.png', mode: 'framed', alt: 'Prepping and painting a bright room' },
  },
};

export default function ThemeImage({ slot }: { slot: keyof typeof MAP | string }) {
  const { version, palette } = useTheme();
  const spec = MAP[slot]?.[version];
  if (!spec) return null;

  if (spec.mode === 'banner') {
    const imgStyle: React.CSSProperties = spec.fullHeight
      ? { display: 'block', width: '100%', height: 'auto' }
      : { display: 'block', width: '100%', height: `clamp(150px, 60vw, ${spec.height ?? 200}px)`, objectFit: 'cover' };
    return (
      <div style={{ width: '100%', position: 'relative', lineHeight: 0 }}>
        <img
          src={spec.src}
          alt={spec.alt}
          loading="lazy"
          style={imgStyle}
        />
        {spec.overlay && (
          <div style={{ position: 'absolute', inset: 0, background: spec.overlay, pointerEvents: 'none' }} />
        )}
      </div>
    );
  }

  const maxWidth = spec.mode === 'framed' ? 1000 : 1200;
  const radius = spec.mode === 'framed' ? 20 : 16;
  return (
    <section style={{ padding: spec.mode === 'framed' ? '8px 32px 48px' : '0 32px' }}>
      <figure style={{ maxWidth, margin: '0 auto' }}>
        <img
          src={spec.src}
          alt={spec.alt}
          loading="lazy"
          style={{
            display: 'block', width: '100%', maxHeight: spec.mode === 'framed' ? 380 : 440,
            objectFit: 'cover', borderRadius: radius,
            boxShadow: palette.card.shadow,
            border: `1px solid ${palette.card.border}`,
          }}
        />
        {spec.caption && (
          <figcaption style={{ textAlign: 'center', marginTop: 14, fontSize: 14, color: palette.body, fontStyle: 'italic', fontFamily: 'var(--font-sans)' }}>
            {spec.caption}
          </figcaption>
        )}
      </figure>
    </section>
  );
}
