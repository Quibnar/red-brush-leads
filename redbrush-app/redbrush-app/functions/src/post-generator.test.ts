import { describe, it, expect } from 'vitest';
import {
  canTransition, countStyleTerms, extractJson, imagePrompt, normalizeSettings, parsePitches, renderDigest,
  safeSiteLink, summarizeLeads, summarizeSessions, withUtm, type Pitch,
} from './post-generator-lib';

const SITE = 'https://redbrushpainting.com';
const good: Pitch = {
  idea: 'Warm greige whole-home palette',
  angle: 'A calm living room showing a five-color greige palette homeowners can copy.',
  whyNow: [{ signal: 'Interior leads up 30% month over month', source: 'internal', url: '' }],
  template: 'palette',
  kicker: 'The whole-home palette',
  headline: 'Warm Greige & Bronze',
  palette: [
    { brand: 'Sherwin-Williams', name: 'Agreeable Gray', code: 'SW 7029', hex: '#D1CBC1' },
    { brand: 'Sherwin-Williams', name: 'Urbane Bronze', code: 'SW 7048', hex: '54504a' },
  ],
  scene: 'Bright open-plan living room with oak floors, linen sofa, walls in the dominant color.',
  pinTitle: 'Warm Greige Paint Palette for a Cozy Living Room',
  pinDescription: 'A warm greige whole-home palette with a bronze accent. See how it looks and get matched with local painters.',
  altText: 'Living room with warm greige walls and a bronze accent door.',
  link: 'https://redbrushpainting.com/services/interior-painting?x=1',
  keywords: ['greige paint', 'living room colors'],
};

describe('pitch parsing', () => {
  it('accepts a valid pitch and normalizes hex + link', () => {
    const { pitches, errors } = parsePitches({ pitches: [good] }, SITE);
    expect(errors).toEqual([]);
    expect(pitches[0].palette[1].hex).toBe('#54504A');
    expect(pitches[0].link).toBe('https://redbrushpainting.com/services/interior-painting');
  });
  it('rejects bad pitches with a reason, keeps good ones', () => {
    const bad = { ...good, palette: [{ brand: 'X', name: 'Y', code: '', hex: 'zzz' }] };
    const { pitches, errors } = parsePitches({ pitches: [bad, good] }, SITE);
    expect(pitches).toHaveLength(1);
    expect(errors[0]).toMatch(/pitch 0/);
  });
  it('coerces an unknown template to palette', () => {
    const { pitches } = parsePitches([{ ...good, template: 'carousel' }], SITE);
    expect(pitches[0].template).toBe('palette');
  });
});

describe('links', () => {
  it('only allows our own site', () => {
    expect(safeSiteLink('https://evil.example/x', SITE)).toBe(SITE + '/');
    expect(safeSiteLink('/painters/interior-painting/folsom', SITE)).toBe(SITE + '/painters/interior-painting/folsom');
    expect(safeSiteLink('https://www.redbrushpainting.com/news/a', SITE)).toBe(SITE + '/news/a');
    expect(safeSiteLink('javascript:alert(1)', SITE)).toBe(SITE + '/');
  });
  it('adds attribution UTMs', () => {
    const u = new URL(withUtm(SITE + '/contact', 'abc123'));
    expect(u.searchParams.get('utm_source')).toBe('pinterest');
    expect(u.searchParams.get('utm_content')).toBe('abc123');
  });
});

describe('extractJson', () => {
  it('reads fenced and bare JSON', () => {
    expect(extractJson('hi\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Sure: {"pitches":[]} done')).toEqual({ pitches: [] });
    expect(extractJson('nothing here')).toBeUndefined();
  });
});

describe('digests (privacy: counts only)', () => {
  const now = new Date('2026-09-27T12:00:00Z');
  const iso = (daysAgo: number) => new Date(now.getTime() - daysAgo * 86400000).toISOString();
  const leads = [
    { createdAtISO: iso(2), projectType: 'cabinets', description: 'Want sage green kitchen cabinets', source: { citySlug: 'roseville', utm: { utm_source: 'pinterest', utm_content: 'p1' } } },
    { createdAtISO: iso(5), projectType: 'interior', description: 'Accent wall, navy', source: { citySlug: 'folsom' } },
    { createdAtISO: iso(40), projectType: 'exterior', source: { citySlug: 'roseville' } },
    { createdAtISO: iso(200), projectType: 'exterior' },
  ];
  it('summarizes leads by window and counts style words', () => {
    const d = summarizeLeads(leads, now);
    expect(d.last30).toBe(2);
    expect(d.prev30).toBe(1);
    expect(d.last90).toBe(3);
    expect(d.byCity90[0]).toEqual(['roseville', 2]);
    expect(d.fromPinterest90).toBe(1);
    expect(d.byPost.p1).toBe(1);
    const terms = Object.fromEntries(d.styleTerms90);
    expect(terms.sage).toBe(1);
    expect(terms.cabinet).toBe(1);
    expect(terms['accent wall']).toBe(1);
  });
  it('never puts lead text into the rendered digest', () => {
    const text = renderDigest({
      now, leads: summarizeLeads(leads, now), sessions: summarizeSessions([], now),
      services: [], cities: [], articles: [], history: [], pinterestTrends: [], guidance: '', siteOrigin: SITE,
    });
    expect(text).not.toMatch(/Want sage green kitchen/);
    expect(text).toMatch(/sage 1/);
  });
  it('skips bots and old sessions', () => {
    const s = summarizeSessions([
      { firstSeenAtISO: iso(1), landingPage: '/services/cabinet-painting?gclid=1', status: 'converted' },
      { firstSeenAtISO: iso(1), landingPage: '/', isBot: true },
      { firstSeenAtISO: iso(60), landingPage: '/' },
    ], now);
    expect(s.humanSessions30).toBe(1);
    expect(s.topLanding30[0]).toEqual({ page: '/services/cabinet-painting', sessions: 1, converted: 1 });
  });
  it('matches whole words only', () => {
    expect(countStyleTerms(['redwood deck'])).toEqual({ deck: 1 });
  });
});

describe('workflow', () => {
  it('enforces stage transitions', () => {
    expect(canTransition('approvePitch', 'pitch')).toBe(true);
    expect(canTransition('approvePitch', 'posted')).toBe(false);
    expect(canTransition('schedule', 'pitch')).toBe(false);
    expect(canTransition('schedule', 'ready')).toBe(true);
    expect(canTransition('nope', 'ready')).toBe(false);
  });
  it('clamps settings', () => {
    const s = normalizeSettings({ pitchesPerNight: 99, imagesPerRun: 0, postTime: 'noon', nightly: false });
    expect(s.pitchesPerNight).toBe(8);
    expect(s.imagesPerRun).toBe(1);
    expect(s.postTime).toBe('09:00');
    expect(s.nightly).toBe(false);
  });
  it('image prompt forbids text and names the colors', () => {
    const p = imagePrompt(good, true);
    expect(p).toMatch(/NO text/);
    expect(p).toMatch(/Agreeable Gray \(#D1CBC1\)/);
    expect(p).toMatch(/reference images/);
  });
});
