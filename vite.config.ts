import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { defineConfig } from "vite-plus";
import { appVersion } from "./scripts/appVersion.ts";
import { serviceWorker } from "./scripts/vite/serviceWorker.ts";

export default defineConfig(() => {
  return {
    // Relative asset URLs, so a build works under any sub-path (GitHub Pages serves each
    // branch from /<repo>/b/<branch>/) as well as at the root.
    base: "./",
    plugins: [react(), tailwindcss(), serviceWorker()],
    define: {
      __VF_VERSION__: JSON.stringify(appVersion(import.meta.dirname)),
    },
    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "."),
      },
    },
    server: {
      // Set DISABLE_HMR=true to turn off hot reload and file watching (e.g. while an
      // automated agent is editing files and reloads would flicker).
      hmr: process.env.DISABLE_HMR !== "true",
      watch: process.env.DISABLE_HMR === "true" ? null : {},
    },
    fmt: {
      // Oxfmt's defaults: nothing to keep in step with the extension template.
      ignorePatterns: [
        "dist/**",
        "dist-extension/**",
        "node_modules/**",
        ".vite-hooks/**",
        // Written by release-please in its own format.
        "extension/CHANGELOG.md",
        ".release-please-manifest.json",
      ],
    },
    lint: {
      options: {
        typeAware: true,
        typeCheck: true,
      },
      ignorePatterns: [
        "dist/**",
        "dist-extension/**",
        "node_modules/**",
        "extension/dist/**",
        "extension/src/test/**",
      ],
    },
    staged: {
      "*.{ts,tsx,js,mjs,json,css,md}": "vp check --fix",
    },
    test: {
      include: ["tests/integration/**/*.test.ts", "scripts/**/*.test.ts"],
      environment: "node",
    },
  };
});
