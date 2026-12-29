/**
 * Turns a fresh copy of the template into your extension, once:
 *
 *   bun run init --name my-extension --display-name "My Extension"
 *                [--publisher g-t-georgiev] [--repo owner/name] [--modules webview|none]
 *
 * - Writes the identity into template/project.json and the seed files (extension manifest,
 *   README and code, root package.json, release-please config, README title, AGENTS.md's project
 *   section). Core files hold no names, so they need nothing.
 * - Deletes the modules you didn't choose (template/modules.json): their files, manifest keys,
 *   package.json scripts and dependencies, .gitignore lines, and the lines marked
 *   `module:<name>` in other files. `--modules` defaults to the modules the copy has.
 * - Starts the version history over: version 0.0.0, a fresh changelog, release-please's
 *   bootstrap-sha at the current commit.
 *
 * Running it again with the same options does nothing. With other options it refuses, unless
 * given --force. Each step checks its result first, so it is safe to re-run after a crash:
 * template/project.json is written last.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { TEMPLATE_REPO } from "../scripts/repo-settings.ts";
import type { Project } from "../scripts/versions.ts";

/** The sample's name: a copy whose project.json still has it has not been initialised. */
export const SAMPLE_NAME = "vscode-extension-template-sample";

export interface ModuleSpec {
  description: string;
  requires: string[];
  paths: string[];
  manifestKeys: string[];
  markedFiles: string[];
  scripts: string[];
  dependencies: string[];
  devDependencies: string[];
  gitignore: string[];
}

export type Identity = Pick<
  Project,
  "name" | "displayName" | "publisher" | "repository" | "openVsxNamespace"
>;

/** `my-extension` → `myExtension`: the prefix of command and view ids. */
export function camelCase(name: string): string {
  return name.replace(/[-_.]+([a-z0-9])/gi, (_, c: string) => c.toUpperCase());
}

/** Why an option is invalid, or null. */
export function identityProblem(identity: Identity): string | null {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(identity.name))
    return `--name must be lowercase letters, digits and hyphens: ${identity.name}`;
  if (!identity.displayName.trim()) return "--display-name must not be empty";
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(identity.publisher))
    return `--publisher must be letters, digits and hyphens: ${identity.publisher}`;
  if (!/^[\w.-]+\/[\w.-]+$/.test(identity.repository ?? ""))
    return `--repo must be owner/name: ${identity.repository ?? "(none)"}`;
  return null;
}

/** The modules `--modules` asks for, checked against the manifest and each other. */
export function parseModules(
  value: string,
  specs: Record<string, ModuleSpec>,
  present: string[],
): string[] {
  const chosen = value.trim() === "none" ? [] : [...new Set(value.split(",").map((m) => m.trim()))];
  for (const name of chosen.filter(Boolean)) {
    if (!specs[name])
      throw new Error(`Unknown module ${name}; known: ${Object.keys(specs).join(", ")}`);
    if (!present.includes(name))
      throw new Error(`Module ${name} was removed from this copy; add it with template:sync --add`);
    for (const needed of specs[name].requires)
      if (!chosen.includes(needed)) throw new Error(`Module ${name} needs ${needed}`);
  }
  return chosen.filter(Boolean).sort();
}

/** The text replacements that move seed files from one identity to another, longest first. */
export function identityReplacements(from: Identity, to: Identity): [string, string][] {
  const pairs: [string, string][] = [
    [`${from.publisher}.${from.name}`, `${to.publisher}.${to.name}`],
    ...(from.repository && to.repository
      ? ([[from.repository, to.repository]] as [string, string][])
      : []),
    [from.name, to.name],
    [camelCase(from.name), camelCase(to.name)],
    [from.displayName, to.displayName],
  ];
  return pairs.filter(([a, b]) => a !== b);
}

export function replaceAll(text: string, pairs: [string, string][]): string {
  return pairs.reduce((result, [from, to]) => result.split(from).join(to), text);
}

/** `text` without the lines that carry a `module:<name>` marker. */
export function removeMarkedLines(text: string, module: string): string {
  const marker = new RegExp(`\\bmodule:${module}\\b`);
  return text
    .split("\n")
    .filter((line) => !marker.test(line))
    .join("\n");
}

/** Deletes `a.b.c` from `object`; true if it was there. */
export function deleteKeyPath(object: Record<string, unknown>, path: string): boolean {
  const keys = path.split(".");
  const last = keys.pop() as string;
  let at: unknown = object;
  for (const key of keys) at = (at as Record<string, unknown> | undefined)?.[key];
  if (!at || typeof at !== "object" || !(last in at)) return false;
  delete (at as Record<string, unknown>)[last];
  return true;
}

/** The root README for the new project: its own title, then the template's reference sections. */
export function projectReadme(current: string, displayName: string): string {
  const rest = current.indexOf("\n## ");
  return (
    `# ${displayName}\n\n` +
    `A VS Code extension, made from [vscode-extension-template](https://github.com/${TEMPLATE_REPO}).\n` +
    (rest === -1 ? "" : current.slice(rest))
  );
}

