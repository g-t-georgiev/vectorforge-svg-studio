import { describe, expect, it } from 'vite-plus/test';
import {
  CACHE_FORMAT,
  branchSlug,
  cacheKey,
  isCacheHit,
  renderLanding,
  staleCacheEntries,
  usesCache,
} from '../../scripts/pages/build-site';

const branch = (overrides: Partial<Parameters<typeof renderLanding>[0][number]> = {}) => ({
  name: 'main',
  slug: 'main',
  sha: '0123456789abcdef0123456789abcdef01234567',
  date: '2026-12-03T12:00:00+00:00',
  author: 'Ada',
  subject: 'Add things',
  isDefault: true,
  status: 'ok' as const,
  ...overrides,
});

describe('GitHub Pages site', () => {
  it('turns branch names into safe path segments', () => {
    expect(branchSlug('main')).toBe('main');
    expect(branchSlug('feat/layers-lock')).toBe('feat-layers-lock');
    expect(branchSlug('fix/a b//c')).toBe('fix-a-b-c');
    expect(branchSlug('///')).toBe('branch');
  });

  it('lists branches with links, commit details and badges', () => {
    const html = renderLanding(
      [branch(), branch({ name: 'feat/x', slug: 'feat-x', isDefault: false })],
      'owner/repo',
      '2026-12-03T13:00:00.000Z',
    );
    expect(html).toContain('href="b/main/"');
    expect(html).toContain('href="b/feat-x/"');
    expect(html).toContain(
      'https://github.com/owner/repo/commit/0123456789abcdef0123456789abcdef01234567',
    );
    expect(html).toContain('>0123456<');
    expect(html).toContain('<time datetime="2026-12-03T12:00:00+00:00"');
  });

  it('labels the long-lived branches and links the favicon', () => {
    const html = renderLanding(
      [
        branch(),
        branch({ name: 'dev', slug: 'dev', isDefault: false }),
        branch({ name: 'feat/x', slug: 'feat-x', isDefault: false }),
      ],
      null,
      'now',
    );
    expect(html).toContain('<span class="badge">release</span>');
    expect(html).toContain('<span class="badge">development</span>');
    expect(html.match(/class="badge">(release|development)</g)).toHaveLength(2);
    expect(html).toContain('<link rel="icon" href="icon.svg"');
  });

  it('escapes branch names, commit messages and authors', () => {
    const html = renderLanding(
      [
        branch({
          name: 'x"><img src=x onerror=alert(1)>',
          slug: 'x-img',
          subject: '<script>alert(1)</script>',
          author: '"Mallory" <m@x>',
        }),
      ],
      'owner/repo',
      'now',
    );
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<script>alert(1)');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&quot;Mallory&quot; &lt;m@x&gt;');
  });

  it('shows a failed build without a link', () => {
    const html = renderLanding(
      [
        branch({
          name: 'broken',
          slug: 'broken',
          isDefault: false,
          status: 'failed',
          error: 'tsc failed',
        }),
      ],
      null,
      'now',
    );
    expect(html).not.toContain('href="b/broken/"');
    expect(html).toContain('build failed');
    expect(html).toContain('title="tsc failed"');
  });

  describe('build cache', () => {
    const sha = '0123456789abcdef0123456789abcdef01234567';
    const stored = (overrides: Record<string, unknown> = {}) => ({
      ...cacheKey(sha, ['v1.4.0'], '1.3.0'),
      ...overrides,
    });

    it('reuses a build of the same commit, tags and Bun', () => {
      expect(isCacheHit(stored(), cacheKey(sha, ['v1.4.0'], '1.3.0'))).toBe(true);
      // Tag order from git does not matter.
      expect(
        isCacheHit(cacheKey(sha, ['b', 'a'], '1.3.0'), cacheKey(sha, ['a', 'b'], '1.3.0')),
      ).toBe(true);
    });

    it('rebuilds when the commit, its tags, the toolchain or the format change', () => {
      const wanted = cacheKey(sha, ['v1.4.0'], '1.3.0');
      expect(isCacheHit(stored({ sha: 'f'.repeat(40) }), wanted)).toBe(false);
      // A release tag added later changes the stamped APP_VERSION.
      expect(isCacheHit(cacheKey(sha, [], '1.3.0'), wanted)).toBe(false);
      expect(isCacheHit(stored(), cacheKey(sha, [], '1.3.0'))).toBe(false);
      expect(isCacheHit(stored({ bun: '1.4.0' }), wanted)).toBe(false);
      expect(isCacheHit(stored({ format: CACHE_FORMAT + 1 }), wanted)).toBe(false);
    });

    it('treats a missing or damaged build.json as a miss', () => {
      const wanted = cacheKey(sha, [], '1.3.0');
      expect(isCacheHit(null, wanted)).toBe(false);
      expect(isCacheHit('garbage', wanted)).toBe(false);
      expect(isCacheHit({ sha }, wanted)).toBe(false);
      expect(isCacheHit(stored({ tags: 'v1.4.0' }), cacheKey(sha, ['v1.4.0'], '1.3.0'))).toBe(
        false,
      );
    });

    it('never caches the working tree of a local preview', () => {
      expect(usesCache({ inPlace: false, cacheEnabled: true })).toBe(true);
      expect(usesCache({ inPlace: true, cacheEnabled: true })).toBe(false);
      expect(usesCache({ inPlace: false, cacheEnabled: false })).toBe(false);
    });

    it('prunes builds of commits no branch points at, and half-written entries', () => {
      expect(staleCacheEntries(['aaa', 'bbb', 'ccc', '.tmp-ddd-123'], ['bbb', 'ddd'])).toEqual([
        'aaa',
        'ccc',
        '.tmp-ddd-123',
      ]);
      expect(staleCacheEntries([], ['aaa'])).toEqual([]);
    });
  });
});
