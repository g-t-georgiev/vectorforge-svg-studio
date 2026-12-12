/**
 * Builds the GitHub Pages site: one web-app build per active branch, plus a landing page.
 *
 *   _site/index.html          landing page listing every branch with its latest commit
 *   _site/branches.json       the same data, for tooling
 *   _site/b/<slug>/           that branch's build of the web app
 *
 * Every active branch (origin/*) is checked out into its own worktree, installed and
 * built, so the site always matches the repository: deleted branches drop out, and
 * nothing is committed to git. A branch whose build fails is listed with the failure
 * instead of a link.
 *
 * Builds are cached by commit in PAGES_CACHE_DIR (`<sha>/site/` plus `<sha>/build.json`):
 * a branch whose commit, release tags and toolchain match a cached build reuses it
 * instead of building again (see `cacheKey`). Only successful builds are stored, and
 * entries for commits no branch points at any more are pruned after every run.
 *
 * Run from the repository root with all branches fetched:  bun run scripts/pages/build-site.ts
 * Environment: SITE_DIR (default _site), MAX_BRANCHES (default 30),
 *              PAGES_CACHE_DIR (default .pages-cache; PAGES_CACHE=0 builds everything),
 *              GITHUB_REPOSITORY (owner/name, for commit links),
 *              PAGES_LOCAL=1 to preview locally: lists local branches and builds the
 *              checked-out branch from the working tree, uncommitted changes included.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.cwd();
const SITE = path.resolve(ROOT, process.env.SITE_DIR ?? '_site');
const WORK = path.resolve(ROOT, '.pages-work');
const MAX_BRANCHES = Number(process.env.MAX_BRANCHES ?? 30);
const REPOSITORY = process.env.GITHUB_REPOSITORY ?? repositoryFromRemote();
const LOCAL = process.env.PAGES_LOCAL === '1';
const CACHE =
  process.env.PAGES_CACHE === '0'
    ? null
    : path.resolve(ROOT, process.env.PAGES_CACHE_DIR ?? '.pages-cache');

interface Branch {
  name: string;
  slug: string;
  sha: string;
  date: string;
  author: string;
  subject: string;
  isDefault: boolean;
  status: 'ok' | 'failed';
  error?: string;
  /** How the build got onto the site this run. */
  source?: 'built' | 'cached';
}

/**
 * What a branch build depends on besides the files of its commit. The web build stamps
 * APP_VERSION from the tags on its commit (`scripts/appVersion.ts`: a commit tagged
 * v<version> shows the plain version, any other adds `+<sha>`), so a release tag added
 * to an already built commit must rebuild it; and a new Bun can produce different output.
 * Bump `format` when the stored layout or the build recipe in this script changes.
 */
export interface CacheKey {
  format: number;
  sha: string;
  /** Tags pointing at the commit, sorted. */
  tags: string[];
  /** The Bun version that ran the build. */
  bun: string;
}

export const CACHE_FORMAT = 1;

export function cacheKey(sha: string, tags: readonly string[], bun: string): CacheKey {
  return { format: CACHE_FORMAT, sha, tags: [...tags].sort(), bun };
}

/** Whether a stored build (its build.json, or null when missing or unreadable) matches. */
export function isCacheHit(stored: unknown, wanted: CacheKey): boolean {
  if (!stored || typeof stored !== 'object') return false;
  const s = stored as Partial<CacheKey>;
  return (
    s.format === wanted.format &&
    s.sha === wanted.sha &&
    s.bun === wanted.bun &&
    Array.isArray(s.tags) &&
    s.tags.length === wanted.tags.length &&
    s.tags.every((tag, i) => tag === wanted.tags[i])
  );
}

/**
 * Whether a branch may use the cache at all. The working tree of a local preview has no
 * commit that describes it (uncommitted changes are built too), so it is always built
 * and never stored.
 */
export function usesCache(options: { inPlace: boolean; cacheEnabled: boolean }): boolean {
  return options.cacheEnabled && !options.inPlace;
}

/**
 * The cache entries to delete after a run: every entry that is not the commit of a branch
 * on the site, including half-written `.tmp-*` entries left by a cancelled run.
 */
export function staleCacheEntries(
  entries: readonly string[],
  liveShas: Iterable<string>,
): string[] {
  const live = new Set(liveShas);
  return entries.filter((entry) => !live.has(entry));
}

function git(...args: string[]): string {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
}