/** AGENTS.md with a fresh project section (everything after the template's core block). */
export function agentsWithProject(current: string, displayName: string): string {
  const end = current.indexOf("<!-- /template:core -->");
  if (end === -1) return current;
  const head = current.slice(0, end + "<!-- /template:core -->".length);
  return `${head}

## Project

${displayName}: describe the extension here (what it does, its main parts, and what an agent must know before changing it).

- Scopes in use: \`extension\`, \`shared\`, \`ci\`, \`deps\`.
`;
}

/**
 * release-please-config.json without what only the template's own releases use: the extra-files
 * entry that bumps templateVersion, a `release-as` pinning the template's next version, and the
 * visible `ci` and `build` changelog sections. Workflow and build changes are what a template's
 * users sync, so they release the template; an extension's users get nothing from them.
 */
export function removeTemplateVersionBump(config: string): string {
  return config
    .replace(/\n\s*"release-as": "[^"]*",?/, "")
    .replace(/\n\s*"extra-files": \[[^\]]*"template\/project\.json"[^\]]*\],?/, "")
    .replace(
      /\{ "type": "(ci|build)", "section": "([^"]*)" \}/g,
      '{ "type": "$1", "section": "$2", "hidden": true }',
    );
}

export const CHANGELOG_SEED = `# Changelog

New releases are added here by release-please, from the Conventional Commits merged since the release before.

## 0.0.0

The starting point, before the first release.
`;

// ---------------------------------------------------------------------------------------------

const root = fileURLToPath(new URL("..", import.meta.url));
const at = (path: string) => join(root, path);
const read = (path: string) => readFileSync(at(path), "utf8");
const readJson = <T>(path: string) => JSON.parse(read(path)) as T;
/** The files this run wrote, for `vp fmt` at the end. */
const written = new Set<string>();
/** Writes only when the content changes; true if it did. */
function write(path: string, content: string): boolean {
  if (existsSync(at(path)) && read(path) === content) return false;
  writeFileSync(at(path), content);
  written.add(path);
  console.log(`  updated ${path}`);
  return true;
}

/** Formats what this run wrote, so JSON written here matches the formatter's layout. */
function formatWritten(): void {
  // template/project.json is out of the format check (release-please rewrites it), and vp fmt
  // fails when every file it is given is ignored.
  const files = [...written].filter(
    (path) =>
      existsSync(at(path)) && /\.(json|md|ts)$/.test(path) && path !== "template/project.json",
  );
  if (files.length) execFileSync("bunx", ["vp", "fmt", ...files], { cwd: root, stdio: "ignore" });
  written.clear();
}
const writeJson = (path: string, value: unknown) =>
  write(path, `${JSON.stringify(value, null, 2)}\n`);

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** Text files under the folders that hold the extension's own code and listing, and the module files that name it. */
function seedFiles(): string[] {
  const text = /\.(ts|mts|cts|js|mjs|cjs|json|md|html|css|txt|sample|webmanifest|toml|lock|rs)$/;
  const walk = (dir: string): string[] =>
    !existsSync(at(dir))
      ? []
      : readdirSync(at(dir)).flatMap((entry) => {
          const path = `${dir}/${entry}`;
          return statSync(at(path)).isDirectory() ? walk(path) : text.test(entry) ? [path] : [];
        });
  return [
    "extension/package.json",
    "extension/README.md",
    ...walk("extension/src"),
    ...walk("extension/test"),
    ...walk("extension/webview"),
    ...walk("src/web"),
    ...walk("src-tauri"),
    // The github-updates module's hook and its test name the extension's manifest key.
    ...["scripts/distribution.ts", "scripts/distribution.test.ts"].filter((path) =>
      existsSync(at(path)),
    ),
  ].filter((path, i, all) => all.indexOf(path) === i);
}

