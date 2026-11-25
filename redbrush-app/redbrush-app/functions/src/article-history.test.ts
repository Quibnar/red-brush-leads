import { describe, it, expect } from 'vitest';
import { revisionFor, changedFields, stableStringify, wordCount } from './article-history';

const base = {
  title: 'How Much Does Interior Painting Cost?',
  slug: 'interior-painting-cost',
  status: 'draft',
  body: 'One two three four five',
  tags: ['cost', 'interior'],
  updatedAtISO: '2026-10-01T00:00:00.000Z',
};
const AT = '2026-10-04T12:00:00.000Z';

describe('revisionFor', () => {
  it('records nothing when an article is created (nothing was overwritten)', () => {
    expect(revisionFor('a1', null, base, AT)).toBeNull();
  });

  it('saves the PREVIOUS version when an article is edited', () => {
    const after = { ...base, body: 'A completely rewritten body' };
    const rev = revisionFor('a1', base, after, AT)!;
    expect(rev.changeType).toBe('update');
    expect(rev.before).toEqual(base); // the version that was replaced, intact
    expect(rev.changedFields).toEqual(['body']);
    expect(rev.savedAtISO).toBe(AT);
    expect(rev.summary).toEqual({ title: base.title, slug: base.slug, status: 'draft', words: 5 });
  });

  it('saves the whole article when it is deleted, so it can be restored', () => {
    const rev = revisionFor('a1', base, null, AT)!;
    expect(rev.changeType).toBe('delete');
    expect(rev.before).toEqual(base);
    expect(rev.changedFields).toEqual([]);
  });

  it('skips a save that changed nothing', () => {
    expect(revisionFor('a1', base, { ...base }, AT)).toBeNull();
  });

  it('skips a save that only bumped the updatedAtISO stamp', () => {
    expect(revisionFor('a1', base, { ...base, updatedAtISO: AT }, AT)).toBeNull();
  });

  it('skips approval / scheduling bookkeeping (not content)', () => {
    const after = { ...base, approval: { versionKey: 'k' }, scheduledForISO: AT, publishBlocked: { reason: 'x' } };
    expect(revisionFor('a1', base, after, AT)).toBeNull();
    expect(revisionFor('a1', after, { ...base, approvalCleared: { reason: 'Edited' } }, AT)).toBeNull();
  });

  it('treats publishing as a change worth recording', () => {
    const rev = revisionFor('a1', base, { ...base, status: 'published', publishedAtISO: AT }, AT)!;
    expect(rev.changedFields).toEqual(['publishedAtISO', 'status']);
    expect(rev.summary.status).toBe('draft');
  });

  it('notices a removed field', () => {
    const { tags: _drop, ...noTags } = base;
    expect(revisionFor('a1', base, noTags, AT)!.changedFields).toEqual(['tags']);
  });
});

describe('helpers', () => {
  it('compares objects regardless of key order', () => {
    expect(stableStringify({ a: 1, b: [1, { c: 2, d: 3 }] })).toBe(stableStringify({ b: [1, { d: 3, c: 2 }], a: 1 }));
  });
  it('sees array order changes as a change', () => {
    expect(changedFields({ tags: ['a', 'b'] }, { tags: ['b', 'a'] })).toEqual(['tags']);
  });
  it('counts words and tolerates missing bodies', () => {
    expect(wordCount('  Two-story   exterior\nstucco ')).toBe(3);
    expect(wordCount(undefined)).toBe(0);
  });
});
