# VectorForge — VS Code SVG Studio & Optimizer

**VectorForge** replaces the manual `.svg` -> `.xml` rename workflow with a **live pan-and-zoom SVG canvas**, **real-time XML code editor**, **side-by-side optimization diff**, and **pure TypeScript AST optimizer** inside a single workspace.

The repository ships two targets built from a shared TypeScript toolchain powered by **Bun** and **Vite+** (`vp`):

1. **Web Companion App (`src/web/`, served by `src/server/`)**: Express + React + Tailwind studio for opening, editing, inspecting, optimizing, and exporting `.svg` files in the browser.
2. **VS Code Extension (`extension/`)**: `CustomTextEditorProvider` for `*.svg` with `editor/title` quick-switching to the built-in text editor, a nonce-based CSP webview, and `WorkspaceEdit` synchronization.

## Features

- **Live canvas.** Select, move, resize and rotate elements directly on the drawing, with smart guides and snapping. Select several elements with Shift-click or a box, then group, ungroup, reorder or delete them together.
- **Point editing.** Drag the anchors and curve handles of paths, polygons, polylines and lines, add and remove points, and switch segments between lines and curves.
- **Drawing tools.** Rectangle, ellipse, line, pen, and text: click to place text, and double-click text to type over it.
- **Gradients.** Drag the ends, center, radius and stops of linear and radial gradients on the canvas, or drag across a shape to give it a new gradient. In Properties, pick any gradient in the document for a fill or stroke, and edit its stops.
- **Combine shapes.** Union, subtract, intersect and exclude selected shapes into one path ([PathBool.js](https://github.com/r-flash/PathBool.js)), keeping lines, curves and arcs as they are.
- **Inspector.** Layers (the element tree, with lock and hide that never touch the file and that VS Code remembers per workspace, and drag-and-drop reordering), Properties (paint and gradient stops, opacity, geometry, font, every attribute) and Optimize.
- **Code editor.** [CodeMirror 6](https://codemirror.net/) with XML highlighting, folding, search and tag matching. It follows the canvas selection both ways.
- **Optimizer.** A pure TypeScript AST optimizer with a side-by-side diff.
- **Small edits.** Every change is one undo step and touches only the characters it changes, so formatting, comments and the rest of the file stay as written.

The in-app manual (see below) explains every tool and shortcut.

## How it works

- **One studio, two hosts.** Both targets render the same studio UI from `src/studio/` (`StudioShell` and its components): the web app uses the `full` variant and the extension the denser `compact` one. Both adapt to their width: the split stacks and the inspector becomes an overlay in narrow panes. Host-specific side effects go through `StudioHost` (`src/studio/host.ts`).
- **Theming.** Colors come from `--vf-*` design tokens (`src/studio/theme.css`). `src/studio/themes/web.css` supplies the web palette, and `src/studio/themes/vscode.css` maps the tokens to the user's VS Code theme.
- **Text changes, never rewrites.** Every document change is a list of `TextChange`s (`src/shared/textChanges.ts`). The parser records where each element and attribute was written (`src/shared/svgSource.ts`), so edits replace small ranges. VS Code applies them as minimal `WorkspaceEdit`s. Canvas gestures are written into the element's own geometry where that is exact, and into its transform otherwise (`src/shared/svgTransform.ts`).
- **Safe live canvas.** The canvas renders a sanitized copy of the drawing (`src/studio/canvas/sanitizeSvg.ts`) into a shadow root: no scripts, event handlers, `foreignObject`, animation or external references.
- **Shared optimizer.** The web app and the extension use the same optimizer (`src/shared/svgOptimizer.ts`), so they produce identical output.
- **Built from the root.** The extension imports these sources from `src/`, so it is built from the repository root, not from `extension/` alone.

---

## Prerequisites

- [Bun](https://bun.sh/) `1.4.5` (declared via `packageManager: "bun@1.4.5"`)
- [Node.js](https://nodejs.org/) `>= 22.18` (required by Vite+ staged/test tooling)
- [VS Code](https://code.visualstudio.com/) `>= 1.85` (the extension's `engines.vscode`)

---

## Installation

```bash
bun install
```

Enable the Vite+ Git hooks (`pre-commit` and `pre-push`) in your local clone:

```bash
bun run hooks:install
```

---

## Development (Web Companion App)

Start the Express + Vite middleware development server on port `3000`:

```bash
bun run dev
```

Open `http://localhost:3000`. The dev server listens on `127.0.0.1` only; set `HOST=0.0.0.0` to expose it on your network (see `.env.example`). The app provides:

- **Workbench**: Drag-and-drop or upload `.svg` files, switch between `Split`, `Code`, `Preview`, and `Diff` views, toggle backgrounds (`Checker`, `Light`, `Dark`, `Grid`), inspect the SVG element tree, and run optimization passes. The optimizer runs in the browser. Thumbnails render SVGs as images, and the live canvas renders a sanitized copy, so scripts, event handlers and external references inside SVG files never run or load.
- **Extension Source**: Read-only browser of the extension's source files. To get an installable extension, build the `.vsix` (below).

The open page, layout and inspector tab are kept in the URL (`src/web/viewUrl.ts`), so a view can be shared as a link.

The server also exposes an HTTP API (`POST /api/optimize`, `POST /api/format`, `GET /api/health`) for programmatic use; the web app itself does not depend on it.

---

## In-app manual

The **Manual** button in the studio toolbar (web app and VS Code) opens the documentation over the workspace: a chapter tree on the left (a chapter expands its sections when you click or scroll into it, and the current chapter and section are highlighted as you read) and the scrolling text on the right. Close it with the ✕ or `Esc` to try something; reopening returns to the same place, remembered per open file for the browser session. The content lives in `src/studio/manual/manualContent.tsx` and adapts to the host (web or VS Code) and platform (`Ctrl`/`⌘`).

## Installable app (PWA)

The web app is a Progressive Web App: in Chrome or Edge, use the **Install app** button in the top bar (or the browser's install icon) to install it as a desktop app. Once installed it:

- **works offline**: `scripts/vite/serviceWorker.ts` generates `sw.js` at build time, precaching the app shell (HTML, hashed JS/CSS, manifest, icons). Page loads go to the network first, so you always get the latest deploy when online, and fall back to the cached app when offline. Google Fonts are cached as they load.
- **opens `.svg` files**: the manifest registers a file handler, so "Open with → VectorForge SVG Studio" in your file manager opens the file in a new tab (Chromium-based browsers).

Every GitHub Pages branch build is its own installable app (the manifest and worker are scoped to the build's folder). The service worker only runs in production builds, not with `bun run dev`. The icon is `src/web/public/icon.svg`; after changing it or `icons/icon-maskable.svg`, run `bun run icons` to re-render the PNG sizes and the extension's `extension/store/icon.png`.

## Branch previews on GitHub Pages

`.github/workflows/pages.yml` publishes the web app to GitHub Pages: the site root is a landing page listing every active branch with its latest commit (message, hash, time, author), and each branch's build is served from `b/<branch>/` (`feat/x` becomes `b/feat-x/`). Every deploy assembles the whole site with `scripts/pages/build-site.ts` and uploads it as an artifact, so deleted branches disappear and nothing is committed to git; a branch that fails to build is listed as failed.

Builds are cached by commit: `.pages-cache/<sha>/` holds a branch's built site and a `build.json` with what it was built from, and the workflow persists that folder with `actions/cache` (each run saves a new entry and the next restores the newest). A branch whose commit, tags on that commit and Bun version all match a cached build is copied instead of built; the log says `built` or `reused` for each branch. The tags are part of the key because the studio stamps `APP_VERSION` from them (a commit tagged `v<version>` shows the plain version), so a release tag added to an already built commit rebuilds it. Failed builds are never cached, the working tree of a local preview is always built, and after every run entries for commits that no branch points at any more are deleted. `PAGES_CACHE_DIR` moves the cache, `PAGES_CACHE=0` turns it off, and bumping `CACHE_FORMAT` in the script invalidates every entry (do that when the build recipe in the script changes).

Deployments always run on `main` (the `github-pages` environment only accepts those): a push to any other branch, and a branch deletion, dispatches the workflow on `main`, and pushes to `main` run it directly. `main` and `dev` are listed first, labelled **release** and **development**.

One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

Preview locally: `PAGES_LOCAL=1 bun run pages:build` builds your local branches into `_site/` (the checked-out branch from the working tree, uncommitted changes included). Serve `_site/` from any static server; the builds use relative asset URLs, so they work under any path.

## Building the Web App (`dist/web/`)

```bash
bun run build:web
```

Run the production build locally (binds `0.0.0.0` unless `HOST` is set):

```bash
# bash / zsh
NODE_ENV=production bun run start
```

```powershell
# PowerShell
$env:NODE_ENV = 'production'; bun run start
```

---

## VS Code Extension

### 1. Build and package the `.vsix`

```bash
bun run build:extension
```

This:

1. Bundles `extension/src/extension.ts` into `dist-extension/unpacked/dist/extension.cjs` (CommonJS, `vscode` external) via `vite-plus/pack`.
2. Builds the React + Tailwind webview (`extension/webview.config.ts`) into `dist-extension/unpacked/webview/`.
3. Writes `extension/package.json` with the version from the root `package.json` (the source manifest stays at `0.0.0`), copies `extension/README.md` (the store page), the changelog and the icon, then packages `dist-extension/vectorforge-svg-studio-<version>.vsix` with Microsoft's `@vscode/vsce` (the same code path as `vsce package --no-dependencies`).
   The repository's MIT `LICENSE` is copied into the package as well. `scripts/build-extension.ts` describes the options: `--version`, `--pre-release`, `--out` and `--tests` (also bundle the host tests).

### 2. Install locally

**CLI:**

```bash
code --install-extension dist-extension/vectorforge-svg-studio-1.5.0.vsix
```

**VS Code UI:** Extensions view (`Ctrl+Shift+X` / `Cmd+Shift+X`) → `...` (**Views and More Actions**) → **Install from VSIX...** → select the `.vsix`.

### 3. Debug

Open the repository root in VS Code and press `F5` (**Run Extension**). The launch configuration builds the extension first, then starts an Extension Development Host with `dist-extension/unpacked` loaded and the test fixtures folder open.

### 4. Publish

Releases are automated with [release-please](https://github.com/googleapis/release-please) (`.github/workflows/release.yml`). Versions are never bumped by hand.

Two branches live forever: `dev` (the default branch, for development and testing) and `main` (releases and publishing). Feature branches start from `dev` and go back into it; `dev` goes into `main` when a release is due.

1. Squash-merge feature pull requests into `dev` with [Conventional Commit](https://www.conventionalcommits.org/) titles; the pull request title becomes the commit message. Merge `dev` into `main` with a **merge commit** (title `chore: merge dev into main`), so release-please sees each feature's commit. `feat:` makes a minor release, `fix:` and `perf:` a patch release, and `!` or `BREAKING CHANGE:` a major release. `docs:`, `refactor:`, `test:`, `ci:`, `chore:` and `style:` don't make a release.
2. release-please keeps a **"chore(release): vX.Y.Z"** pull request open. It updates the version in the root `package.json` and `extension/CHANGELOG.md` with everything merged since the last release. `main` requires the **CI result** check, but release-please opens and updates the pull request with the workflow token, so GitHub holds its CI run until someone with write access approves it. The Release workflow says so in a comment on the pull request (one comment, kept up to date) with a link to the held run: open it, or the pull request's **Checks** tab, and click **Approve workflows to run**, then merge once **CI result** has passed. If there is no run to approve, close and reopen the pull request to start CI by hand.
3. Merging that pull request (with a merge commit; `main` allows no other) tags `vX.Y.Z`, creates the GitHub Release and attaches the `.vsix`.
4. When the repository variables `PUBLISH_MARKETPLACE` and `PUBLISH_OPENVSX` are `true`, the same run publishes to the [Visual Studio Marketplace](https://marketplace.visualstudio.com/manage) and to [Open VSX](https://open-vsx.org) with trusted publishing (GitHub OIDC). No access token is stored.
5. After every push to `main`, the workflow brings `dev` up to date with it (usually a fast-forward), so `dev` carries the release commit too. `dev` takes only pull requests, so the job pushes with the `sync-dev` deploy key (secret `SYNC_DEV_KEY`), which may bypass the rulesets. When `main` does not merge cleanly the job fails and asks for a pull request from `main` into `dev`.

**Pre-releases:** every `feat:`, `fix:`, `perf:` or `revert:` merged into `dev` is packaged as a pre-release and, with the repository variable `PUBLISH_PRERELEASE=true`, published to VS Code's pre-release channel in the stores switched on above, as `<major>.<minor>.<1000 + run number>` of the last release (for example `1.4.1013`), but only once CI's **CI result** check has passed on that commit: the job waits for it (up to 40 minutes), fails when CI fails, and skips publishing when CI was cancelled or a newer commit reached `dev` first (that commit gets its own run). That gives the extension page's **Install** button its dropdown (**Install Pre-Release Version**, **Install Specific Version…**). Run the Release workflow on `dev` by hand to publish one for any other change; CI must have run on that commit. `bun run build:extension --pre-release` packages one locally. As for releases, one job packages the pre-release and separate jobs publish it: only the publish jobs hold the OIDC token, and they run no project code (no checkout, no install), just the store CLIs on the packaged `.vsix`.

The extension's ID is `g-t-georgiev.vectorforge-svg-studio` (publisher `g-t-georgiev`, display name **VectorForge**).

**Official documentation:**

- [Publishing Extensions](https://code.visualstudio.com/api/working-with-extensions/publishing-extension)
- [Testing Extensions](https://code.visualstudio.com/api/working-with-extensions/testing-extension)
- [Bundling Extensions](https://code.visualstudio.com/api/working-with-extensions/bundling-extension)
- [`vsce` on GitHub](https://github.com/microsoft/vscode-vsce)
- [Install from a VSIX](https://code.visualstudio.com/docs/editor/extension-marketplace#_install-from-a-vsix)
- [Open VSX publishing guide](https://github.com/eclipse/openvsx/wiki/Publishing-Extensions)

---

## Quality Checks, Tests & Git Hooks

| Command                    | Tooling                                      | Purpose                                                                                          |
| -------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `bun run typecheck`        | TypeScript (`tsc --noEmit`, strict)          | Web app, extension host/webview and extension tests                                              |
| `bun run lint`             | Vite+ Oxlint (`vp lint`)                     | AST + type-aware linting                                                                         |
| `bun run fmt`              | Vite+ Oxfmt (`vp fmt`)                       | Auto-format repository files                                                                     |
| `bun run fmt:check`        | Vite+ Oxfmt (`vp fmt --check`)               | Verify formatting without modifying files                                                        |
| `bun run check`            | Vite+ (`vp check`), `tsc`                    | Format, lint and types together                                                                  |
| `bun run test:integration` | Vite+ Vitest (`vp test`)                     | Optimizer, preview/highlighter security, HTTP API and extension manifest/CSP checks              |
| `bun run test:host`        | `@vscode/test-cli` + `@vscode/test-electron` | Builds the extension and runs the host tests (`extension/test/host/`) in a downloaded VS Code    |
| `bun run test:smoke`       | DevTools protocol (`extension/test/smoke/`)  | Drives the built extension in real VS Code windows: edits, undo/redo, save, exports, four themes |
| `bun run hooks:status`     | Vite+ (`vp hooks status`)                    | Inspect active Git hook configuration                                                            |

`bun run test:host` downloads VS Code into `.vscode-test/` on first run (git-ignored) and briefly opens a window. `VSCODE_TEST_VERSION=insiders` runs it against Insiders.

### Continuous Integration

`.github/workflows/ci.yml` runs on every pull request and on pushes to `main` and `dev`:

- **changes**: decides whether anything besides documentation changed (`.github/scripts/detect-changes.sh`). Docs-only means Markdown outside `extension/` and `src/`, `docs/`, `LICENSE`, `.claude/` and `.agents/`; everything else, workflow files included, is code.
- **docs**: for docs-only changes only, the format check and the test that keeps `.claude/skills/` a copy of `.agents/skills/`.
- **verify**: `check`, the unit and integration tests, and `build:web` (skipped for docs-only changes).
- **extension**: `test:host` under `xvfb-run`, then uploads the `.vsix` as a build artifact (skipped for docs-only changes).
- **ci-ok** (shown as **CI result**): always runs and fails only when a job above failed or was cancelled; a skipped job counts as passed. This is the one check to require in a ruleset.

`.github/workflows/insiders.yml` runs `test:host` against VS Code Insiders every Monday, on demand and on pushes to `dev`, as an early warning. It never runs on pull requests, and a failing test only leaves a warning on the run, so it cannot block a merge. Dependabot opens one grouped pull request a week for the workflows' actions.

### Automated Hooks

- **`.vite-hooks/pre-commit`**: Runs `vp staged` (`vp check --fix` on staged files).
- **`.vite-hooks/pre-push`**: Blocks pushes when `bun run check` or a test fails.

`.gitattributes` forces LF line endings in every working copy (`* text=auto eol=lf`), which overrides Git's `core.autocrlf` on Windows. Only files checked out before `.gitattributes` existed can still have CRLF; `git ls-files --eol` lists them as `w/crlf`, and checking them out again (or a fresh clone) fixes them.

---

## Project template

The repository's layout, build, CI and release setup come from [vscode-extension-template](https://github.com/g-t-georgiev/vscode-extension-template).

- `bun run template:sync` merges newer versions of the template on a branch of its own; `--check` only reports differences.
- `bun run setup:repo --check` compares the repository's GitHub settings with the template's.
- `AGENTS.md` holds the rules for coding agents, and `.agents/skills/` their skills.

---

## License

[MIT](LICENSE) © 2026 Georgi Toni Georgiev
