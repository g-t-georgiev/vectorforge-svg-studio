# Agent Workspace Instructions

This repository houses both the **VectorForge Web Companion App** (`src/` + `server.ts`) and the **VS Code Extension** (`extension/`), orchestrated with **Bun** and **Vite+** (`vp`).

## Required Workflow Skill

Before editing files inside `extension/` or changing extension manifest/webview/CSP/build logic, read:

- `.agents/skills/vscode-extension-architect/SKILL.md` (mirrored at `.claude/skills/vscode-extension-architect/SKILL.md`)

## Standard Commands

- `bun run dev` — Run the full-stack Express + Vite companion studio on port `3000`.
- `bun run check` — Run Vite+ unified formatting, linting, and type-aware checks (`vp check`).
- `bun run typecheck` — Run strict TypeScript checking (`tsc --noEmit`).
- `bun run lint` — Run Vite+ Oxlint (`vp lint`).
- `bun run fmt` / `bun run fmt:check` — Format or check formatting with Vite+ Oxfmt (`vp fmt`).
- `bun run test:integration` — Run Vitest integration tests via Vite+ (`vp test`).
- `bun run build:web` — Build the web companion app (`dist/`) using the Vite+ custom builder.
- `bun run build:extension` — Build and package the VS Code extension `.vsix` (`dist-extension/`) using the Vite+ custom builder.
- `bun run hooks:install` — Install Git `pre-commit` and `pre-push` hooks via `vp hooks enable`.
