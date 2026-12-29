import { describe, expect, it } from "vite-plus/test";
import {
  type Branch,
  branchesJson,
  branchPath,
  branchSlug,
  cacheKey,
  isCacheHit,
  parseBranches,
  renderLanding,
  staleCacheEntries,
  usesCache,
} from "./build-site.ts";

const line = (ref: string, sha: string, date: string, subject = "work") =>
  [ref, sha, date, "Ada", subject].join("\u001f");

describe("branch paths", () => {
  it("turns slashes into hyphens under the prefix", () => {
    expect(branchSlug("feature/web-app")).toBe("feature-web-app");
    expect(branchPath("branch", "feature/web-app")).toBe("branch/feature-web-app/");
    expect(branchPath("b", "dev")).toBe("b/dev/");
  });
});

describe("parseBranches", () => {
  const output = [
    line("origin/HEAD", "h", "2026-01-01"),
    line("origin/feature/old", "a", "2026-01-01"),
    line("origin/dev", "d", "2026-01-02"),
    line("origin/feature/new", "b", "2026-03-01"),
    line("origin/main", "m", "2026-01-03"),
    line("origin/gh-pages", "g", "2026-04-01"),
  ].join("\n");

  it("lists main, then dev, then the newest first, without HEAD and gh-pages", () => {
    expect(parseBranches(output, "branch", 30).map((b) => b.name)).toEqual([
      "main",
      "dev",
      "feature/new",
      "feature/old",
    ]);
  });

  it("keeps at most `max` branches, the long-lived ones first", () => {
    expect(parseBranches(output, "branch", 3).map((b) => b.name)).toEqual([
      "main",
      "dev",
      "feature/new",
    ]);
  });

  it("gives each branch its path under the prefix", () => {
    expect(parseBranches(output, "b", 30)[2]).toMatchObject({
      path: "b/feature-new/",
      sha: "b",
      build: null,
    });
  });
});

describe("the build cache", () => {
  const key = cacheKey("abc", ["v1.0.0"], "1.4.5");

  it("hits only for the same commit, tags and Bun", () => {
    expect(isCacheHit({ ...key, run: "1", builtAt: "x" }, key)).toBe(true);
    expect(isCacheHit({ ...key, sha: "def" }, key)).toBe(false);
    expect(isCacheHit({ ...key, tags: [] }, key)).toBe(false);
    expect(isCacheHit({ ...key, bun: "1.4.6" }, key)).toBe(false);
    expect(isCacheHit({ ...key, format: 0 }, key)).toBe(false);
    expect(isCacheHit(null, key)).toBe(false);
  });

  it("sorts tags, so their order doesn't matter", () => {
    expect(cacheKey("a", ["v2", "v1"], "b").tags).toEqual(["v1", "v2"]);
  });

  it("never caches a working-tree build", () => {
    expect(usesCache({ inPlace: true, cacheEnabled: true })).toBe(false);
    expect(usesCache({ inPlace: false, cacheEnabled: true })).toBe(true);
    expect(usesCache({ inPlace: false, cacheEnabled: false })).toBe(false);
  });

  it("prunes entries no branch points at, and half-written ones", () => {
    expect(staleCacheEntries(["a", "b", ".tmp-c-12"], ["a"])).toEqual(["b", ".tmp-c-12"]);
  });
});

describe("the landing page and branches.json", () => {
  const ok: Branch = {
    name: "feature/<x>",
    sha: "0123456789",
    date: "2026-01-01T00:00:00Z",
    author: 'Ada "A" <a@b>',
    subject: "fix: <script>alert(1)</script>",
    path: "branch/feature-<x>/",
    build: { branch: "feature/<x>", sha: "0123456789", run: "", builtAt: "" },
    source: "built",
  };
  const failed: Branch = {
    ...ok,
    name: "dev",
    path: "branch/dev/",
    build: null,
    error: 'boom "here"',
  };
  const page = renderLanding([ok, failed], {
    title: "My <Ext>",
    repository: "me/repo",
    generatedAt: "2026-01-02T00:00:00Z",
    icon: true,
  });

  it("escapes everything that comes from git", () => {
    expect(page).not.toContain("<script>alert");
    expect(page).toContain("fix: &lt;script&gt;alert(1)&lt;/script&gt;");
    expect(page).toContain("feature/&lt;x&gt;");
    expect(page).toContain("Ada &quot;A&quot; &lt;a@b&gt;");
    expect(page).toContain("My &lt;Ext&gt;");
  });

  it("links built branches and marks failed ones", () => {
    expect(page).toContain('href="branch/feature-%3Cx%3E/"');
    expect(page).not.toContain('href="branch/dev/"');
    expect(page).toContain('title="boom &quot;here&quot;">build failed');
    expect(page).toContain('<span class="badge">integration</span>');
  });

  it("links commits on GitHub", () => {
    expect(page).toContain('href="https://github.com/me/repo/commit/0123456789">0123456');
  });

  it("leaves the per-run source out of branches.json", () => {
    const json = branchesJson([ok], "me/repo", "t");
    expect(json.branches[0]).not.toHaveProperty("source");
    expect(json).toMatchObject({ repo: "me/repo", generatedAt: "t" });
  });
});
