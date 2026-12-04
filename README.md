# VectorForge — VS Code SVG Studio & Optimizer

**VectorForge** replaces the manual `.svg` -> `.xml` rename workflow with a **live pan-and-zoom SVG canvas**, **real-time XML code editor**, **side-by-side optimization diff**, and **pure TypeScript AST optimizer** inside a single workspace.

The repository ships two targets built from a shared TypeScript toolchain powered by **Bun** and **Vite+** (`vp`):

1. **Web Companion App (`src/` + `server.ts`)**: Express + React + Tailwind studio for opening, editing, inspecting, optimizing, and exporting `.svg` files in the browser.
2. **VS Code Extension (`extension/`)**: `CustomTextEditorProvider` for `*.svg` with `editor/title` quick-switching to the built-in text editor, a nonce-based CSP webview, and `WorkspaceEdit` synchronization.

Both targets render the same studio UI (`src/studio/`: `StudioShell`, the code editor, preview canvas, inspector and diff) and use the same optimizer (`src/shared/svgOptimizer.ts`), so they look alike and produce identical output. The web app uses the `full` variant; the extension uses the denser `compact` variant, and both adapt to their measured width (the split stacks and the inspector becomes an overlay in narrow panes). Colors come from `--vf-*` design tokens (`src/studio/theme.css`): `src/studio/themes/web.css` supplies the web palette and `src/studio/themes/vscode.css` maps them to the user's VS Code theme. The code editor is [CodeMirror 6](https://codemirror.net/) (XML highlighting, folding, search, tag matching). Every document change, whether typed, formatted or optimized, is a list of `TextChange`s (`src/shared/textChanges.ts`), and the parser records where each element and attribute was written (`src/shared/svgSource.ts`), so hosts apply small range edits and never rewrite the whole file. The preview is a live canvas: a sanitized copy of the drawing (`src/studio/canvas/`) rendered in a shadow root, where you edit directly: click selects a top-level element (double-click enters groups, Ctrl/Cmd-click picks the innermost), drag moves it with smart guides (Alt: no snapping, Shift: one axis), handles resize (Shift keeps the aspect ratio) and rotate (Shift: 15° steps), arrow keys nudge by one document unit (Shift: 10), and Delete removes it. Double-click a path, polygon, polyline or line (or press Enter) to edit its points: drag anchors and curve handles (moving an anchor carries its handles), double-click the outline to add a point (curves are split without changing their shape), double-click a point to switch its segment between line and curve, arrow keys nudge the selected point, Delete removes it, Esc leaves point editing. Point edits rewrite only the numbers that changed, and relative path data stays relative. The tool rail on the canvas draws new shapes: Rectangle (R), Ellipse (E), Line (L) with Shift/Alt constraints, and Pen (P: click for corners, drag for smooth curves, click the first point to close, Enter or double-click to finish). New shapes go into the selected group, or next to the selected element, and are selected. The inspector has three tabs: **Layers** (the element tree in file order; lock and hide on the canvas as editor-only settings that never touch the file, with clicks passing through locked shapes; a marker for elements the file itself hides with `display="none"`; reorder with the arrows or Ctrl/Cmd+[ and ], or drag rows to move elements before/after others or into groups, with nested markup re-indented), **Properties** (id, fill, stroke, stroke width, opacity, hidden in the file, geometry fields and every attribute, editable; a property set in inline `style` is edited there) and **Optimize**. The code editor and element tree follow the selection. Each gesture becomes one small `TextChange` list (`src/shared/svgTransform.ts`), written into the element's own geometry (`x`/`y`/`width`/`height`, `cx`/`cy`/`r`, `points`, path data) where that is exact and into a merged `transform` otherwise, so every gesture is a single undo step and the rest of the file is untouched. Scroll zooms toward the cursor; drag empty space, middle-drag or Space+drag pans. Because the extension imports these sources from `src/`, it is built from the repository root, not from `extension/` alone.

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
- **Architecture**: Overview of the `CustomTextEditorProvider` and extension host/webview messaging model.

The server also exposes an HTTP API (`POST /api/optimize`, `POST /api/format`, `GET /api/health`) for programmatic use; the web app itself does not depend on it.

