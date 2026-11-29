import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite-plus';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    fmt: {
      singleQuote: true,
      semi: true,
      printWidth: 100,
      ignorePatterns: ['dist/**', 'dist-extension/**', 'node_modules/**', '.vite-hooks/**'],
    },
    lint: {
      options: {
        typeAware: true,
        typeCheck: true,
      },
      ignorePatterns: [
        'dist/**',
        'dist-extension/**',
        'node_modules/**',
        'extension/dist/**',
        'extension/src/test/**',
      ],
    },
    staged: {
      '*.{ts,tsx,js,mjs,json,css,md}': 'vp check --fix',
    },
    test: {
      include: ['tests/integration/**/*.test.ts'],
      environment: 'node',
    },
  };
});