function repositoryFromRemote(): string | null {
  try {
    const url = git('remote', 'get-url', 'origin');
    const match = /github\.com[:/](.+?)(?:\.git)?$/.exec(url);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

/** A path segment for the branch: `feat/x` -> `feat-x`. */
export function branchSlug(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'branch';
}

/** The long-lived branches, listed first in this order, with the role shown on their card. */
export const LONG_LIVED_BRANCHES: Readonly<Record<string, string>> = {
  main: 'release',
  dev: 'development',
};

function branchRank(name: string): number {
  const index = Object.keys(LONG_LIVED_BRANCHES).indexOf(name);
  return index === -1 ? Number.MAX_SAFE_INTEGER : index;
}

/** The site is deployed from main, the release branch; its build must succeed. */
const RELEASE_BRANCH = 'main';

function listBranches(): Branch[] {
  const sep = '\u001f';
  const out = git(
    'for-each-ref',
    `--format=%(refname:short)${sep}%(objectname)${sep}%(committerdate:iso-strict)${sep}%(authorname)${sep}%(subject)`,
    LOCAL ? 'refs/heads' : 'refs/remotes/origin',
  );
  const branches = out
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [ref, sha, date, author, subject] = line.split(sep);
      const name = ref.replace(/^origin\//, '');
      return {
        name,
        slug: branchSlug(name),
        sha,
        date,
        author,
        subject,
        isDefault: name === RELEASE_BRANCH,
        status: 'failed' as const,
      };
    })
    // `origin/HEAD` is an alias of the default branch, not a branch of its own.
    .filter((b) => b.name !== 'HEAD' && b.name !== 'origin');
  branches.sort((a, b) =>
    a.isDefault !== b.isDefault
      ? a.isDefault
        ? -1
        : 1
      : branchRank(a.name) - branchRank(b.name) || b.date.localeCompare(a.date),
  );
  return branches.slice(0, MAX_BRANCHES);
}

function run(cmd: string, args: string[], cwd: string) {
  execFileSync(cmd, args, { cwd, stdio: 'pipe', encoding: 'utf8', env: process.env });
}

function currentBranch(): string | null {
  try {
    return git('symbolic-ref', '--short', 'HEAD');
  } catch {
    return null;
  }
}

function tagsAt(sha: string): string[] {
  return git('tag', '--points-at', sha).split('\n').filter(Boolean);
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** Copies a cached build onto the site when it matches; false when it has to be built. */
function reuseCached(branch: Branch, key: CacheKey): boolean {
  if (!CACHE) return false;
  const entry = path.join(CACHE, branch.sha);
  if (!isCacheHit(readJson(path.join(entry, 'build.json')), key)) return false;
  if (!fs.existsSync(path.join(entry, 'site', 'index.html'))) return false;
  fs.cpSync(path.join(entry, 'site'), path.join(SITE, 'b', branch.slug), { recursive: true });
  return true;
}

/** Stores a successful build; written aside and renamed, so a cancelled run leaves no half entry. */
function storeCached(branch: Branch, key: CacheKey, dist: string) {
  if (!CACHE) return;
  const entry = path.join(CACHE, branch.sha);
  const tmp = path.join(CACHE, `.tmp-${branch.sha}-${process.pid}`);
  try {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.cpSync(dist, path.join(tmp, 'site'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'build.json'), JSON.stringify(key, null, 2));
    fs.rmSync(entry, { recursive: true, force: true });
    fs.renameSync(tmp, entry);
  } catch (error) {
    // A cache that cannot be written only costs a rebuild next time.
    fs.rmSync(tmp, { recursive: true, force: true });
    console.log(`  (not cached: ${(error as Error).message})`);
  }
}

function pruneCache(branches: Branch[]) {
  if (!CACHE || !fs.existsSync(CACHE)) return;
  const stale = staleCacheEntries(
    fs.readdirSync(CACHE),
    branches.filter((b) => b.status === 'ok' && b.source).map((b) => b.sha),
  );
  for (const entry of stale) fs.rmSync(path.join(CACHE, entry), { recursive: true, force: true });
  if (stale.length) console.log(`Pruned ${stale.length} cached build(s).`);
}

function buildBranch(branch: Branch): Branch {
  // Local preview: the checked-out branch is built as it is on disk.
  const inPlace = LOCAL && branch.name === currentBranch();
  const cached = usesCache({ inPlace, cacheEnabled: CACHE !== null });
  const key = cached
    ? cacheKey(branch.sha, tagsAt(branch.sha), process.versions.bun ?? 'unknown')
    : null;
  if (key && reuseCached(branch, key)) {
    console.log(`  reused ${branch.name} (${branch.sha.slice(0, 7)})`);
    return { ...branch, status: 'ok', source: 'cached' };
  }
  const dir = inPlace ? ROOT : path.join(WORK, branch.slug);
  if (!inPlace) fs.rmSync(dir, { recursive: true, force: true });
  try {
    if (!inPlace) {
      git('worktree', 'add', '--force', '--detach', dir, branch.sha);
      run('bun', ['install', '--frozen-lockfile'], dir);
    }
    run('bun', ['run', 'build:web'], dir);
    const dist = path.join(dir, 'dist');
    if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error('no dist/index.html');
    fs.cpSync(dist, path.join(SITE, 'b', branch.slug), { recursive: true });
    // Only a build that succeeded reaches this point, so a failure is never cached.
    if (key) storeCached(branch, key, dist);
    console.log(
      `  built ${branch.name} (${branch.sha.slice(0, 7)})${inPlace ? ' from the working tree' : ''}`,
    );
    return { ...branch, status: 'ok', source: 'built' };
  } catch (error) {
    const err = error as { stderr?: string; message: string };
    const detail = (err.stderr || err.message).trim().split('\n').slice(-5).join('\n');
    console.log(`  FAILED ${branch.name}\n${detail}`);
    return { ...branch, status: 'failed', error: detail };
  } finally {
    if (!inPlace) {
      try {
        git('worktree', 'remove', '--force', dir);
      } catch {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderLanding(
  branches: Branch[],
  repository: string | null,
  builtAt: string,
): string {
  const repoUrl = repository ? `https://github.com/${repository}` : null;
  const rows = branches
    .map((b) => {
      const name = escapeHtml(b.name);
      const title =
        b.status === 'ok'
          ? `<a class="branch" href="b/${encodeURIComponent(b.slug)}/">${name}</a>`
          : `<span class="branch">${name}</span>`;
      const role = Object.hasOwn(LONG_LIVED_BRANCHES, b.name) ? LONG_LIVED_BRANCHES[b.name] : null;
      const badges = [
        role ? `<span class="badge">${escapeHtml(role)}</span>` : '',
        b.status === 'failed'
          ? `<span class="badge failed" title="${escapeHtml(b.error ?? '')}">build failed</span>`
          : '',
      ].join('');
      const shortSha = escapeHtml(b.sha.slice(0, 7));
      const sha = repoUrl
        ? `<a class="sha" href="${repoUrl}/commit/${encodeURIComponent(b.sha)}">${shortSha}</a>`
        : `<span class="sha">${shortSha}</span>`;
      const open =
        b.status === 'ok'
          ? `<a class="open" href="b/${encodeURIComponent(b.slug)}/" aria-label="Open ${name}">Open app →</a>`
          : '';
      return `
      <li class="card${b.status === 'failed' ? ' is-failed' : ''}">
        <div class="head">${title}${badges}${open}</div>
        <p class="subject">${escapeHtml(b.subject)}</p>
        <p class="meta">${sha}<span aria-hidden="true">·</span><span>${escapeHtml(b.author)}</span><span aria-hidden="true">·</span><time datetime="${escapeHtml(b.date)}" title="${escapeHtml(b.date)}">${escapeHtml(b.date)}</time></p>
      </li>`;
    })
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>VectorForge SVG Studio · branch previews</title>
  <link rel="icon" href="icon.svg" type="image/svg+xml" />
  <meta name="description" content="Live builds of the VectorForge SVG Studio web app, one per active branch." />
  <style>
    :root {
      color-scheme: light dark;
      --bg: #f8fafc; --card: #ffffff; --fg: #0f172a; --muted: #475569; --subtle: #94a3b8;
      --border: #e2e8f0; --accent: #2563eb; --accent-text: #2563eb; --danger: #dc2626;
      font-family: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif;
    }
    @media (prefers-color-scheme: dark) {
      :root { --bg: #0d1117; --card: #161b22; --fg: #e6edf3; --muted: #94a3b8; --subtle: #64748b;
        --border: #262c36; --accent: #2563eb; --accent-text: #60a5fa; --danger: #f87171; }
    }
    * { box-sizing: border-box; }
    body { margin: 0; background: var(--bg); color: var(--fg); }
    main { max-width: 56rem; margin: 0 auto; padding: 3rem 1.25rem 4rem; }
    header h1 { margin: 0; font-size: 1.6rem; letter-spacing: -0.01em; }
    header p { margin: 0.4rem 0 0; color: var(--muted); line-height: 1.5; }
    header a, footer a { color: var(--accent-text); }
    ul { list-style: none; margin: 2rem 0 0; padding: 0; display: grid; gap: 0.75rem; }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 1rem 1.1rem; }
    .card.is-failed { opacity: 0.8; }
    .head { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }
    .branch { font: 600 1rem ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: var(--fg); text-decoration: none; overflow-wrap: anywhere; }
    a.branch:hover, a.branch:focus-visible { color: var(--accent-text); text-decoration: underline; }
    .badge { font-size: 0.7rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em;
      padding: 0.15rem 0.45rem; border-radius: 999px; border: 1px solid var(--border); color: var(--muted); }
    .badge.failed { color: var(--danger); border-color: color-mix(in srgb, var(--danger) 40%, transparent); cursor: help; }
    .open { margin-left: auto; font-size: 0.85rem; font-weight: 600; color: #fff; background: var(--accent);
      padding: 0.35rem 0.7rem; border-radius: 6px; text-decoration: none; white-space: nowrap; }
    .open:hover, .open:focus-visible { filter: brightness(1.1); }
    .subject { margin: 0.55rem 0 0; line-height: 1.45; overflow-wrap: anywhere; }
    .meta { margin: 0.4rem 0 0; display: flex; gap: 0.45rem; flex-wrap: wrap; font-size: 0.85rem; color: var(--muted); }
    .sha { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: var(--accent-text); }
    footer { margin-top: 2.5rem; font-size: 0.8rem; color: var(--subtle); }
    a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px; }
  </style>
</head>
<body>
  <main>
    <header>
      <h1>VectorForge SVG Studio</h1>
      <p>Live builds of the web app, one per active branch. Open a branch to try that version in your browser.${
        repoUrl ? ` Source: <a href="${repoUrl}">${escapeHtml(repository!)}</a>.` : ''
      }</p>
    </header>
    <ul aria-label="Branches">${rows}
    </ul>
    <footer>Built <time datetime="${builtAt}" title="${builtAt}">${builtAt}</time> · ${branches.length} branch${
      branches.length === 1 ? '' : 'es'
    }</footer>
  </main>
  <script>
    // Show times relative to now; the exact time stays in the tooltip.
    const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
    const units = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]];
    for (const el of document.querySelectorAll('time[datetime]')) {
      const seconds = (new Date(el.dateTime).getTime() - Date.now()) / 1000;
      if (Number.isNaN(seconds)) continue;
      const [unit, size] = units.find(([, s]) => Math.abs(seconds) >= s) ?? ['second', 1];
      el.textContent = rtf.format(Math.round(seconds / size), unit);
    }
  </script>
</body>
</html>
`;
}

async function main() {
  fs.rmSync(SITE, { recursive: true, force: true });
  fs.mkdirSync(SITE, { recursive: true });
  fs.mkdirSync(WORK, { recursive: true });

  const branches = listBranches();
  console.log(`Building ${branches.length} branch(es) into ${path.relative(ROOT, SITE)}/`);
  const built = branches.map(buildBranch);
  fs.rmSync(WORK, { recursive: true, force: true });
  pruneCache(built);
  try {
    git('worktree', 'prune');
  } catch {
    // Nothing to prune.
  }

  const builtAt = new Date().toISOString();
  fs.writeFileSync(path.join(SITE, 'index.html'), renderLanding(built, REPOSITORY, builtAt));
  // The landing page's favicon: the web app's own icon.
  fs.copyFileSync(path.join(ROOT, 'public', 'icons', 'icon.svg'), path.join(SITE, 'icon.svg'));
  fs.writeFileSync(
    path.join(SITE, 'branches.json'),
    JSON.stringify({ builtAt, repository: REPOSITORY, branches: built }, null, 2),
  );
  // No .nojekyll: Pages serves the uploaded artifact as it is (Jekyll only runs when a
  // site is published from a branch), and upload-pages-artifact leaves out dotfiles.

  const failed = built.filter((b) => b.status === 'failed');
  const reused = built.filter((b) => b.source === 'cached');
  console.log(
    `Done: ${built.length - failed.length - reused.length} built, ${reused.length} reused, ${failed.length} failed.`,
  );
  // The default branch must build; other branches may fail without blocking the site.
  if (built.some((b) => b.isDefault && b.status === 'failed')) process.exit(1);
}

// Run when executed directly (tests import the helpers above).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main();
}
