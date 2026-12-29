/**
 * The web app's build: `bun run build:web` (to dist/web), and the dev server that
 * src/server/index.ts runs (`bun run dev`). URLs are relative, so one build works at any path,
 * such as each branch preview on GitHub Pages (/<repo>/b/<branch>/).
 */
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite-plus";
import { appVersion } from "./scripts/versions.ts";
import { serviceWorker } from "./scripts/vite/serviceWorker.ts";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const { version } = JSON.parse(readFileSync(at("package.json"), "utf8")) as { version: string };

export default defineConfig({
  root: at("src/web"),
  base: "./",
  plugins: [react(), tailwindcss(), serviceWorker()],
  define: { __APP_VERSION__: JSON.stringify(appVersion(version, at("."))) },
  server: {
    // Set DISABLE_HMR=true to turn off hot reload and file watching (e.g. while an automated
    // agent is editing files and reloads would flicker).
    hmr: process.env.DISABLE_HMR !== "true",
    watch: process.env.DISABLE_HMR === "true" ? null : {},
  },
  build: { outDir: at("dist/web"), emptyOutDir: true },
});
