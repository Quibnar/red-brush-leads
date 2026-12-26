import { describe, it, expect } from 'vitest';
import { classifyZip, normalizeZip, areaLabel, outOfAreaPrefix, milesBetween, SERVICE_RADIUS_MI } from './service-area';

describe('normalizeZip', () => {
  it('extracts a 5-digit ZIP', () => {
    expect(normalizeZip('95661')).toBe('95661');
    expect(normalizeZip(' 95661-1234 ')).toBe('95661');
    expect(normalizeZip('z:95661')).toBe('95661');
    expect(normalizeZip('')).toBeNull();
    expect(normalizeZip(undefined)).toBeNull();
    expect(normalizeZip('abc')).toBeNull();
  });
});

describe('classifyZip — real leads we have seen', () => {
  it.each(['95377', '95209', '95319'])('%s (Tracy / Stockton / Empire) is out of area', (z) => {
    const t = classifyZip(z);
    expect(t.status).toBe('out');
    expect(t.miles!).toBeGreaterThan(SERVICE_RADIUS_MI);
  });
  it.each(['95661', '95678', '95758', '95630', '95762', '95843', '95833', '95827', '95683', '95616', '95814'])(
    '%s (Sacramento area) is in area', (z) => {
      const t = classifyZip(z);
      expect(t.status).toBe('in');
      expect(t.miles!).toBeLessThanOrEqual(SERVICE_RADIUS_MI);
    });
  it.each(['95603', '95602', '95667', '95682', '95632', '95616'])(
    '%s (Auburn / Placerville / Shingle Springs / Galt / Davis) is in area with the Carmichael center', (z) => {
      expect(classifyZip(z).status).toBe('in');
    });
  it.each(['95240', '95687'])('%s (Lodi / Vacaville) is out of area', (z) => {
    expect(classifyZip(z).status).toBe('out');
  });
  it('names the place and distance', () => {
    const t = classifyZip('95209');
    expect(t.place).toBe('Stockton');
    expect(areaLabel(t)).toMatch(/^Stockton, \d+ mi$/);
    expect(outOfAreaPrefix(t)).toMatch(/^⚠ Out of area \(Stockton, \d+ mi\) — $/);
  });
});

describe('classifyZip — edge cases', () => {
  it('missing ZIP is unknown (never dropped)', () => {
    expect(classifyZip('').status).toBe('unknown');
    expect(outOfAreaPrefix(classifyZip(''))).toBe('');
  });
  it('a ZIP outside California is out', () => {
    const t = classifyZip('10001');
    expect(t.status).toBe('out');
    expect(t.reason).toBe('outside-table');
    expect(areaLabel(t)).toBe('ZIP 10001, over 150 mi');
  });
  it('an unplaced Sacramento-region ZIP is unknown, not out', () => {
    const t = classifyZip('95899');
    expect(['unknown', 'in']).toContain(t.status);
  });
  it('overrides win over distance', () => {
    expect(classifyZip('95209', { alwaysIn: ['95209'] }).status).toBe('in');
    expect(classifyZip('95661', { alwaysOut: ['95661'] }).status).toBe('out');
  });
  it('radius is configurable', () => {
    expect(classifyZip('95209', {}, 45).status).toBe('in');
  });
  it('milesBetween is sane', () => {
    expect(milesBetween(38.5816, -121.4944, 38.5816, -121.4944)).toBe(0);
    expect(Math.round(milesBetween(38.5816, -121.4944, 37.7749, -122.4194))).toBeGreaterThan(70);
  });
});
