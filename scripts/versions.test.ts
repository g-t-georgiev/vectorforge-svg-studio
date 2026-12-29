import { describe, expect, it } from "vite-plus/test";
import {
  compareVersions,
  extensionId,
  extensionManifest,
  latestTag,
  prereleaseVersion,
  readJson,
  releaseTagProblem,
  stampVersion,
  vsixName,
  type Project,
} from "./versions.ts";

describe("versions", () => {
  it("compares numerically", () => {
    expect(compareVersions("0.10.0", "0.9.9")).toBeGreaterThan(0);
    expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
    expect(compareVersions("0.6.1", "0.7.0")).toBeLessThan(0);
    expect(() => compareVersions("1.0", "1.0.0")).toThrow();
  });

  it("finds the latest release tag", () => {
    expect(latestTag(["v0.4.0", "v0.10.0", "v0.6.1", "nightly", "v1.0.0-rc.1"])).toBe("0.10.0");
    expect(latestTag([])).toBeNull();
  });

  it("only releases a tag that matches the package and goes up", () => {
    expect(releaseTagProblem("v0.7.0", "0.7.0", ["v0.6.1", "v0.7.0"])).toBeNull();
    expect(releaseTagProblem("v0.7.0", "0.6.1", ["v0.6.1"])).toMatch(/does not match/);
    expect(releaseTagProblem("v0.6.0", "0.6.0", ["v0.6.1"])).toMatch(/not higher/);
  });
});

describe("pre-release versions", () => {
  it("count up from the last release's minor", () => {
    expect(prereleaseVersion("0.10.2", 1)).toBe("0.10.1001");
    expect(prereleaseVersion("0.10.2", 57)).toBe("0.10.1057");
    expect(prereleaseVersion("1.0.0", 12)).toBe("1.0.1012");
  });

  it("sort between the last release's patches and the next minor", () => {
    const pre = prereleaseVersion("0.10.2", 3);
    expect(compareVersions(pre, "0.10.999")).toBeGreaterThan(0);
    expect(compareVersions(pre, "0.11.0")).toBeLessThan(0);
    expect(compareVersions(prereleaseVersion("0.10.2", 4), pre)).toBeGreaterThan(0);
  });

  it("stay within what VS Code and the stores accept", () => {
    expect(prereleaseVersion("0.10.2", 2 ** 31 - 1001)).toBe("0.10.2147483647");
    expect(() => prereleaseVersion("0.10.2", 2 ** 31 - 1000)).toThrow(/too large/);
    expect(() => prereleaseVersion("0.10.2", 0)).toThrow(/run number/);
    expect(() => prereleaseVersion("0.10.2", 1.5)).toThrow(/run number/);
    expect(() => prereleaseVersion("0.10", 1)).toThrow(/Not a version/);
    expect(() => prereleaseVersion("0.10.1001", 1)).toThrow(/pre-release/);
  });
});

describe("the extension manifest", () => {
  const project = readJson<Project>(new URL("../template/project.json", import.meta.url));
  const source = readJson<Record<string, unknown>>(
    new URL("../extension/package.json", import.meta.url),
  );

  it("keeps the identity in template/project.json, so new builds update the installed one", () => {
    expect(`${String(source.publisher)}.${String(source.name)}`).toBe(extensionId(project));
    expect(source.displayName).toBe(project.displayName);
    expect(() => extensionManifest({ ...source, name: "renamed" }, "1.0.0", project)).toThrow(
      /must stay/,
    );
  });

  it("stays at 0.0.0 in the source: the version is stamped at packaging", () => {
    expect(source.version).toBe("0.0.0");
  });

  it("takes the product version", () => {
    const manifest = extensionManifest({ ...source, "//": "a note" }, "0.7.0", project);
    expect(manifest.version).toBe("0.7.0");
    expect(manifest).not.toHaveProperty("//");
    expect(source.version).toBe("0.0.0");
    expect(() => extensionManifest(source, "0.7", project)).toThrow(/Not a version/);
  });

  it("names the package after the extension and version", () => {
    expect(vsixName(project.name, "0.9.0")).toBe(`${project.name}-0.9.0.vsix`);
    expect(vsixName(project.name, "0.9.0", true)).toBe(`${project.name}-0.9.0-marketplace.vsix`);
  });
});

describe("the version a build shows", () => {
  it("is plain on the release commit and without git", () => {
    expect(stampVersion("1.2.0", { sha: "abc1234", tags: ["v1.2.0"] })).toBe("1.2.0");
    expect(stampVersion("1.2.0", null)).toBe("1.2.0");
  });

  it("names the commit everywhere else", () => {
    expect(stampVersion("1.2.0", { sha: "abc1234", tags: [] })).toBe("1.2.0+abc1234");
    expect(stampVersion("1.2.0", { sha: "abc1234", tags: ["v1.1.0"] })).toBe("1.2.0+abc1234");
  });
});
