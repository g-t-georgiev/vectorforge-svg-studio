/**
 * Build the VS Code extension and pack it as `dist-extension/<name>-<version>.vsix`.
 *
 *   bun run build:extension                     the version in the root package.json
 *   bun run build:extension --version 0.7.1     another version (a pre-release, or to test updates)
 *   bun run build:extension --pre-release       mark the package as a pre-release (the stores
 *                                               read the flag from the package, not at publish)
 *   bun run build:extension --out <dir>         write to <dir> instead of dist-extension/
 *   bun run build:extension --marketplace       the build for the stores (github-updates module)
 *   bun run build:extension --tests             also bundle the host tests into <out>/test
 *
 * With the webview module (`extension/webview.config.ts`), the webview page is built into
 * `<out>/unpacked/webview`.
 *
 * With the github-updates module (`scripts/distribution.ts`), the default build is the GitHub
 * build, for GitHub Releases, and `--marketplace` packs the stores' build as
 * `<name>-<version>-marketplace.vsix`; the module's hook says how their manifests differ.
 * Without it there is one build, for both, and `--marketplace` changes nothing.
 *
 * The extension folder is assembled in `<out>/unpacked`, which is also what
 * `code --extensionDevelopmentPath=dist-extension/unpacked` (and .vscode/launch.json) runs.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
// Programmatic `vsce package`: it validates the manifest and applies .vscodeignore (types in
// scripts/vsce.d.ts).
import { createVSIX } from "@vscode/vsce";
import { build } from "vite-plus";
import { build as pack } from "vite-plus/pack";
import {
  appVersion,
  DISTRIBUTION_HOOK,
  extensionManifest,
  readJson,
  vsixName,
  type DistributionHook,
  type Project,
} from "./versions.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const at = (path: string) => join(root, path);

const { values: args } = parseArgs({
  options: {
    version: { type: "string" },
    "pre-release": { type: "boolean", default: false },
    out: { type: "string", default: "dist-extension" },
    tests: { type: "boolean", default: false },
    marketplace: { type: "boolean", default: false },
  },
});

const project = readJson<Project>(new URL("../template/project.json", import.meta.url));
const product = readJson<{ version: string }>(new URL("../package.json", import.meta.url)).version;
const version = args.version ?? product;
const source = readJson<Record<string, unknown>>(
  new URL("../extension/package.json", import.meta.url),
);
// The github-updates module's hook, when the project has it: imported by path, so a project
// without the module type-checks too.
const hook = existsSync(at(DISTRIBUTION_HOOK))
  ? ((await import(pathToFileURL(at(DISTRIBUTION_HOOK)).href)) as DistributionHook)
  : null;
// The identity is checked after the hook, so it can't change it either.
const manifest = extensionManifest(
  hook ? hook.distributionManifest(source, args.marketplace ? "marketplace" : "github") : source,
  version,
  project,
);

const out = resolve(root, args.out);
const unpacked = join(out, "unpacked");
rmSync(out, { recursive: true, force: true });
mkdirSync(join(unpacked, "dist"), { recursive: true });

// The extension host side: one CommonJS file for Node, with `vscode` provided by VS Code.
await pack({
  entry: { extension: at("extension/src/extension.ts") },
  outDir: join(unpacked, "dist"),
  tsconfig: at("extension/src/tsconfig.json"),
  format: ["cjs"],
  platform: "node",
  fixedExtension: true,
  clean: false,
  dts: false,
  report: false,
  define: { __APP_VERSION__: JSON.stringify(appVersion(version, root)) },
  deps: { neverBundle: ["vscode"] },
});

// The webview page, when the project has one.
const webviewConfig = at("extension/webview.config.ts");
if (existsSync(webviewConfig))
  await build({ configFile: webviewConfig, build: { outDir: join(unpacked, "webview") } });

writeFileSync(join(unpacked, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
copyFileSync(at("extension/README.md"), join(unpacked, "README.md"));
// The store pages' Changelog tab, once release-please writes it.
if (existsSync(at("extension/CHANGELOG.md")))
  copyFileSync(at("extension/CHANGELOG.md"), join(unpacked, "CHANGELOG.md"));
copyFileSync(at("LICENSE"), join(unpacked, "LICENSE"));
copyFileSync(at("extension/store/icon.png"), join(unpacked, "icon.png"));
writeFileSync(join(unpacked, ".vscodeignore"), "**/*.map\n");

const vsix = join(out, vsixName(project.name, version, args.marketplace && hook !== null));
await createVSIX({
  cwd: unpacked,
  packagePath: vsix,
  // Everything is bundled into dist/, so no node_modules ship.
  dependencies: false,
  preRelease: args["pre-release"],
});
console.log(`\n${relative(root, vsix)}`);

// The host tests (`bun run test:host`), not part of the package: .cjs, since the root
// package.json is an ES module one.
if (args.tests) {
  const dir = at("extension/test/host");
  await pack({
    entry: Object.fromEntries(
      readdirSync(dir)
        .filter((f) => f.endsWith(".host.ts"))
        .map((f) => [f.replace(/\.ts$/, ""), join(dir, f)]),
    ),
    outDir: join(out, "test"),
    tsconfig: at("extension/test/tsconfig.json"),
    format: ["cjs"],
    platform: "node",
    fixedExtension: true,
    clean: true,
    dts: false,
    report: false,
    deps: { neverBundle: ["vscode"] },
  });
}