---

## In-app manual

The **Manual** button in the studio toolbar (web app and VS Code) opens the documentation over the workspace: a chapter tree on the left (a chapter expands its sections when you click or scroll into it, and the current chapter and section are highlighted as you read) and the scrolling text on the right. Close it with the ✕ or `Esc` to try something; reopening returns to the same place, remembered per open file for the browser session. The content lives in `src/studio/manual/manualContent.tsx` and adapts to the host (web or VS Code) and platform (`Ctrl`/`⌘`).

## Installable app (PWA)

The web app is a Progressive Web App: in Chrome or Edge, use the **Install app** button in the top bar (or the browser's install icon) to install it as a desktop app. Once installed it:

- **works offline**: `scripts/vite/serviceWorker.ts` generates `sw.js` at build time, precaching the app shell (HTML, hashed JS/CSS, manifest, icons). Page loads go to the network first, so you always get the latest deploy when online, and fall back to the cached app when offline. Google Fonts are cached as they load.
- **opens `.svg` files**: the manifest registers a file handler, so "Open with → VectorForge SVG Studio" in your file manager opens the file in a new tab (Chromium-based browsers).

Every GitHub Pages branch build is its own installable app (the manifest and worker are scoped to the build's folder). The service worker only runs in production builds, not with `bun run dev`. Icons live in `public/icons/`; after changing `icon.svg` or `icon-maskable.svg`, run `bun run icons` to re-render the PNG sizes.

## Branch previews on GitHub Pages

`.github/workflows/pages.yml` publishes the web app to GitHub Pages: the site root is a landing page listing every active branch with its latest commit (message, hash, time, author), and each branch's build is served from `b/<branch>/` (`feat/x` becomes `b/feat-x/`). Every deploy rebuilds all branches from scratch with `scripts/pages/build-site.ts`, so deleted branches disappear and nothing is committed to git; a branch that fails to build is listed as failed.

Deployments always run on the default branch (the `github-pages` environment only accepts those): a push to any other branch dispatches the workflow on `main`, and pushes to `main` and branch deletions run it directly.

One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

Preview locally: `PAGES_LOCAL=1 bun run pages:build` builds your local branches into `_site/` (the checked-out branch from the working tree, uncommitted changes included). Serve `_site/` from any static server; the builds use relative asset URLs, so they work under any path.

## Building the Web App (`dist/`)

```bash
bun run build:web
# or: bun run build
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

1. Bundles `extension/src/extension.ts` into `dist-extension/unpacked/dist/extension.js` (CommonJS, `vscode` external) via `vite-plus/pack`.
2. Bundles the React + Tailwind webview into `dist-extension/unpacked/dist/webview/` via Vite+.
3. Stages `extension/package.json`, `extension/README.md` (the Marketplace page) and `.vscodeignore`, then packages `dist-extension/vectorforge-svg-studio-1.0.0.vsix` with Microsoft's `@vscode/vsce` (the same code path as `vsce package --no-dependencies`).
4. Bundles the extension host tests into `dist-extension/test/` (not included in the `.vsix`).

The repository's MIT `LICENSE` is copied into the package as well.

### 2. Install locally

**CLI:**

```bash
code --install-extension dist-extension/vectorforge-svg-studio-1.0.0.vsix
```

**VS Code UI:** Extensions view (`Ctrl+Shift+X` / `Cmd+Shift+X`) → `...` (**Views and More Actions**) → **Install from VSIX...** → select the `.vsix`.

### 3. Debug

Open the repository root in VS Code and press `F5` (**Run VectorForge Extension**). The launch configuration builds the extension first, then starts an Extension Development Host with `dist-extension/unpacked` loaded and the test fixtures folder open.

### 4. Publish

**Visual Studio Marketplace (VS Code):**

1. The extension is published under the publisher ID `g-t-georgiev` (display name **VectorForge**), set as `"publisher"` in `extension/package.json`. Manage it at the [Marketplace management page](https://marketplace.visualstudio.com/manage). The extension's full ID is `g-t-georgiev.vectorforge-svg-studio`.
2. In Azure DevOps (`dev.azure.com`), create a Personal Access Token with organization **All accessible organizations** and scope **Marketplace → Manage**.
3. Log in and publish the built package:
   ```bash
   bunx @vscode/vsce login g-t-georgiev
   bun run build:extension
   bunx @vscode/vsce publish --packagePath dist-extension/vectorforge-svg-studio-1.0.0.vsix
   ```

**Open VSX (VSCodium, Cursor, Windsurf and other non-Microsoft builds):** create an access token at [open-vsx.org](https://open-vsx.org), create the namespace once, then publish:

```bash
bunx ovsx create-namespace g-t-georgiev -p <OPEN_VSX_TOKEN>
bunx ovsx publish dist-extension/vectorforge-svg-studio-1.0.0.vsix -p <OPEN_VSX_TOKEN>
```

**Official documentation:**

- [Publishing Extensions](https://code.visualstudio.com/api/working-with-extensions/publishing-extension)
- [Testing Extensions](https://code.visualstudio.com/api/working-with-extensions/testing-extension)
- [Bundling Extensions](https://code.visualstudio.com/api/working-with-extensions/bundling-extension)
- [`vsce` on GitHub](https://github.com/microsoft/vscode-vsce)
- [Install from a VSIX](https://code.visualstudio.com/docs/editor/extension-marketplace#_install-from-a-vsix)
- [Open VSX publishing guide](https://github.com/eclipse/openvsx/wiki/Publishing-Extensions)

---

## Quality Checks, Tests & Git Hooks

| Command                    | Tooling                                      | Purpose                                                                                            |
| -------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `bun run typecheck`        | TypeScript (`tsc --noEmit`, strict)          | Web app, extension host/webview and extension tests                                                |
| `bun run lint`             | Vite+ Oxlint (`vp lint`)                     | AST + type-aware linting                                                                           |
| `bun run fmt`              | Vite+ Oxfmt (`vp fmt`)                       | Auto-format repository files                                                                       |
| `bun run fmt:check`        | Vite+ Oxfmt (`vp fmt --check`)               | Verify formatting without modifying files                                                          |
| `bun run check`            | Vite+ (`vp check`)                           | Combined format + lint + type-aware check                                                          |
| `bun run test:integration` | Vite+ Vitest (`vp test`)                     | Optimizer, preview/highlighter security, HTTP API and extension manifest/CSP checks                |
| `bun run test:extension`   | `@vscode/test-cli` + `@vscode/test-electron` | Builds the extension and runs the Mocha suite inside a downloaded VS Code                          |
| `bun run test:smoke`       | DevTools protocol (`tests/e2e/`)             | Drives the built extension in a real VS Code window: edits, undo/redo, save, exports, three themes |
| `bun run hooks:status`     | Vite+ (`vp hooks status`)                    | Inspect active Git hook configuration                                                              |

`bun run test:extension` downloads a VS Code build into `.vscode-test/` on first run (git-ignored) and briefly opens a VS Code window.

### Continuous Integration

`.github/workflows/ci.yml` runs on every pull request and on pushes to `main`:

- **checks**: `typecheck`, `lint`, `fmt:check`, `test:integration`, `build:web`
- **extension**: `test:extension` under `xvfb-run` (packages the `.vsix` and runs the VS Code host tests), then uploads the `.vsix` as a build artifact

### Automated Hooks

- **`.vite-hooks/pre-commit`**: Runs `vp staged` (`vp check --fix` on staged files).
- **`.vite-hooks/pre-push`**: Blocks pushes if `typecheck`, `fmt:check`, `lint`, or `test:integration` fails.

On Windows, Git's default `core.autocrlf=true` checks files out with CRLF line endings, which `fmt:check` reports as formatting issues. Run `bun run fmt` or set `git config core.autocrlf input` in this clone.

---

## Agent Workflow Skill

Project-local VS Code extension rules for AI coding agents:

- `.agents/skills/vscode-extension-architect/SKILL.md`
- `.claude/skills/vscode-extension-architect/SKILL.md` (mirror)
- `AGENTS.md`

---

## License

[MIT](LICENSE) © 2026 Georgi Toni Georgiev
