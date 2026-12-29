/**
 * Brings the template's later changes into a project made from it:
 *
 *   bun run template:sync [--to 1.2.0]     merge the template's changes since templateVersion
 *   bun run template:sync --check          report owned files edited here, and a newer version
 *   bun run template:sync --add pages      add a module from the recorded template version
 *   [--source <git url or path>]           the template repository (default: GitHub)
 *
 * The template owns its core files and the files of the modules this project has; seed files
 * (`seeds` in template/modules.json: the sample code, the store page, the manifest…) are the
 * project's from `init` on and are never touched. In AGENTS.md only the block between the
 * `template:core` markers is the template's.
 *
 * Each owned file is merged three ways (`git merge-file`): the template at templateVersion is the
 * base, the template at the new version is "theirs", the project's file is "ours". Both template
 * versions are first prepared the way `init` prepared the project: the lines of modules this
 * project doesn't have are removed, module files get the project's identity, and the fields that
 * are the project's own (its name and version) are taken from it. So only real template changes come
 * in, and a line edited here and in the template becomes a conflict with the usual markers,
 * never a silent overwrite.
 *
 * Sync runs on a new branch `chore/template-sync-v<version>`, from a clean working tree, and
 * leaves the result uncommitted for review. templateVersion is updated last.
 */
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { TEMPLATE_REPO } from "../scripts/repo-settings.ts";
import type { Project } from "../scripts/versions.ts";
import { identityReplacements, type ModuleSpec, removeMarkedLines, replaceAll } from "./init.ts";

export interface Manifest {
  /** Paths that belong to the project once `init` has run: never synced. */
  seeds: string[];
  modules: Record<string, ModuleSpec>;
}

const CORE_START = "<!-- template:core -->";
const CORE_END = "<!-- /template:core -->";

/** Whether `path` matches a pattern: a file, a folder (`dir/`), or `*` within one segment. */
export function matches(path: string, pattern: string): boolean {
  if (pattern.endsWith("/")) return path.startsWith(pattern);
  if (!pattern.includes("*")) return path === pattern || path.startsWith(`${pattern}/`);
  const regex = pattern
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join("[^/]*");
  return new RegExp(`^${regex}$`).test(path);
}

/** The module that owns `path`, if any. */
export function moduleOf(path: string, modules: Record<string, ModuleSpec>): string | null {
  for (const [name, spec] of Object.entries(modules))
    if (spec.paths.some((p) => matches(path, p))) return name;
  return null;
}

/** Whether the template owns `path` in a project that has `chosen` modules. */
export function isOwned(path: string, manifest: Manifest, chosen: readonly string[]): boolean {
  if (manifest.seeds.some((seed) => matches(path, seed))) return false;
  const module = moduleOf(path, manifest.modules);
  return module === null || chosen.includes(module);
}

/** The text between the AGENTS.md core markers (markers included), or null. */
export function coreBlock(text: string): string | null {
  const start = text.indexOf(CORE_START);
  const end = text.indexOf(CORE_END);
  return start === -1 || end < start ? null : text.slice(start, end + CORE_END.length);
}

/** `text` with its core block replaced by `block`. */
export function withCoreBlock(text: string, block: string): string {
  const current = coreBlock(text);
  return current === null ? text : text.replace(current, () => block);
}

/** The value of a top-level `"key": "value"` line in a JSON text, or null. */
function jsonString(text: string, key: string): string | null {
  return new RegExp(`"${key}": "([^"]*)"`).exec(text)?.[1] ?? null;
}

function withJsonString(text: string, key: string, value: string | null): string {
  if (value === null) return text;
  return text.replace(
    new RegExp(`("${key}": ")[^"]*(")`),
    (_, a: string, b: string) => a + value + b,
  );
}

/**
 * The template's version of `path` prepared for this project, as `init` would have left it: the
 * lines of the modules the project doesn't have removed, the identity replaced, and the values
 * that are the project's own (its name and version) taken from `ours`.
 */
export function prepare(
  text: string,
  path: string,
  context: {
    manifest: Manifest;
    chosen: readonly string[];
    identity: [string, string][];
    ours: string | null;
  },
): string {
  const absent = Object.entries(context.manifest.modules).filter(
    ([name]) => !context.chosen.includes(name),
  );
  let result = text;
  for (const [name, spec] of absent) {
    // Only in the files the module lists, as init does: elsewhere a marker may be just text.
    if (spec.markedFiles.includes(path)) result = removeMarkedLines(result, name);
    if (path === ".gitignore")
      result = result
        .split("\n")
        .filter((line) => !spec.gitignore.includes(line))
        .join("\n")
        .replace(/\n{3,}/g, "\n\n");
    if (path === "package.json")
      for (const key of [...spec.scripts, ...spec.dependencies, ...spec.devDependencies])
        result = result.replace(
          new RegExp(`\\n\\s*"${key.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}": [^\\n]*`),
          "",
        );
  }
  // Core files hold no names (only the template's own repository, which stays), so only a
  // module's files, which may carry sample code, get the project's identity.
  if (moduleOf(path, context.manifest.modules) !== null)
    result = replaceAll(result, context.identity);
  const own: Record<string, string[]> = { "package.json": ["name", "version"] };
  if (context.ours !== null)
    for (const key of own[path] ?? [])
      result = withJsonString(result, key, jsonString(context.ours, key));
  return result;
}

