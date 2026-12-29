import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { removeTemplateVersionBump, type ModuleSpec } from "./init.ts";
import {
  coreBlock,
  isOwned,
  type Manifest,
  matches,
  moduleOf,
  prepare,
  withCoreBlock,
} from "./sync.ts";

const spec = (over: Partial<ModuleSpec>): ModuleSpec => ({
  description: "",
  requires: [],
  paths: [],
  manifestKeys: [],
  markedFiles: [],
  scripts: [],
  dependencies: [],
  devDependencies: [],
  gitignore: [],
  ...over,
});

const manifest: Manifest = {
  seeds: ["README.md", "extension/store/", "extension/test/smoke/*.smoke.ts", "src/web/main.ts"],
  modules: {
    web: spec({
      paths: ["src/web", "web.config.ts"],
      scripts: ["build:web"],
      markedFiles: ["tsconfig.json"],
    }),
    pages: spec({
      requires: ["web"],
      paths: [".github/workflows/pages.yml", "scripts/pages"],
      scripts: ["pages:build"],
      gitignore: ["# Pages site", "_site/"],
    }),
  },
};

describe("matches", () => {
  it("matches files, folders and one-segment wildcards", () => {
    expect(matches("README.md", "README.md")).toBe(true);
    expect(matches("src/web/main.ts", "src/web")).toBe(true);
    expect(matches("src/webby.ts", "src/web")).toBe(false);
    expect(matches("extension/store/icon.png", "extension/store/")).toBe(true);
    expect(matches("extension/test/smoke/sample.smoke.ts", "extension/test/smoke/*.smoke.ts")).toBe(
      true,
    );
    expect(matches("extension/test/smoke/harness.ts", "extension/test/smoke/*.smoke.ts")).toBe(
      false,
    );
    expect(matches("extension/test/smoke/a/b.smoke.ts", "extension/test/smoke/*.smoke.ts")).toBe(
      false,
    );
  });
});

describe("ownership", () => {
  it("finds the module that owns a path", () => {
    expect(moduleOf("scripts/pages/build-site.ts", manifest.modules)).toBe("pages");
    expect(moduleOf("scripts/release.ts", manifest.modules)).toBeNull();
  });

  it("owns core files and the files of the project's modules, never seeds", () => {
    expect(isOwned(".github/workflows/ci.yml", manifest, [])).toBe(true);
    expect(isOwned("README.md", manifest, ["web"])).toBe(false);
    expect(isOwned("src/web/serviceWorker.ts", manifest, ["web"])).toBe(true);
    expect(isOwned("src/web/main.ts", manifest, ["web"])).toBe(false);
    expect(isOwned("scripts/pages/build-site.ts", manifest, ["web"])).toBe(false);
  });

  it("leaves the project's layout and build configs to the project", () => {
    const real = JSON.parse(
      readFileSync(new URL("modules.json", import.meta.url), "utf8"),
    ) as Manifest;
    const all = Object.keys(real.modules);
    for (const path of [
      "tsconfig.json",
      "extension/src/tsconfig.json",
      "extension/test/tsconfig.json",
      "extension/webview/tsconfig.json",
      "extension/webview.config.ts",
      "src/web/tsconfig.json",
      "web.config.ts",
      "release-please-config.json",
    ])
      expect(isOwned(path, real, all), path).toBe(false);
    for (const path of ["tsconfig.base.json", "scripts/tsconfig.json", "src/shared/tsconfig.json"])
      expect(isOwned(path, real, all), path).toBe(true);
  });
});

describe("prepare", () => {
  const context = (chosen: string[], ours: string | null = null) => ({
    manifest,
    chosen,
    identity: [["sample-ext", "my-ext"]] as [string, string][],
    ours,
  });

  it("removes the lines of modules the project doesn't have", () => {
    const tsconfig = `[\n  { "path": "src/shared" },\n  { "path": "src/web" }, // module:web\n]`;
    expect(prepare(tsconfig, "tsconfig.json", context([]))).toBe(
      `[\n  { "path": "src/shared" },\n]`,
    );
    expect(prepare(tsconfig, "tsconfig.json", context(["web"]))).toBe(tsconfig);
    // Elsewhere a marker is just text (a test's fixture, say).
    expect(prepare(tsconfig, "template/x.test.ts", context([]))).toBe(tsconfig);
  });

  it("removes their .gitignore lines and the blank lines they leave", () => {
    const gitignore = "dist/\n\n# Pages site\n_site/\n\n# Tests\ncoverage/\n";
    expect(prepare(gitignore, ".gitignore", context(["web"]))).toBe(
      "dist/\n\n# Tests\ncoverage/\n",
    );
  });

  it("removes their package.json scripts", () => {
    const pkg = `{\n  "scripts": {\n    "build:web": "vp build",\n    "pages:build": "bun x",\n    "check": "vp check"\n  }\n}`;
    expect(prepare(pkg, "package.json", context(["web"]))).toBe(
      `{\n  "scripts": {\n    "build:web": "vp build",\n    "check": "vp check"\n  }\n}`,
    );
  });

  it("gives module files the project's identity, and leaves core files alone", () => {
    expect(prepare('id = "sample-ext"', "src/web/x.ts", context(["web"]))).toBe('id = "my-ext"');
    expect(prepare("repo == 'sample-ext'", "ci.yml", context([]))).toBe("repo == 'sample-ext'");
  });

  it("keeps the project's own name and version", () => {
    const pkg = `{\n  "name": "sample-ext",\n  "version": "0.9.0"\n}`;
    expect(
      prepare(pkg, "package.json", context([], `{\n  "name": "my-ext",\n  "version": "2.3.4"\n}`)),
    ).toBe(`{\n  "name": "my-ext",\n  "version": "2.3.4"\n}`);
  });
});

describe("the AGENTS.md core block", () => {
  const doc =
    "# Agents\n\nIntro\n<!-- template:core -->\nrules\n<!-- /template:core -->\n\n## Project\n\nmine\n";

  it("is the text between the markers", () => {
    expect(coreBlock(doc)).toBe("<!-- template:core -->\nrules\n<!-- /template:core -->");
    expect(coreBlock("no markers")).toBeNull();
  });

  it("is replaced without touching the rest", () => {
    const next = withCoreBlock(
      doc,
      "<!-- template:core -->\nnew $& rules\n<!-- /template:core -->",
    );
    expect(next).toBe(
      "# Agents\n\nIntro\n<!-- template:core -->\nnew $& rules\n<!-- /template:core -->\n\n## Project\n\nmine\n",
    );
  });
});

describe("removeTemplateVersionBump", () => {
  it("drops the extra-files entry that records the template's version", () => {
    const config = `{\n  "packages": {\n    ".": {\n      "changelog-path": "x",\n      "extra-files": [\n        { "type": "json", "path": "template/project.json", "jsonpath": "$.templateVersion" }\n      ],\n      "changelog-sections": []\n    }\n  }\n}`;
    expect(removeTemplateVersionBump(config)).toBe(
      `{\n  "packages": {\n    ".": {\n      "changelog-path": "x",\n      "changelog-sections": []\n    }\n  }\n}`,
    );
  });

  it("drops a release-as that pins the template's next version", () => {
    expect(
      removeTemplateVersionBump(
        `{\n  "initial-version": "0.1.0",\n  "release-as": "1.0.0",\n  "x": 1\n}`,
      ),
    ).toBe(`{\n  "initial-version": "0.1.0",\n  "x": 1\n}`);
  });
});
