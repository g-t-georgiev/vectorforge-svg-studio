# VectorForge — VS Code SVG Studio & Optimizer

**VectorForge** replaces the manual `.svg` -> `.xml` rename workflow with a **live pan-and-zoom SVG canvas**, **real-time XML code editor**, **side-by-side optimization diff**, and **pure TypeScript AST optimizer** inside a single workspace.

The repository ships two targets built from a shared TypeScript toolchain powered by **Bun** and **Vite+** (`vp`):

1. **Web Companion App (`src/` + `server.ts`)**: Full-stack Express + React + Tailwind studio for opening, editing, inspecting, optimizing, and exporting `.svg` files in the browser, plus inspecting or downloading the extension source bundle.
2. **VS Code Extension (`extension/`)**: Native `CustomTextEditorProvider` (`*.svg`) with Markdown-style `editor/title` quick-switching, strict `nonce` CSP Webview, and bidirectional `WorkspaceEdit` synchronization.

---

## Prerequisites

- [Bun](https://bun.sh/) `1.4.5` (declared via `packageManager: "bun@1.4.5"`)
- [Node.js](https://nodejs.org/) `>= 22.18` (required by Vite+ staged/test tooling)
- [VS Code](https://code.visualstudio.com/) `>= 1.85` (for installing or debugging the extension)

---

## Installation

Install workspace dependencies with Bun:

```bash
bun install
```

Enable the Vite+ Git hooks (`pre-commit` and `pre-push`) in your local clone:

```bash
bun run hooks:install
```

---

## Development (Live Web Companion App)

Start the Express + Vite+ middleware development server on port `3000`:

```bash
bun run dev
```

Open `http://localhost:3000`. The web companion provides:

- **Workbench**: Drag-and-drop or upload `.svg` files, switch between `Split`, `Code`, `Preview`, and `Diff` views, toggle backgrounds (`Checker`, `Light`, `Dark`, `Grid`), inspect the SVG DOM tree, and run deterministic AST optimization passes (`POST /api/optimize`, `POST /api/format`).
- **Extension Source**: Browse the live `extension/` source files or download `vectorforge-svg-studio.zip` (`GET /api/export-extension.zip`).
- **Architecture**: Overview of the `CustomTextEditorProvider` and Extension Host IPC model.

---

## Building the Live Site (`dist/`)

Use the Vite+ custom builder (`scripts/build.ts`) in `web` mode to bundle the React + Tailwind web companion app into `dist/`:

```bash
bun run build:web
# or: bun run build
```

Run the compiled production site locally:

```bash
NODE_ENV=production bun run start
```

---

## Packaging, Installing & Publishing the VS Code Extension

### 1. Package the `.vsix` Extension

Run the Vite+ custom builder in `extension` mode:

```bash
bun run build:extension
```

This runs two stages:

1. Bundles `extension/src/extension.ts` into `dist-extension/unpacked/dist/extension.js` (CommonJS, `vscode` externalized) via `vite-plus/pack`.
2. Bundles `extension/src/webview/main.tsx` + Tailwind CSS into `dist-extension/unpacked/dist/webview/webview.js` and `webview.css` via `createBuilder`.
3. Produces a ready-to-install `.vsix` package at `dist-extension/vectorforge-svg-studio-1.0.0.vsix`.

_(Alternative)_ If you prefer packaging directly with Microsoft's official `vsce` CLI inside `dist-extension/unpacked/`:

```bash
bunx @vscode/vsce package
```

### 2. Install Locally in VS Code

**Option A — CLI:**

```bash
code --install-extension dist-extension/vectorforge-svg-studio-1.0.0.vsix
```

**Option B — VS Code UI:**

1. Open the **Extensions** view (`Ctrl+Shift+X` / `Cmd+Shift+X`).
2. Click the `...` (**Views and More Actions**) menu in the top-right corner.
3. Choose **Install from VSIX...** and select `dist-extension/vectorforge-svg-studio-1.0.0.vsix`.

To debug interactively before packaging, open `extension/` in VS Code and press `F5` to launch the Extension Development Host.

### 3. Publish to the VS Code Marketplace

1. **Create a Publisher & Personal Access Token (PAT)**:
   - Sign in to Azure DevOps (`dev.azure.com`) and create a PAT scoped to **Marketplace -> Manage** across **All accessible organizations**.
   - Create a publisher ID at the [Visual Studio Marketplace Manage Portal](https://marketplace.visualstudio.com/manage) matching `"publisher": "vectorforge"` in `extension/package.json` (or update `"publisher"` to your own ID).
2. **Authenticate `vsce`**:
   ```bash
   bunx @vscode/vsce login <your-publisher-id>
   ```
3. **Verify & Publish**:
   ```bash
   bun run build:extension
   bunx @vscode/vsce publish --packagePath dist-extension/vectorforge-svg-studio-1.0.0.vsix
   ```
   _(Optional)_ To also publish to Open VSX (for VSCodium / Cursor / Windsurf), run `bunx ovsx publish dist-extension/vectorforge-svg-studio-1.0.0.vsix -p <OPEN_VSX_TOKEN>`.

**Official Documentation:**

- [Publishing Extensions — VS Code API Docs](https://code.visualstudio.com/api/working-with-extensions/publishing-extension)
- [Packaging & `vsce` CLI Reference — GitHub](https://github.com/microsoft/vscode-vsce)
- [Managing Extensions & Installing from VSIX — VS Code Docs](https://code.visualstudio.com/docs/editor/extension-marketplace)
- [Continuous Integration Publishing Guide — VS Code API Docs](https://code.visualstudio.com/api/working-with-extensions/continuous-integration)

---

## Quality Checks, Integration Tests & Git Hooks

| Command                    | Tooling                        | Purpose                                                                                  |
| -------------------------- | ------------------------------ | ---------------------------------------------------------------------------------------- |
| `bun run typecheck`        | TypeScript (`tsc --noEmit`)    | Strict type checking across web + extension sources                                      |
| `bun run lint`             | Vite+ Oxlint (`vp lint`)       | Fast AST + type-aware linting                                                            |
| `bun run fmt`              | Vite+ Oxfmt (`vp fmt`)         | Auto-format repository files                                                             |
| `bun run fmt:check`        | Vite+ Oxfmt (`vp fmt --check`) | Verify formatting without modifying files                                                |
| `bun run check`            | Vite+ (`vp check`)             | Combined format + lint + type-aware check                                                |
| `bun run test:integration` | Vite+ Vitest (`vp test`)       | Integration tests for AST optimizer, Express APIs, and extension manifest/CSP compliance |
| `bun run hooks:status`     | Vite+ (`vp hooks status`)      | Inspect active Git hook configuration                                                    |

### Automated Hooks

- **`.vite-hooks/pre-commit`**: Runs `vp staged` (`vp check --fix` on staged files).
- **`.vite-hooks/pre-push`**: Blocks pushes if `typecheck`, `fmt:check`, `lint`, or `test:integration` fails.

### VS Code Extension Host Tests

Integration tests importing the `vscode` runtime module are isolated in `extension/src/test/extension.test.ts` and executed inside the Extension Development Host via `@vscode/test-cli` and `@vscode/test-electron`:

```bash
cd extension && bunx vscode-test
```

---

## Multi-Agent Workflow Skill

Project-local VS Code extension architecture rules are included for AI coding agents at:

- `.agents/skills/vscode-extension-architect/SKILL.md`
- `.claude/skills/vscode-extension-architect/SKILL.md`
- `AGENTS.md`