export type Outcome = "unchanged" | "updated" | "added" | "deleted" | "conflict";

// ---------------------------------------------------------------------------------------------

const root = fileURLToPath(new URL("..", import.meta.url));
const at = (path: string) => join(root, path);

function git(args: string[]): string {
  try {
    return execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (error) {
    const err = error as { stderr?: string; message: string };
    throw new Error(`git ${args.join(" ")}: ${err.stderr?.trim() || err.message}`);
  }
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** A file at a fetched template ref, or null when it isn't there. */
function show(ref: string, path: string): string | null {
  try {
    return execFileSync("git", ["show", `${ref}:${path}`], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch {
    return null;
  }
}

function files(ref: string): string[] {
  return git(["ls-tree", "-r", "--name-only", ref]).split("\n").filter(Boolean);
}

const tagOf = (version: string) => (version.startsWith("v") ? version : `v${version}`);

/** Fetches a template version into refs/template/<version>; returns the ref. */
function fetchVersion(source: string, version: string): string {
  const ref = `refs/template/${tagOf(version)}`;
  git(["fetch", "--no-tags", "--quiet", source, `+refs/tags/${tagOf(version)}:${ref}`]);
  return ref;
}

/** The newest vX.Y.Z tag of the template. */
function latestVersion(source: string): string {
  const tags = git(["ls-remote", "--tags", "--refs", source, "v*"])
    .split("\n")
    .map((line) => line.split("refs/tags/")[1])
    .filter((tag): tag is string => !!tag && /^v\d+\.\d+\.\d+$/.test(tag));
  const key = (tag: string) => tag.slice(1).split(".").map(Number);
  tags.sort((a, b) => {
    const [x, y] = [key(a), key(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  });
  if (!tags.length) fail(`No vX.Y.Z tags in ${source}.`);
  return tags[tags.length - 1].slice(1);
}

function readFile(path: string): string | null {
  return existsSync(at(path)) ? readFileSync(at(path), "utf8") : null;
}

function writeFile(path: string, text: string): void {
  mkdirSync(dirname(at(path)), { recursive: true });
  writeFileSync(at(path), text);
}

/** Three-way merge with git merge-file; the merged text and whether it conflicts. */
function merge(
  ours: string,
  base: string,
  theirs: string,
  labels: [string, string, string],
): { text: string; conflict: boolean } {
  const dir = mkdtempSync(join(tmpdir(), "template-sync-"));
  try {
    const [o, b, t] = ["ours", "base", "theirs"].map((name) => join(dir, name));
    writeFileSync(o, ours);
    writeFileSync(b, base);
    writeFileSync(t, theirs);
    try {
      const text = execFileSync(
        "git",
        ["merge-file", "-p", "--diff3", "-L", labels[0], "-L", labels[1], "-L", labels[2], o, b, t],
        { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      );
      return { text, conflict: false };
    } catch (error) {
      const err = error as { status?: number; stdout?: string };
      // merge-file exits with the number of conflicts; above 127 is an error.
      if (err.status && err.status > 0 && err.status < 128 && err.stdout !== undefined)
        return { text: err.stdout, conflict: true };
      throw error;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

interface Context {
  project: Project;
  manifestFrom: Manifest;
  manifestTo: Manifest;
  fromRef: string;
  toRef: string;
  from: string;
  to: string;
}

function identityAt(ref: string, project: Project): [string, string][] {
  const template = JSON.parse(show(ref, "template/project.json") ?? "{}") as Project;
  return template.name ? identityReplacements(template, project) : [];
}

/** Merges one owned file; writes it unless `dryRun`. */
function syncFile(path: string, c: Context, dryRun: boolean): Outcome {
  const ours = readFile(path);
  const prep = (ref: string, manifest: Manifest) => {
    const text = show(ref, path);
    return text === null
      ? null
      : prepare(text, path, {
          manifest,
          chosen: c.project.modules,
          identity: identityAt(ref, c.project),
          ours,
        });
  };
  const base = prep(c.fromRef, c.manifestFrom);
  const theirs = prep(c.toRef, c.manifestTo);
  if (base === theirs) return "unchanged";

  if (theirs === null) {
    // Deleted in the template: delete it here too, unless it was edited here.
    if (ours === null) return "unchanged";
    if (ours === base) {
      if (!dryRun) unlinkSync(at(path));
      return "deleted";
    }
    return "conflict";
  }
  if (ours === null) {
    // New in the template (or deleted here): a file this project removed stays removed.
    if (base !== null) return "unchanged";
    if (!dryRun) writeFile(path, theirs);
    return "added";
  }
  if (path === "AGENTS.md") {
    const [o, b, t] = [ours, base ?? "", theirs].map((text) => coreBlock(text) ?? "");
    if (b === t) return "unchanged";
    const merged = merge(o, b, t, ["project", tagOf(c.from), tagOf(c.to)]);
    if (!dryRun) writeFile(path, withCoreBlock(ours, merged.text));
    return merged.conflict ? "conflict" : "updated";
  }
  if (ours === theirs) return "unchanged";
  const merged = merge(ours, base ?? "", theirs, ["project", tagOf(c.from), tagOf(c.to)]);
  if (!dryRun) writeFile(path, merged.text);
  return merged.conflict ? "conflict" : "updated";
}

function readManifest(ref: string): Manifest {
  const text = show(ref, "template/modules.json");
  const manifest = JSON.parse(text ?? "{}") as Partial<Manifest>;
  return { seeds: manifest.seeds ?? [], modules: manifest.modules ?? {} };
}

/**
 * The files to merge: those of either version that the newer version's manifest gives the
 * template. An older version may predate the manifest (or its seeds list), and must not make a
 * seed file the template's.
 */
function ownedPaths(c: Context): string[] {
  const all = new Set([...files(c.fromRef), ...files(c.toRef)]);
  return [...all].filter((path) => isOwned(path, c.manifestTo, c.project.modules)).sort();
}

function readProject(): Project {
  return JSON.parse(readFileSync(at("template/project.json"), "utf8")) as Project;
}

function writeTemplateVersion(version: string): void {
  const text = readFileSync(at("template/project.json"), "utf8");
  writeFileSync(at("template/project.json"), withJsonString(text, "templateVersion", version));
}

function cleanTree(): boolean {
  return git(["status", "--porcelain"]).trim() === "";
}

function sync(source: string, to: string | undefined, check: boolean): void {
  const project = readProject();
  const from = project.templateVersion.replace(/^v/, "");
  const target = (to ?? latestVersion(source)).replace(/^v/, "");
  const fromRef = fetchVersion(source, from);

  if (check) {
    // Drift: owned files that differ from the recorded template version. Which files are owned
    // comes from this copy's manifest: the recorded version may predate the manifest.
    const local = JSON.parse(readFileSync(at("template/modules.json"), "utf8")) as Manifest;
    const c: Context = {
      project,
      manifestFrom: local,
      manifestTo: local,
      fromRef,
      toRef: fromRef,
      from,
      to: from,
    };
    const drift = ownedPaths(c).filter((path) => {
      const ours = readFile(path);
      const text = show(fromRef, path);
      if (text === null) return false;
      const expected = prepare(text, path, {
        manifest: c.manifestFrom,
        chosen: project.modules,
        identity: identityAt(fromRef, project),
        ours,
      });
      if (path === "AGENTS.md") return coreBlock(ours ?? "") !== coreBlock(expected);
      // A mixed file: the project adds its own scripts and dependencies.
      if (path === "package.json") return false;
      return ours !== null && ours !== expected;
    });
    console.log(
      `Template ${tagOf(from)}${target !== from ? ` (newest: ${tagOf(target)})` : " (newest)"}`,
    );
    for (const path of drift) console.log(`  edited here: ${path}`);
    if (!drift.length) console.log("  no owned file differs from the template");
    if (drift.length || target !== from) process.exit(1);
    return;
  }

  if (target === from) {
    console.log(`Already at template ${tagOf(from)}.`);
    return;
  }
  if (!cleanTree()) fail("Commit or stash your changes first: sync works on a clean tree.");
  const toRef = fetchVersion(source, target);
  const branch = `chore/template-sync-${tagOf(target)}`;
  git(["switch", "-c", branch]);

  const c: Context = {
    project,
    manifestFrom: readManifest(fromRef),
    manifestTo: readManifest(toRef),
    fromRef,
    toRef,
    from,
    to: target,
  };
  console.log(`Template ${tagOf(from)} → ${tagOf(target)} on ${branch}`);
  const outcomes = ownedPaths(c).map((path) => [path, syncFile(path, c, false)] as const);
  for (const [path, outcome] of outcomes)
    if (outcome !== "unchanged") console.log(`  ${outcome.padEnd(8)} ${path}`);
  const conflicts = outcomes.filter(([, o]) => o === "conflict");
  writeTemplateVersion(target);

  const changedPackage = outcomes.some(([path, o]) => path === "package.json" && o !== "unchanged");
  if (changedPackage && !conflicts.length)
    execFileSync("bun", ["install"], { cwd: root, stdio: "inherit" });
  console.log(
    conflicts.length
      ? `\n${conflicts.length} conflict(s): resolve the markers (<<<<<<< project … >>>>>>> ${tagOf(target)}), then bun install, bun run check and commit.`
      : `\nDone. Review, bun run check && bunx vp test run, then commit as "chore: sync with template ${tagOf(target)}".`,
  );
  if (conflicts.length) process.exit(1);
}

/** Adds a module this project doesn't have, from its recorded template version. */
function add(source: string, name: string): void {
  const project = readProject();
  if (project.modules.includes(name)) fail(`Module ${name} is already here.`);
  if (!cleanTree()) fail("Commit or stash your changes first.");
  const version = project.templateVersion.replace(/^v/, "");
  const ref = fetchVersion(source, version);
  const manifest = readManifest(ref);
  const spec = manifest.modules[name];
  if (!spec)
    fail(
      `Template ${tagOf(version)} has no module ${name}; known: ${Object.keys(manifest.modules).join(", ")}`,
    );
  const missing = spec.requires.filter((m) => !project.modules.includes(m));
  if (missing.length) fail(`Module ${name} needs ${missing.join(", ")}: add that first.`);

  const chosen = [...project.modules, name].sort();
  const identity = identityAt(ref, project);
  const context = (ours: string | null) => ({ manifest, chosen, identity, ours });
  console.log(`Adding module ${name} from template ${tagOf(version)}`);

  // Its files, as init would have left them.
  for (const path of files(ref).filter((p) => moduleOf(p, manifest.modules) === name)) {
    if (existsSync(at(path))) {
      console.log(`  kept     ${path} (already here)`);
      continue;
    }
    writeFile(path, prepare(show(ref, path) ?? "", path, context(null)));
    console.log(`  added    ${path}`);
  }

  // Its lines in shared files: merged in, from the template's file without them to with them.
  const shared = [
    ...spec.markedFiles,
    ...(spec.gitignore.length ? [".gitignore"] : []),
    ...(spec.scripts.length || spec.dependencies.length || spec.devDependencies.length
      ? ["package.json"]
      : []),
  ];
  let conflicts = 0;
  for (const path of new Set(shared)) {
    const ours = readFile(path);
    const text = show(ref, path);
    if (ours === null || text === null) continue;
    const without = prepare(text, path, { ...context(ours), chosen: project.modules });
    const withIt = prepare(text, path, context(ours));
    const merged = merge(ours, without, withIt, ["project", "without " + name, "with " + name]);
    writeFile(path, merged.text);
    if (merged.conflict) conflicts++;
    console.log(`  ${merged.conflict ? "conflict" : "updated "} ${path}`);
  }

  // Its manifest keys.
  if (spec.manifestKeys.length) {
    const theirs = JSON.parse(replaceAll(show(ref, "extension/package.json") ?? "{}", identity));
    const manifestPath = "extension/package.json";
    const ours = JSON.parse(readFileSync(at(manifestPath), "utf8"));
    for (const key of spec.manifestKeys) {
      const keys = key.split(".");
      let src = theirs;
      let dst = ours;
      for (const k of keys.slice(0, -1)) {
        src = src?.[k];
        dst[k] ??= {};
        dst = dst[k];
      }
      const last = keys[keys.length - 1];
      if (src?.[last] !== undefined) dst[last] = src[last];
    }
    writeFileSync(at(manifestPath), `${JSON.stringify(ours, null, 2)}\n`);
    console.log(`  updated  ${manifestPath}`);
  }

  const text = readFileSync(at("template/project.json"), "utf8");
  writeFileSync(
    at("template/project.json"),
    text.replace(
      /"modules": \[[^\]]*\]/,
      `"modules": ${JSON.stringify(chosen).replaceAll(",", ", ")}`,
    ),
  );
  execFileSync(
    "bunx",
    ["vp", "fmt", "extension/package.json", "package.json", "template/project.json"],
    {
      cwd: root,
      stdio: "ignore",
    },
  );
  if (!conflicts) execFileSync("bun", ["install"], { cwd: root, stdio: "inherit" });
  console.log(
    conflicts
      ? `\n${conflicts} conflict(s): resolve the markers, then bun install and bun run check.`
      : `\nDone. bun run check && bunx vp test run, then commit as "feat: add the ${name} module".`,
  );
  if (conflicts) process.exit(1);
}

function main(): void {
  const { values } = parseArgs({
    options: {
      to: { type: "string" },
      check: { type: "boolean", default: false },
      add: { type: "string" },
      source: { type: "string", default: `https://github.com/${TEMPLATE_REPO}.git` },
    },
  });
  if (values.add) add(values.source, values.add);
  else sync(values.source, values.to, values.check);
}

if (import.meta.main) main();
