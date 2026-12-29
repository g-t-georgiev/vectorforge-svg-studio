/**
 * The webview's build (scripts/build-extension.ts runs it): the React studio as one script and
 * one stylesheet with fixed names, which svgEditorProvider.ts links from its page.
 */
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite-plus";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  root: at("webview"),
  base: "./",
  publicDir: false,
  logLevel: "warn",
  plugins: [react(), tailwindcss()],
  build: {
    // build-extension.ts passes the real folder (<out>/unpacked/webview).
    outDir: at("../dist-extension/unpacked/webview"),
    emptyOutDir: true,
    cssCodeSplit: false,
    rolldownOptions: {
      input: at("webview/main.tsx"),
      output: {
        format: "iife",
        entryFileNames: "webview.js",
        assetFileNames: (asset) =>
          asset.names.some((name) => name.endsWith(".css")) ? "webview.css" : "[name][extname]",
      },
    },
  },
});
