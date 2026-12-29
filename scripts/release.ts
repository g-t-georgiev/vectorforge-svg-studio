/**
 * Release versioning for the release workflow. release-please sets the version (in its release
 * PR) and tags it; these only check and derive.
 *
 *   bun scripts/release.ts check v0.7.0       refuse a tag that does not match package.json or go up
 *   bun scripts/release.ts prerelease 42      print the pre-release version for run 42
 *   bun scripts/release.ts vsix-name 0.7.0    print the .vsix file name build:extension writes
 *     [--marketplace]                          … for the stores' build (github-updates module)
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import {
  DISTRIBUTION_HOOK,
  latestTag,
  prereleaseVersion,
  readJson,
  releaseTagProblem,
  vsixName,
  type Project,
} from "./versions.ts";

const current = readJson<{ version: string }>(new URL("../package.json", import.meta.url)).version;
const tags = () =>
  execFileSync("git", ["tag", "--list", "v*"], { encoding: "utf8" }).split("\n").filter(Boolean);

const [command, value] = process.argv.slice(2);

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

if (command === "check" && value) {
  const problem = releaseTagProblem(value, current, tags());
  if (problem) fail(problem);
  console.log(`${value} can be released.`);
} else if (command === "prerelease" && value) {
  // Of the last release tag: package.json on dev may already carry an unreleased version.
  console.log(prereleaseVersion(latestTag(tags()) ?? current, Number(value)));
} else if (command === "vsix-name" && value) {
  const project = readJson<Project>(new URL("../template/project.json", import.meta.url));
  // Only the github-updates module packs a separate marketplace build.
  const marketplace =
    process.argv.includes("--marketplace") &&
    existsSync(new URL(`../${DISTRIBUTION_HOOK}`, import.meta.url));
  console.log(vsixName(project.name, value, marketplace));
} else {
  fail(
    "Usage: bun scripts/release.ts check <vX.Y.Z> | prerelease <run number> | vsix-name <version> [--marketplace]",
  );
}
