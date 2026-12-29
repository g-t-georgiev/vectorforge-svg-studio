import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";

const ROOT = path.resolve(__dirname, "../..");
const readJson = (file: string) => JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8"));

// The version rules themselves are tested in scripts/versions.test.ts.
describe("Release configuration", () => {
  const config = readJson("release-please-config.json");

  it("keeps the released version in the root package.json only", () => {
    expect(readJson("package.json").version).toBe(readJson(".release-please-manifest.json")["."]);
    expect(config.packages["."]["extra-files"]).toBeUndefined();
  });

  it("writes the changelog that ships in the extension", () => {
    const changelog = config.packages["."]["changelog-path"];
    expect(changelog).toBe("extension/CHANGELOG.md");
    expect(fs.readFileSync(path.join(ROOT, changelog), "utf8")).toMatch(/^# Changelog/);
  });

  it("tags plain vX.Y.Z, which the workflow and the version stamp look for", () => {
    expect(config["include-component-in-tag"]).toBe(false);
  });
});