function gitOutput(...args: string[]): string | null {
  try {
    return execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

/** owner/name from the origin remote, if it is on GitHub. */
function originRepository(): string | undefined {
  const url = gitOutput("remote", "get-url", "origin") ?? "";
  return /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(url)?.[1];
}

/** Deletes what a module owns; true if its dependencies changed (the lockfile needs updating). */
function removeModule(name: string, spec: ModuleSpec): boolean {
  console.log(`Removing module ${name}`);
  for (const path of spec.paths)
    if (existsSync(at(path))) {
      rmSync(at(path), { recursive: true, force: true });
      console.log(`  deleted ${path}`);
    }
  for (const path of spec.markedFiles)
    if (existsSync(at(path))) write(path, removeMarkedLines(read(path), name));

  const manifest = readJson<Record<string, unknown>>("extension/package.json");
  if (spec.manifestKeys.map((key) => deleteKeyPath(manifest, key)).some(Boolean))
    writeJson("extension/package.json", manifest);

  const pkg = readJson<Record<string, Record<string, string> | undefined>>("package.json");
  let dependencies = false;
  for (const script of spec.scripts) delete pkg.scripts?.[script];
  for (const [field, names] of [
    ["dependencies", spec.dependencies],
    ["devDependencies", spec.devDependencies],
  ] as const)
    for (const dep of names)
      if (pkg[field] && dep in pkg[field]) {
        delete pkg[field][dep];
        dependencies = true;
      }
  writeJson("package.json", pkg);

  if (spec.gitignore.length && existsSync(at(".gitignore"))) {
    const kept = read(".gitignore")
      .split("\n")
      .filter((l) => !spec.gitignore.includes(l))
      .join("\n");
    // A removed block leaves its blank lines behind: keep one.
    write(".gitignore", kept.replace(/\n{3,}/g, "\n\n"));
  }
  return dependencies;
}

function main(): void {
  const { values: args } = parseArgs({
    options: {
      name: { type: "string" },
      "display-name": { type: "string" },
      publisher: { type: "string" },
      repo: { type: "string" },
      modules: { type: "string" },
      force: { type: "boolean", default: false },
    },
  });
  const project = readJson<Project>("template/project.json");
  const specs = readJson<{ modules: Record<string, ModuleSpec> }>("template/modules.json").modules;
  if (!args.name || !args["display-name"])
    fail(
      'Usage: bun run init --name my-extension --display-name "My Extension" [--publisher …] [--repo owner/name] [--modules webview|none] [--force]',
    );

  const publisher = args.publisher ?? project.publisher;
  const next: Project = {
    ...project,
    name: args.name,
    displayName: args["display-name"],
    publisher,
    openVsxNamespace: publisher,
    repository: args.repo ?? originRepository(),
    modules: (() => {
      try {
        return parseModules(args.modules ?? project.modules.join(","), specs, project.modules);
      } catch (error) {
        return fail((error as Error).message);
      }
    })(),
  };
  const problem = identityProblem(next);
  if (problem) fail(problem);

  const same = (keys: (keyof Project)[]) =>
    keys.every((key) => JSON.stringify(project[key]) === JSON.stringify(next[key]));
  if (same(["name", "displayName", "publisher", "repository", "modules"])) {
    console.log(`Already initialised as ${next.publisher}.${next.name}; nothing to do.`);
    return;
  }
  const fresh = project.name === SAMPLE_NAME;
  if (!fresh && !args.force)
    fail(
      `This repo is already initialised as ${project.publisher}.${project.name}. Pass --force to change it.`,
    );

  console.log(
    `Initialising ${next.publisher}.${next.name} (${next.displayName}) in ${next.repository}`,
  );
  let dependenciesChanged = false;
  for (const module of project.modules.filter((m) => !next.modules.includes(m)))
    dependenciesChanged = removeModule(module, specs[module]) || dependenciesChanged;

  console.log("Identity");
  const pairs = identityReplacements(project, next);
  for (const path of seedFiles()) write(path, replaceAll(read(path), pairs));
  const manifest = readJson<Record<string, unknown>>("extension/package.json");
  const url = `https://github.com/${next.repository}`;
  writeJson("extension/package.json", {
    ...manifest,
    publisher: next.publisher,
    name: next.name,
    displayName: next.displayName,
    homepage: `${url}#readme`,
    bugs: { url: `${url}/issues` },
    repository: { type: "git", url: `${url}.git` },
  });

  const pkg = readJson<Record<string, unknown> & { scripts: Record<string, string> }>(
    "package.json",
  );
  const { init: _init, ...scripts } = pkg.scripts;
  writeJson("package.json", {
    ...pkg,
    name: next.name,
    ...(fresh ? { version: "0.0.0" } : {}),
    scripts,
  });

  // Edited as text, so the file keeps its layout.
  const head = gitOutput("rev-parse", "HEAD");
  let release = read("release-please-config.json").replace(
    /"package-name": "[^"]*"/,
    `"package-name": "${next.name}"`,
  );
  if (fresh && head)
    release = release.replace(/"bootstrap-sha": "[^"]*"/, `"bootstrap-sha": "${head}"`);
  // The template records its own release in project.json; a project's releases must not.
  release = removeTemplateVersionBump(release);
  write("release-please-config.json", release);
  // The lockfile names the root package; the rest of it is unchanged.
  write(
    "bun.lock",
    read("bun.lock").replace(`"name": "${project.name}"`, `"name": "${next.name}"`),
  );
  if (fresh) {
    writeJson(".release-please-manifest.json", { ".": "0.0.0" });
    write("extension/CHANGELOG.md", CHANGELOG_SEED);
  }
  write("README.md", projectReadme(read("README.md"), next.displayName));
  write("AGENTS.md", agentsWithProject(read("AGENTS.md"), next.displayName));

  if (dependenciesChanged) {
    console.log("Updating the lockfile");
    execFileSync("bun", ["install"], { cwd: root, stdio: "inherit" });
  }
  formatWritten();
  writeJson("template/project.json", next);
  formatWritten();

  console.log(`
Done. Next:
  1. bun run check && bunx vp test run, then commit (a "chore: initialise from the template" PR).
  2. bun run setup:repo --apply (GitHub settings; it lists what stays manual).
  3. Replace the sample code in extension/src and the store page in extension/README.md.`);
}

if (import.meta.main) main();
