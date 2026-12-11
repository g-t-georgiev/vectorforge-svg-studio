import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBuilder } from 'vite-plus';
import { build as packBuild } from 'vite-plus/pack';
// Programmatic equivalent of `vsce package` (types in scripts/vsce.d.ts).
import { createVSIX } from '@vscode/vsce';
import { appVersion } from './appVersion';

type BuildMode = 'web' | 'extension';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function parseBuildMode(argv: string[]): BuildMode {
  const modeArg = argv.find((arg) => arg.startsWith('--mode='));
  const rawMode =
    modeArg?.split('=')[1] ??
    (argv.includes('--mode') ? argv[argv.indexOf('--mode') + 1] : undefined) ??
    process.env.BUILD_MODE ??
    'web';

  if (rawMode === 'web' || rawMode === 'extension') {
    return rawMode;
  }

  throw new Error(`Unsupported build mode "${rawMode}". Use --mode=web or --mode=extension.`);
}

async function buildWebCompanion(): Promise<void> {
  console.log('[vite-plus builder] Mode: web companion app -> dist/');
  const builder = await createBuilder({
    root: ROOT_DIR,
    configFile: path.join(ROOT_DIR, 'vite.config.ts'),
    mode: 'production',
  });
  await builder.build(builder.environments.client);
  console.log('[vite-plus builder] Web companion app packaged in dist/');
}

async function buildVsCodeExtension(): Promise<void> {
  const extSourceDir = path.join(ROOT_DIR, 'extension');
  const outRoot = path.join(ROOT_DIR, 'dist-extension');
  const unpackedDir = path.join(outRoot, 'unpacked');

  fs.rmSync(outRoot, { recursive: true, force: true });
  fs.mkdirSync(path.join(unpackedDir, 'dist', 'webview'), { recursive: true });

  console.log('[vite-plus builder] Mode: VS Code extension -> dist-extension/');

  // Shared optimizer sources live in src/shared/ (outside extension/), so the extension
  // can only be built from this repository, not from the extension/ folder alone.

  // 1. Bundle Extension Host using Vite+ pack (Rolldown/tsdown) with vscode externalized
  await packBuild({
    entry: { extension: path.join(extSourceDir, 'src', 'extension.ts') },
    outDir: path.join(unpackedDir, 'dist'),
    tsconfig: path.join(extSourceDir, 'tsconfig.json'),
    format: ['cjs'],
    fixedExtension: false,
    platform: 'node',
    target: 'node18',
    minify: true,
    clean: false,
    dts: false,
    deps: {
      neverBundle: ['vscode'],
    },
  });

  const emittedCjs = path.join(unpackedDir, 'dist', 'extension.cjs');
  const expectedJs = path.join(unpackedDir, 'dist', 'extension.js');
  if (fs.existsSync(emittedCjs) && !fs.existsSync(expectedJs)) {
    fs.renameSync(emittedCjs, expectedJs);
  }

  // 2. Bundle React + Tailwind Webview client using Vite+ createBuilder
  const webviewBuilder = await createBuilder({
    root: extSourceDir,
    configFile: false,
    mode: 'production',
    plugins: [react(), tailwindcss()],
    define: {
      __VF_VERSION__: JSON.stringify(appVersion(ROOT_DIR)),
    },
    build: {
      outDir: path.join(unpackedDir, 'dist', 'webview'),
      emptyOutDir: true,
      cssCodeSplit: false,
      rollupOptions: {
        input: path.join(extSourceDir, 'src', 'webview', 'main.tsx'),
        output: {
          format: 'iife',
          entryFileNames: 'webview.js',
          assetFileNames: (assetInfo) =>
            assetInfo.names?.some((n) => n.endsWith('.css')) ? 'webview.css' : '[name][extname]',
        },
      },
    },
  });
  await webviewBuilder.build(webviewBuilder.environments.client);

  // 3. Stage manifest, marketplace README and .vscodeignore next to the bundles
  const pkgRaw = fs.readFileSync(path.join(extSourceDir, 'package.json'), 'utf8');
  const pkg = JSON.parse(pkgRaw) as { name: string; version: string };
  fs.writeFileSync(path.join(unpackedDir, 'package.json'), pkgRaw, 'utf8');
  for (const file of ['.vscodeignore', 'README.md', 'CHANGELOG.md', 'icon.png']) {
    const src = path.join(extSourceDir, file);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(unpackedDir, file));
    }
  }
  // The repository-wide LICENSE also covers the extension; vsce expects it next to package.json.
  fs.copyFileSync(path.join(ROOT_DIR, 'LICENSE'), path.join(unpackedDir, 'LICENSE'));

  // 4. Package with Microsoft's official packager (the same code path as `vsce package`):
  //    it validates the manifest, applies .vscodeignore and writes a correct VSIX.
  const vsixPath = path.join(outRoot, `${pkg.name}-${pkg.version}.vsix`);
  await createVSIX({
    cwd: unpackedDir,
    packagePath: vsixPath,
    // Everything is bundled into dist/, so no node_modules are shipped.
    dependencies: false,
    // VF_PRE_RELEASE=1: a build for the pre-release channel, published from dev.
    preRelease: process.env.VF_PRE_RELEASE === '1',
  });
  console.log(
    `[vite-plus builder] Packaged ready-to-install extension: ${path.relative(ROOT_DIR, vsixPath)}`,
  );

  // 5. Bundle the Extension Development Host tests (not part of the VSIX)
  const testDir = path.join(extSourceDir, 'src', 'test');
  const testEntries = Object.fromEntries(
    fs
      .readdirSync(testDir)
      .filter((f) => f.endsWith('.test.ts'))
      .map((f) => [f.replace(/\.ts$/, ''), path.join(testDir, f)]),
  );
  await packBuild({
    entry: testEntries,
    outDir: path.join(outRoot, 'test'),
    tsconfig: path.join(extSourceDir, 'tsconfig.test.json'),
    format: ['cjs'],
    fixedExtension: false,
    platform: 'node',
    target: 'node18',
    clean: true,
    dts: false,
    deps: {
      neverBundle: ['vscode'],
    },
  });
  // Test bundles keep the .cjs extension: the root package.json is "type": "module",
  // so a .js file here would be loaded as ESM and fail on require().
}

async function main(): Promise<void> {
  const mode = parseBuildMode(process.argv.slice(2));
  if (mode === 'web') {
    await buildWebCompanion();
  } else {
    await buildVsCodeExtension();
  }
}

main().catch((error) => {
  console.error('[vite-plus builder] Build failed:', error);
  process.exit(1);
});
