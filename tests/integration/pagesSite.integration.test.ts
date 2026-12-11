import { describe, expect, it } from 'vite-plus/test';
import { branchSlug, renderLanding } from '../../scripts/pages/build-site';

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
});
