/**
 * Builds the GitHub Pages site (the `pages` module): one web-app build per active branch, plus a
 * landing page listing them.
 *
 *   _site/index.html                      landing page (rendered here)
 *   _site/branches.json                   every branch with its latest commit and its build
 *   _site/<prefix>/<slug>/                that branch's build of the web app (`feat/x` -> `feat-x`)
 *   _site/<prefix>/<slug>/build.json      what that build was made from
 *
 * `<prefix>` is `pages.prefix` in template/project.json. Changing it on a live site moves every
 * preview, and installed web apps keep pointing at the old paths.
 *
 * Every active branch (origin/*) is checked out into its own worktree, installed and built with
 * `bun run build:web` (relative paths, output in dist/web), so the site always matches the
 * repository: deleted branches drop out, and nothing is committed to git. A branch whose build
 * fails is listed with the failure and without a build; only main must build.
 *
 * Builds are cached by commit in PAGES_CACHE_DIR (`<sha>/site/` and `<sha>/build.json`): a branch
 * whose commit, tags and Bun version match a cached build reuses it (see `cacheKey`). Only
 * successful builds are stored, and entries no branch points at any more are pruned each run.
 *
 * Run from the repository root with all branches fetched:  bun run pages:build
 * Environment: SITE_DIR (default _site), MAX_BRANCHES (default 30),
 *              PAGES_CACHE_DIR (default .pages-cache; PAGES_CACHE=0 builds everything),
 *              GITHUB_REPOSITORY (owner/name, for the landing page's links),
 *              PAGES_LOCAL=1 to preview locally: lists local branches and builds the
 *              checked-out branch from the working tree, uncommitted changes included.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/** What `<prefix>/<slug>/build.json` says. */
export interface BuildInfo {
  branch: string;
  sha: string;
  /** The Actions run that built it (empty outside Actions). */
  run: string;
  builtAt: string;
}

/** One entry of branches.json. */
export interface Branch {
  name: string;
  sha: string;
  date: string;
  author: string;
  subject: string;
  /** Where the build is served, relative to the site root. */
  path: string;
  /** The build on the site, or null when the branch failed to build. */
  build: BuildInfo | null;
  /** The end of the build's output when it failed. */
  error?: string;
  /** How the build got onto the site this run (not written to branches.json). */
  source?: "built" | "cached";
}

/** The long-lived branches, listed first in this order, with their role. */
export const LONG_LIVED_BRANCHES: readonly (readonly [string, string])[] = [
  ["main", "release"],
  ["dev", "integration"],
];

/** The site is deployed from main, the release branch; its build must succeed. */
const RELEASE_BRANCH = "main";

/** Refs under origin/ that are not branches to preview. */
const NOT_BRANCHES = new Set(["HEAD", "origin", "gh-pages"]);

/**
 * What a branch build depends on besides its commit's files: the tags at the commit (the app's
 * version stamp shows them) and the Bun that built it. Bump `format` when the stored layout or
 * the build recipe changes.
 */
export interface CacheKey {
  format: number;
  sha: string;
  tags: string[];
  bun: string;
}

export const CACHE_FORMAT = 1;

export function cacheKey(sha: string, tags: readonly string[], bun: string): CacheKey {
  return { format: CACHE_FORMAT, sha, tags: [...tags].sort(), bun };
}

/** Whether a stored build (its build.json, or null when missing or unreadable) matches. */
export function isCacheHit(stored: unknown, wanted: CacheKey): boolean {
  if (!stored || typeof stored !== "object") return false;
  const s = stored as Partial<CacheKey>;
  return (
    s.format === wanted.format &&
    s.sha === wanted.sha &&
    s.bun === wanted.bun &&
    JSON.stringify(s.tags) === JSON.stringify(wanted.tags)
  );
}

/** A local preview's working tree has no commit that describes it: never cached. */
export function usesCache(options: { inPlace: boolean; cacheEnabled: boolean }): boolean {
  return options.cacheEnabled && !options.inPlace;
}

