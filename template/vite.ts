/**
 * The template's core Vite+ settings: lint, format and pre-commit (`vp staged`) defaults that are
 * the same in every repo made from the template. `vite.config.ts` is the project's own file and
 * passes its settings through `withCore()`, so this file can be synced without conflicts.
 */
import { defineConfig, type ViteUserConfig } from "vite-plus";

type Lint = NonNullable<ViteUserConfig["lint"]>;

/** The project's config with the core defaults under it: the project's values win. */
export function withCore(project: ViteUserConfig = {}): ViteUserConfig {
  const lint: Lint = project.lint ?? {};
  return defineConfig({
    ...project,
    // Oxfmt's defaults: nothing to keep in step between repos. release-please writes the
    // changelog, its manifest and (in the template) template/project.json's templateVersion in
    // its own format, which must not fail `vp fmt --check` on the release PR.
    fmt: {
      ...project.fmt,
      ignorePatterns: [
        "extension/CHANGELOG.md",
        ".release-please-manifest.json",
        "template/project.json",
        ...(project.fmt?.ignorePatterns ?? []),
      ],
    },
    lint: {
      ...lint,
      jsPlugins: [
        { name: "vite-plus", specifier: "vite-plus/oxlint-plugin" },
        ...(lint.jsPlugins ?? []),
      ],
      rules: { "vite-plus/prefer-vite-plus-imports": "error", ...lint.rules },
      options: { typeAware: true, typeCheck: true, ...lint.options },
    },
    // `vp staged` (the pre-commit hook) formats and lints the staged files. A project that sets
    // `staged` to a function takes over the whole step.
    staged:
      typeof project.staged === "function"
        ? project.staged
        : { "*.{ts,tsx,js,mjs,json,css,md,html,yml,yaml}": "vp check --fix", ...project.staged },
  });
}
