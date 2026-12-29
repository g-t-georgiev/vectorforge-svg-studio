/**
 * Product versions and the extension's identity. Pure except `appVersion` and `readJson`, so the
 * rules are unit tested; the release and packaging scripts call these.
 *
 * The product version lives only in the root package.json. The extension manifest stays at
 * 0.0.0 and gets the version stamped in when it is packaged.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

/** template/project.json: the project's identity, written once by `init`. */
export interface Project {
  templateVersion: string;
  publisher: string;
  name: string;
  displayName: string;
  openVsxNamespace?: string;
  repository?: string;
  modules: string[];
  pages?: { prefix: string };
}

export function readJson<T>(url: URL): T {
  return JSON.parse(readFileSync(url, "utf8")) as T;
}

/** The extension's id in VS Code. Changing it makes a new extension, not an update. */
export function extensionId(project: Pick<Project, "publisher" | "name">): string {
  return `${project.publisher}.${project.name}`;
}

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

/** `x.y.z` with plain numbers: what VS Code, the Marketplace and Open VSX accept. */
export function parseVersion(version: string): [number, number, number] | null {
  const m = SEMVER.exec(version.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Negative if a < b, 0 if equal, positive if a > b. Throws on an invalid version. */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) throw new Error(`Not a version: ${pa ? b : a}`);
  return pa[0] - pb[0] || pa[1] - pb[1] || pa[2] - pb[2];
}

/** The highest `vX.Y.Z` tag, ignoring anything else. */
export function latestTag(tags: string[]): string | null {
  let best: string | null = null;
  for (const tag of tags) {
    const version = tag.trim().replace(/^v/, "");
    if (!tag.trim().startsWith("v") || !parseVersion(version)) continue;
    if (!best || compareVersions(version, best) > 0) best = version;
  }
  return best;
}

/**
 * Why tag `tag` cannot be released from a package at `version`, given the tags before it, or
 * null if it can. Each release must carry the package version and be higher than the last.
 */
export function releaseTagProblem(
  tag: string,
  version: string,
  earlierTags: string[],
): string | null {
  if (tag !== `v${version}`) return `Tag ${tag} does not match package.json version ${version}`;
  const previous = latestTag(earlierTags.filter((t) => t !== tag));
  if (previous && compareVersions(version, previous) <= 0)
    return `${version} is not higher than the previous release v${previous}`;
  return null;
}

/** The largest version part VS Code and the stores accept (a signed 32-bit integer). */
const MAX_PART = 2 ** 31 - 1;

/**
 * The version of a pre-release built from dev: `<major>.<minor>.<1000 + run>` of the last
 * release. Higher than any patch release of that minor (patches stay below 1000), lower than
 * the next minor, and different on every run of the workflow. Never committed.
 */
export function prereleaseVersion(lastRelease: string, runNumber: number): string {
  const parts = parseVersion(lastRelease);
  if (!parts) throw new Error(`Not a version: ${lastRelease}`);
  if (!Number.isSafeInteger(runNumber) || runNumber < 1)
    throw new Error(`Not a run number: ${runNumber}`);
  if (parts[2] >= 1000) throw new Error(`${lastRelease} is a pre-release version, not a release`);
  const patch = 1000 + runNumber;
  if (patch > MAX_PART) throw new Error(`Run number ${runNumber} makes too large a version`);
  return `${parts[0]}.${parts[1]}.${patch}`;
}

/**
 * The manifest to package: the source manifest with the product version, its identity checked
 * against template/project.json (so an edit to the manifest alone can't fork the extension).
 */
export function extensionManifest(
  source: Record<string, unknown>,
  version: string,
  project: Pick<Project, "publisher" | "name">,
): Record<string, unknown> {
  const found = `${String(source.publisher)}.${String(source.name)}`;
  if (found !== extensionId(project))
    throw new Error(
      `The extension must stay ${extensionId(project)} (template/project.json); found ${found}`,
    );
  if (!parseVersion(version)) throw new Error(`Not a version: ${version}`);
  const manifest: Record<string, unknown> = structuredClone({ ...source, version });
  delete manifest["//"];
  return manifest;
}

/**
 * The packed file's name. With the github-updates module the marketplace build is told apart,
 * so a GitHub Release (and an extension updating itself from there) never offers it.
 */
export function vsixName(name: string, version: string, marketplace = false): string {
  return `${name}-${version}${marketplace ? "-marketplace" : ""}.vsix`;
}

/**
 * The github-updates module packages the extension twice: the GitHub build, attached to GitHub
 * Releases, and the marketplace build, for the stores. Where it is on, scripts/distribution.ts
 * (the project's own file) says how the two manifests differ.
 */
export type Distribution = "github" | "marketplace";

/** What scripts/distribution.ts exports. */
export interface DistributionHook {
  distributionManifest(
    manifest: Record<string, unknown>,
    distribution: Distribution,
  ): Record<string, unknown>;
}

/** Where the github-updates module's hook lives, from the repository root. */
export const DISTRIBUTION_HOOK = "scripts/distribution.ts";

export interface GitInfo {
  /** The short commit id. */
  sha: string;
  /** Tags pointing at HEAD. */
  tags: string[];
}

/**
 * The version a build shows: the plain version for the commit tagged `v<version>`, and
 * `<version>+<sha>` for every other build, so a preview or local build is never mistaken for
 * the release.
 */
export function stampVersion(version: string, git: GitInfo | null): string {
  if (!git || git.tags.includes(`v${version}`)) return version;
  return `${version}+${git.sha}`;
}

/** `stampVersion` for the repository at `root` (the plain version where there is no git). */
export function appVersion(version: string, root: string): string {
  return stampVersion(version, gitInfo(root));
}

function gitInfo(root: string): GitInfo | null {
  try {
    const run = (...args: string[]) =>
      execFileSync("git", args, {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
    const sha = run("rev-parse", "--short=7", "HEAD");
    const tags = run("tag", "--points-at", "HEAD").split("\n").filter(Boolean);
    return { sha, tags };
  } catch {
    // No git (a source archive, say): the version alone.
    return null;
  }
}
