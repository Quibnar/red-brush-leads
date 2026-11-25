import { describe, it, expect } from 'vitest';
import { normalizeScoutSettings, opportunities, parseIdeas, renderSearchConsole, rollUpQueries, seasonalNotes } from './news-scout-lib';
import { pickSite } from './search-console';

const idea = {
  title: 'When to paint your exterior in Sacramento',
  angle: 'Timing guide for exterior painting around heat, smoke and rain.',
  targetQuery: 'best time to paint house exterior sacramento',
  outline: ['When is the best month?', 'Can you paint in 100°F heat?', 'What about wildfire smoke?'],
  evidence: [{ signal: 'Ranks at position 18 for "best time to paint house exterior"', source: 'search-console', url: '' }],
  category: 'Seasonal',
};

describe('search console', () => {
  const rows = [
    { keys: ['House painters Folsom', 'https://redbrushpainting.com/painters/folsom'], clicks: 2, impressions: 100, position: 12 },
    { keys: ['house painters folsom', 'https://redbrushpainting.com/'], clicks: 0, impressions: 100, position: 20 },
    { keys: ['paint cost', 'https://redbrushpainting.com/news/cost'], clicks: 5, impressions: 40, position: 3 },
    { keys: ['rare', 'https://redbrushpainting.com/'], clicks: 0, impressions: 2, position: 30 },
  ];
  it('rolls rows up by query with impression-weighted position', () => {
    const q = rollUpQueries(rows);
    expect(q[0]).toMatchObject({ query: 'house painters folsom', impressions: 200, clicks: 2, position: 16 });
    expect(opportunities(q).map((x) => x.query)).toEqual(['house painters folsom']);
  });
  it('renders for the prompt, including news landings', () => {
    const t = renderSearchConsole({ site: 'sc-domain:redbrushpainting.com', startDate: 'a', endDate: 'b', queries: rollUpQueries(rows) });
    expect(t).toContain('"house painters folsom" — 200 impressions');
    expect(t).toMatch(/Searches landing on News articles:\n- "paint cost"/);
    expect(renderSearchConsole({ error: 'not connected' })).toBe('(not available: not connected)');
  });
  it('prefers the domain property, else the matching URL prefix', () => {
    expect(pickSite([{ siteUrl: 'https://redbrushpainting.com/', permissionLevel: 'siteRestrictedUser' }, { siteUrl: 'sc-domain:redbrushpainting.com', permissionLevel: 'siteOwner' }], 'https://redbrushpainting.com')).toBe('sc-domain:redbrushpainting.com');
    expect(pickSite([{ siteUrl: 'https://www.redbrushpainting.com/', permissionLevel: 'siteFullUser' }], 'https://redbrushpainting.com')).toBe('https://www.redbrushpainting.com/');
    expect(pickSite([{ siteUrl: 'https://other.com/' }], 'https://redbrushpainting.com')).toBeNull();
  });
});

describe('ideas', () => {
  it('keeps valid ideas and drops duplicates of existing articles or ideas', () => {
    const r = parseIdeas({ ideas: [idea, { ...idea }, { ...idea, title: 'The Complete Guide to Hiring a Painter in Sacramento' }, { title: 'x' }] },
      ['The Complete Guide to Hiring a Painter in Sacramento']);
    expect(r.ideas).toHaveLength(1);
    expect(r.errors.join('\n')).toMatch(/idea 1: duplicates/);
    expect(r.errors.join('\n')).toMatch(/idea 2: duplicates/);
    expect(r.errors.join('\n')).toMatch(/idea 3:/);
  });
  it('requires a URL for web evidence', () => {
    const r = parseIdeas([{ ...idea, evidence: [{ signal: 'Trend article says so', source: 'web', url: '' }] }], []);
    expect(r.ideas).toEqual([]);
    const ok = parseIdeas([{ ...idea, evidence: [{ signal: 'Trend article', source: 'web', url: 'https://example.com/a' }, { signal: 'no url', source: 'web' }] }], []);
    expect(ok.ideas[0].evidence).toHaveLength(1);
  });
  it('gives this month and next month from the Sacramento calendar', () => {
    const t = seasonalNotes(new Date('2026-10-04T12:00:00Z'));
    expect(t).toMatch(/^October \(now\): Final dry weeks/);
    expect(t).toMatch(/November \(next/);
  });
  it('normalizes scout settings', () => {
    expect(normalizeScoutSettings(undefined)).toEqual({ nightly: true, ideasPerNight: 3, maxPending: 12, guidance: '' });
    expect(normalizeScoutSettings({ nightly: false, ideasPerNight: 99, maxPending: 0, guidance: 'Focus on Folsom' }))
      .toEqual({ nightly: false, ideasPerNight: 6, maxPending: 1, guidance: 'Focus on Folsom' });
  });
});