/** Cache entries to delete: all but the live commits, including `.tmp-*` left by a cancelled run. */
export function staleCacheEntries(
  entries: readonly string[],
  liveShas: Iterable<string>,
): string[] {
  const live = new Set(liveShas);
  return entries.filter((entry) => !live.has(entry));
}

/** A path segment for the branch: `feature/x` -> `feature-x`. */
export function branchSlug(name: string): string {
  return name.replaceAll("/", "-");
}

/** Where a branch's build is served, relative to the site root. */
export function branchPath(prefix: string, name: string): string {
  return `${prefix}/${branchSlug(name)}/`;
}

function branchRank(name: string): number {
  const index = LONG_LIVED_BRANCHES.findIndex(([branch]) => branch === name);
  return index === -1 ? Number.MAX_SAFE_INTEGER : index;
}

/** The branches to put on the site, from `for-each-ref` lines (fields split by \x1f). */
export function parseBranches(output: string, prefix: string, max: number): Branch[] {
  const branches = output
    .split("\n")
    .filter(Boolean)
    .map((line): Branch => {
      const [ref, sha, date, author, subject] = line.split("\u001f");
      const name = ref.replace(/^origin\//, "");
      return { name, sha, date, author, subject, path: branchPath(prefix, name), build: null };
    })
    .filter((b) => !NOT_BRANCHES.has(b.name));
  branches.sort((a, b) => branchRank(a.name) - branchRank(b.name) || b.date.localeCompare(a.date));
  return branches.slice(0, max);
}

/** branches.json: the site's data, without the per-run `source`. */
export function branchesJson(branches: readonly Branch[], repo: string, generatedAt: string) {
  return { repo, generatedAt, branches: branches.map(({ source: _source, ...b }) => b) };
}

export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * The landing page: one card per branch, linking its build. Branch names, commit subjects and
 * authors come from git, so everything is escaped.
 */
export function renderLanding(
  branches: readonly Branch[],
  options: { title: string; repository: string; generatedAt: string; icon: boolean },
): string {
  const repoUrl = options.repository ? `https://github.com/${options.repository}` : "";
  const rows = branches
    .map((b) => {
      const name = escapeHtml(b.name);
      const href = escapeHtml(b.path.split("/").map(encodeURIComponent).join("/"));
      const title = b.build
        ? `<a class="branch" href="${href}">${name}</a>`
        : `<span class="branch">${name}</span>`;
      const role = LONG_LIVED_BRANCHES.find(([branch]) => branch === b.name)?.[1];
      const badges = [
        role ? `<span class="badge">${escapeHtml(role)}</span>` : "",
        b.build
          ? ""
          : `<span class="badge failed" title="${escapeHtml(b.error ?? "")}">build failed</span>`,
      ].join("");
      const shortSha = escapeHtml(b.sha.slice(0, 7));
      const sha = repoUrl
        ? `<a class="sha" href="${repoUrl}/commit/${encodeURIComponent(b.sha)}">${shortSha}</a>`
        : `<span class="sha">${shortSha}</span>`;
      const open = b.build
        ? `<a class="open" href="${href}" aria-label="Open ${name}">Open app →</a>`
        : "";
      return `
      <li class="card${b.build ? "" : " is-failed"}">
        <div class="head">${title}${badges}${open}</div>
        <p class="subject">${escapeHtml(b.subject)}</p>
        <p class="meta">${sha}<span aria-hidden="true">·</span><span>${escapeHtml(b.author)}</span><span aria-hidden="true">·</span><time datetime="${escapeHtml(b.date)}" title="${escapeHtml(b.date)}">${escapeHtml(b.date)}</time></p>
      </li>`;
    })
    .join("");
  const title = escapeHtml(options.title);
  const source = repoUrl
    ? ` Source: <a href="${repoUrl}">${escapeHtml(options.repository)}</a>.`
    : "";
  const at = escapeHtml(options.generatedAt);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title} · branch previews</title>
  ${options.icon ? '<link rel="icon" href="icon.svg" type="image/svg+xml" />' : ""}
  <style>
    :root {
      color-scheme: light dark;
      --bg: #f8fafc; --card: #ffffff; --fg: #0f172a; --muted: #475569; --subtle: #64748b;
      --border: #e2e8f0; --accent: #2563eb; --accent-text: #1d4ed8; --danger: #b91c1c;
      font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
    }
    @media (prefers-color-scheme: dark) {
      :root { --bg: #0d1117; --card: #161b22; --fg: #e6edf3; --muted: #9ca3af; --subtle: #8b949e;
        --border: #30363d; --accent: #2563eb; --accent-text: #60a5fa; --danger: #f87171; }
    }
    * { box-sizing: border-box; }
    body { margin: 0; background: var(--bg); color: var(--fg); }
    main { max-width: 56rem; margin: 0 auto; padding: 3rem 1.25rem 4rem; }
    h1 { margin: 0; font-size: 1.6rem; }
    header p { margin: 0.4rem 0 0; color: var(--muted); line-height: 1.5; }
    a { color: var(--accent-text); }
    ul { list-style: none; margin: 2rem 0 0; padding: 0; display: grid; gap: 0.75rem; }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 1rem 1.1rem; }
    .head { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }
    .branch { font: 600 1rem ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: var(--fg); text-decoration: none; overflow-wrap: anywhere; }
    a.branch:hover, a.branch:focus-visible { color: var(--accent-text); text-decoration: underline; }
    .badge { font-size: 0.7rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em;
      padding: 0.15rem 0.45rem; border-radius: 999px; border: 1px solid var(--border); color: var(--muted); }
    .badge.failed { color: var(--danger); border-color: currentColor; cursor: help; }
    .open { margin-left: auto; font-size: 0.85rem; font-weight: 600; color: #fff; background: var(--accent);
      padding: 0.35rem 0.7rem; border-radius: 6px; text-decoration: none; white-space: nowrap; }
    .subject { margin: 0.55rem 0 0; line-height: 1.45; overflow-wrap: anywhere; }
    .meta { margin: 0.4rem 0 0; display: flex; gap: 0.45rem; flex-wrap: wrap; font-size: 0.85rem; color: var(--muted); }
    .sha { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    footer { margin-top: 2.5rem; font-size: 0.8rem; color: var(--subtle); }
    a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px; }
    @media (forced-colors: active) { .open { border: 1px solid; } }
  </style>
</head>
<body>
  <main>
    <header>
      <h1>${title}</h1>
      <p>Live builds of the web app, one per active branch.${source}</p>
    </header>
    <ul aria-label="Branches">${rows}
    </ul>
    <footer>Built <time datetime="${at}" title="${at}">${at}</time> · ${branches.length} branch${
      branches.length === 1 ? "" : "es"
    } · <a href="branches.json">branches.json</a></footer>
  </main>
  <script>
    // Times relative to now; the exact time stays in the tooltip.
    const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
    const units = [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]];
    for (const el of document.querySelectorAll("time[datetime]")) {
      const seconds = (new Date(el.dateTime).getTime() - Date.now()) / 1000;
      if (Number.isNaN(seconds)) continue;
      const [unit, size] = units.find(([, s]) => Math.abs(seconds) >= s) ?? ["second", 1];
      el.textContent = rtf.format(Math.round(seconds / size), unit);
    }
  </script>
