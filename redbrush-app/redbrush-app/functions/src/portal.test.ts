import { describe, it, expect } from 'vitest';
import { draftSchema, missingForSubmit, slugify, type Application } from './portal';
import { isAdminToken, painterIdOf } from './roles';

const complete: Application = {
  business: { displayName: 'Oak Ridge Painting', legalName: 'Oak Ridge Painting LLC', contactName: 'Sam Lee', phone: '(916) 555-0100', website: 'https://oak.example', yearsInBusiness: 8, crewSize: 4, bio: 'Family-run residential repaint specialists serving Placer County since 2017.' },
  license: { number: '1045678', classification: 'C-33 Painting & Decorating', expires: '2099-01-01', doc: { path: 'painters/p1/documents/license-1.pdf', name: 'l.pdf', contentType: 'application/pdf', size: 1000 } },
  insurance: { carrier: 'Acme', policyNumber: 'GL-1', coverage: '$1,000,000', expires: '2099-01-01', doc: { path: 'painters/p1/documents/insurance-1.pdf' }, workersComp: 'exempt', workersCompPolicy: '' },
  services: ['interior-painting'],
  serviceAreas: ['roseville'],
  references: [{ name: 'A', phone: '9165550101' }, { name: 'B', phone: '916-555-0102', relationship: 'Past client' }],
  portfolio: { photos: [1, 2, 3].map((n) => ({ path: `painters/p1/portfolio/${n}.jpg` })), links: [] },
  agreements: { terms: true, accuracy: true, verification: true },
};

describe('painter application', () => {
  it('accepts a complete application', () => {
    expect(draftSchema.parse(complete)).toBeTruthy();
    expect(missingForSubmit(complete, '2026-09-25')).toEqual([]);
  });
  it('accepts an empty draft', () => {
    expect(draftSchema.parse({})).toEqual({});
    expect(missingForSubmit({}).length).toBeGreaterThan(10);
  });
  it('rejects unknown fields (no smuggling status/badges)', () => {
    expect(draftSchema.safeParse({ status: 'vetted' }).success).toBe(false);
    expect(draftSchema.safeParse({ business: { status: 'vetted' } }).success).toBe(false);
    expect(draftSchema.safeParse({ license: { verified: true } }).success).toBe(false);
  });
  it('flags expired credentials, short bio, missing refs/photos/agreements', () => {
    const a: Application = { ...complete, license: { ...complete.license, expires: '2020-01-01' },
      business: { ...complete.business, bio: 'short' }, references: [{ name: 'A', phone: '123' }],
      portfolio: { photos: [] }, agreements: { terms: true } };
    const m = missingForSubmit(a, '2026-09-25');
    expect(m).toContain('License expiration date (must be current)');
    expect(m).toContain('About your business (at least 40 characters)');
    expect(m).toContain('Two references with name and phone');
    expect(m).toContain('At least 3 portfolio photos');
    expect(m).toContain('Accept all agreements');
  });
  it('validates license number format', () => {
    expect(missingForSubmit({ ...complete, license: { ...complete.license, number: 'ABC' } }, '2026-09-25')).toContain('CSLB license number');
  });
  it('slugifies', () => { expect(slugify('  Oak Ridge Painting, LLC!')).toBe('oak-ridge-painting-llc'); });
});

describe('roles', () => {
  it('recognises admins by role or legacy claim', () => {
    expect(isAdminToken({ admin: true })).toBe(true);
    expect(isAdminToken({ role: 'admin' })).toBe(true);
    expect(isAdminToken({ role: 'painter', painterId: 'x' })).toBe(false);
    expect(isAdminToken({ admin: 'true' })).toBe(false);
  });
  it('scopes painters to their painterId', () => {
    expect(painterIdOf({ role: 'painter', painterId: 'p1' })).toBe('p1');
    expect(painterIdOf({ role: 'painter' })).toBe(null);
    expect(painterIdOf({ role: 'admin', painterId: 'p1' })).toBe(null);
  });
});
