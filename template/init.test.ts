import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import {
  agentsWithProject,
  camelCase,
  deleteKeyPath,
  identityProblem,
  identityReplacements,
  type ModuleSpec,
  parseModules,
  projectReadme,
  removeMarkedLines,
  removeTemplateVersionBump,
  replaceAll,
} from "./init.ts";

const spec = (requires: string[] = []): ModuleSpec => ({
  description: "",
  requires,
  paths: [],
  manifestKeys: [],
  markedFiles: [],
  scripts: [],
  dependencies: [],
  devDependencies: [],
  gitignore: [],
});
const specs = { webview: spec(), web: spec(), pages: spec(["web"]) };

const sample = {
  publisher: "g-t-georgiev",
  name: "vscode-extension-template-sample",
  displayName: "Extension Template Sample",
  repository: "g-t-georgiev/vscode-extension-template",
};
const mine = {
  publisher: "acme",
  name: "my-extension",
  displayName: "My Extension",
  repository: "acme/my-extension",
};

describe("options", () => {
  it("accept a valid identity and name the first problem otherwise", () => {
    expect(identityProblem(mine)).toBeNull();
    expect(identityProblem({ ...mine, name: "My Extension" })).toMatch(/--name/);
    expect(identityProblem({ ...mine, displayName: " " })).toMatch(/--display-name/);
    expect(identityProblem({ ...mine, repository: undefined })).toMatch(/--repo/);
  });

  it("parse modules, with none and dependencies between them", () => {
    const present = ["webview", "web", "pages"];
    expect(parseModules("none", specs, present)).toEqual([]);
    expect(parseModules("webview, web,webview", specs, present)).toEqual(["web", "webview"]);
    expect(() => parseModules("pages", specs, present)).toThrow(/needs web/);
    expect(() => parseModules("tauri", specs, present)).toThrow(/Unknown module/);
    expect(() => parseModules("web", specs, ["webview"])).toThrow(/template:sync --add/);
  });
});

describe("identity", () => {
  it("turns names into id prefixes", () => {
    expect(camelCase("vscode-extension-template-sample")).toBe("vscodeExtensionTemplateSample");
    expect(camelCase("my-ext2")).toBe("myExt2");
  });

  it("rewrites the extension id, repository, name, id prefix and display name", () => {
    const text = [
      'const ID = "g-t-georgiev.vscode-extension-template-sample";',
      '"command": "vscodeExtensionTemplateSample.sayHello", "category": "Extension Template Sample"',
      "https://github.com/g-t-georgiev/vscode-extension-template#readme",
      "vscode-extension-template-sample-0.1.0.vsix",
    ].join("\n");
    expect(replaceAll(text, identityReplacements(sample, mine))).toBe(
      [
        'const ID = "acme.my-extension";',
        '"command": "myExtension.sayHello", "category": "My Extension"',
        "https://github.com/acme/my-extension#readme",
        "my-extension-0.1.0.vsix",
      ].join("\n"),
    );
  });

  it("changes nothing the second time", () => {
    const once = replaceAll("vscodeExtensionTemplateSample.x", identityReplacements(sample, mine));
    expect(replaceAll(once, identityReplacements(sample, mine))).toBe(once);
  });
});

describe("modules", () => {
  it("drop the lines marked for a module, and only those", () => {
    const text = [
      'import { a } from "./a.ts";',
      'import { b } from "./b.ts"; // module:webview',
      "  b(), // module:webviewer",
      "- Sample Editor <!-- module:webview -->",
    ].join("\n");
    expect(removeMarkedLines(text, "webview")).toBe(
      ['import { a } from "./a.ts";', "  b(), // module:webviewer"].join("\n"),
    );
  });

  it("delete manifest keys by path", () => {
    const manifest = { contributes: { customEditors: [], commands: [] } };
    expect(deleteKeyPath(manifest, "contributes.customEditors")).toBe(true);
    expect(deleteKeyPath(manifest, "contributes.customEditors")).toBe(false);
    expect(deleteKeyPath(manifest, "missing.key")).toBe(false);
    expect(manifest).toEqual({ contributes: { commands: [] } });
  });
});

describe("seed documents", () => {
  it("give the README the project's title and keep the reference sections", () => {
    const readme =
      "# vscode-extension-template\n\nThe template.\n\nStatus: x\n\n## Commands\n\nrun\n";
    expect(projectReadme(readme, "My Extension")).toBe(
      "# My Extension\n\nA VS Code extension, made from [vscode-extension-template](https://github.com/g-t-georgiev/vscode-extension-template).\n\n## Commands\n\nrun\n",
    );
  });

  it("keep AGENTS.md's core block and start a new project section", () => {
    const agents =
      "# Agents\n\n<!-- template:core -->\ncore\n<!-- /template:core -->\n\n## Project\n\nold\n";
    const result = agentsWithProject(agents, "My Extension");
    expect(result).toContain("<!-- template:core -->\ncore\n<!-- /template:core -->\n\n## Project");
    expect(result).toContain("My Extension: describe");
    expect(result).not.toContain("old");
    expect(agentsWithProject(result, "My Extension")).toBe(result);
  });
});

describe("the release config init leaves", () => {
  const config = removeTemplateVersionBump(
    readFileSync(new URL("../release-please-config.json", import.meta.url), "utf8"),
  );
  const sections = (
    JSON.parse(config) as {
      packages: Record<string, { "changelog-sections": { type: string; hidden?: boolean }[] }>;
    }
  ).packages["."]["changelog-sections"];
  const hidden = (type: string) => sections.find((s) => s.type === type)?.hidden === true;

  it("releases the extension only for changes its users get", () => {
    for (const type of ["feat", "fix", "perf", "revert"]) expect(hidden(type), type).toBe(false);
    for (const type of ["ci", "build", "docs", "chore", "test", "refactor", "style"])
      expect(hidden(type), type).toBe(true);
  });

  it("drops the template's own release settings", () => {
    expect(config).not.toContain("templateVersion");
    expect(config).not.toContain('"release-as"');
  });
});