</body>
</html>
`;
}

// ---------------------------------------------------------------------------------------------

const ROOT = process.cwd();
const SITE = path.resolve(ROOT, process.env.SITE_DIR ?? "_site");
const WORK = path.resolve(ROOT, ".pages-work");
const LOCAL = process.env.PAGES_LOCAL === "1";
const CACHE =
  process.env.PAGES_CACHE === "0"
    ? null
    : path.resolve(ROOT, process.env.PAGES_CACHE_DIR ?? ".pages-cache");
/** Where `bun run build:web` writes, and the public folder with the app's icon. */
const WEB_DIST = "dist/web";
const ICON = "src/web/public/icon.svg";

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
}

function run(cmd: string, args: string[], cwd: string) {
  execFileSync(cmd, args, { cwd, stdio: "pipe", encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function currentBranch(): string | null {
  try {
    return git("symbolic-ref", "--short", "HEAD");
  } catch {
    return null;
  }
}

function listBranches(prefix: string, max: number): Branch[] {
  const sep = "\u001f";
  return parseBranches(
    git(
      "for-each-ref",
      `--format=%(refname:short)${sep}%(objectname)${sep}%(committerdate:iso-strict)${sep}%(authorname)${sep}%(subject)`,
      LOCAL ? "refs/heads" : "refs/remotes/origin",
    ),
    prefix,
    max,
  );
}

function writeBuildInfo(branch: Branch, info: BuildInfo) {
  fs.writeFileSync(
    path.join(SITE, branch.path, "build.json"),
    `${JSON.stringify(info, null, 2)}\n`,
  );
}

/** Copies a cached build onto the site when it matches; null when it has to be built. */
function reuseCached(branch: Branch, key: CacheKey): BuildInfo | null {
  if (!CACHE) return null;
  const entry = path.join(CACHE, branch.sha);
  const stored = readJson(path.join(entry, "build.json"));
  if (!isCacheHit(stored, key) || !fs.existsSync(path.join(entry, "site", "index.html")))
    return null;
  fs.cpSync(path.join(entry, "site"), path.join(SITE, branch.path), { recursive: true });
  const { run = "", builtAt = "" } = stored as Partial<BuildInfo>;
  return { branch: branch.name, sha: branch.sha, run, builtAt };
}

/** Stores a successful build; written aside and renamed, so a cancelled run leaves no half entry. */
function storeCached(branch: Branch, key: CacheKey, info: BuildInfo, dist: string) {
  if (!CACHE) return;
  const entry = path.join(CACHE, branch.sha);
  const tmp = path.join(CACHE, `.tmp-${branch.sha}-${process.pid}`);
  try {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.cpSync(dist, path.join(tmp, "site"), { recursive: true });
    fs.writeFileSync(
      path.join(tmp, "build.json"),
      JSON.stringify({ ...key, run: info.run, builtAt: info.builtAt }, null, 2),
    );
    fs.rmSync(entry, { recursive: true, force: true });
    fs.renameSync(tmp, entry);
  } catch (error) {
    // A cache that can't be written only costs a rebuild next time.
    fs.rmSync(tmp, { recursive: true, force: true });
    console.log(`  (not cached: ${(error as Error).message})`);
  }
}

function pruneCache(branches: readonly Branch[]) {
  if (!CACHE || !fs.existsSync(CACHE)) return;
  const live = branches.filter((b) => b.build && b.source).map((b) => b.sha);
  const stale = staleCacheEntries(fs.readdirSync(CACHE), live);
  for (const entry of stale) fs.rmSync(path.join(CACHE, entry), { recursive: true, force: true });
  if (stale.length) console.log(`Pruned ${stale.length} cached build(s).`);
}

function buildBranch(branch: Branch): Branch {
  const inPlace = LOCAL && branch.name === currentBranch();
  const tags = git("tag", "--points-at", branch.sha).split("\n").filter(Boolean);
  const key = usesCache({ inPlace, cacheEnabled: CACHE !== null })
    ? cacheKey(branch.sha, tags, process.versions.bun ?? "unknown")
    : null;
  const reused = key && reuseCached(branch, key);
  if (reused) {
    writeBuildInfo(branch, reused);
    console.log(`  reused ${branch.name} (${branch.sha.slice(0, 7)})`);
    return { ...branch, build: reused, source: "cached" };
  }
  const dir = inPlace ? ROOT : path.join(WORK, branchSlug(branch.name));
  if (!inPlace) fs.rmSync(dir, { recursive: true, force: true });
  try {
    if (!inPlace) {
      git("worktree", "add", "--force", "--detach", dir, branch.sha);
      run("bun", ["install", "--frozen-lockfile"], dir);
    }
    run("bun", ["run", "build:web"], dir);
    const dist = path.join(dir, WEB_DIST);
    if (!fs.existsSync(path.join(dist, "index.html"))) throw new Error(`no ${WEB_DIST}/index.html`);
    fs.cpSync(dist, path.join(SITE, branch.path), { recursive: true });
    const info: BuildInfo = {
      branch: branch.name,
      sha: branch.sha,
      run: process.env.GITHUB_RUN_ID ?? "",
      builtAt: new Date().toISOString(),
    };
    writeBuildInfo(branch, info);
    // Only a build that succeeded gets here, so a failure is never cached.
    if (key) storeCached(branch, key, info, dist);
    console.log(
      `  built ${branch.name} (${branch.sha.slice(0, 7)})${inPlace ? " from the working tree" : ""}`,
    );
    return { ...branch, build: info, source: "built" };
  } catch (error) {
    const err = error as { stdout?: string; stderr?: string; message: string };
    const output = [err.stdout, err.stderr].filter(Boolean).join("\n") || err.message;
    const detail = output.trim().split("\n").slice(-5).join("\n");
    console.log(`  FAILED ${branch.name}\n${detail}`);
    return { ...branch, build: null, error: detail };
  } finally {
    if (!inPlace) {
      try {
        git("worktree", "remove", "--force", dir);
      } catch {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  }
}

function main() {
  const project = readJson(path.join(ROOT, "template", "project.json")) as {
    displayName: string;
    repository?: string;
    pages?: { prefix?: string };
  };
  const prefix = project.pages?.prefix ?? "branch";
  const repository = process.env.GITHUB_REPOSITORY ?? project.repository ?? "";
  fs.rmSync(SITE, { recursive: true, force: true });
  fs.mkdirSync(SITE, { recursive: true });
  fs.mkdirSync(WORK, { recursive: true });

  const branches = listBranches(prefix, Number(process.env.MAX_BRANCHES ?? 30));
  console.log(`Building ${branches.length} branch(es) into ${path.relative(ROOT, SITE)}/`);
  const built = branches.map(buildBranch);
  fs.rmSync(WORK, { recursive: true, force: true });
  pruneCache(built);
  try {
    git("worktree", "prune");
  } catch {
    // Nothing to prune.
  }

  const generatedAt = new Date().toISOString();
  const icon = fs.existsSync(path.join(ROOT, ICON));
  if (icon) fs.copyFileSync(path.join(ROOT, ICON), path.join(SITE, "icon.svg"));
  fs.writeFileSync(
    path.join(SITE, "index.html"),
    renderLanding(built, { title: project.displayName, repository, generatedAt, icon }),
  );
  fs.writeFileSync(
    path.join(SITE, "branches.json"),
    `${JSON.stringify(branchesJson(built, repository, generatedAt), null, 2)}\n`,
  );
  // No .nojekyll: Pages serves the uploaded artifact as it is (Jekyll only runs for a site
  // published from a branch), and upload-pages-artifact leaves out dotfiles.

  const failed = built.filter((b) => !b.build);
  const reused = built.filter((b) => b.source === "cached");
  console.log(
    `Done: ${built.length - failed.length - reused.length} built, ${reused.length} reused, ${failed.length} failed.`,
  );
  if (built.some((b) => b.name === RELEASE_BRANCH && !b.build)) process.exit(1);
}

if (import.meta.main) main();
