import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBuilder } from 'vite-plus';
import { build as packBuild } from 'vite-plus/pack';
import { buildZipArchive, type ZipInputFile } from '../src/shared/zipBuilder.ts';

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

function collectFilesRecursive(dir: string, baseDir: string): ZipInputFile[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: ZipInputFile[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFilesRecursive(fullPath, baseDir));
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, fullPath).split(path.sep).join('/');
      files.push({
        path: `extension/${rel}`,
        content: fs.readFileSync(fullPath, 'utf8'),
      });
    }
  }
  return files;
}

function createVsixContentTypesXml(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension=".json" ContentType="application/json" />
  <Default Extension=".js" ContentType="application/javascript" />
  <Default Extension=".css" ContentType="text/css" />
  <Default Extension=".md" ContentType="text/markdown" />
  <Default Extension=".txt" ContentType="text/plain" />
  <Default Extension=".vsixmanifest" ContentType="text/xml" />
</Types>
`;
}

function createVsixManifestXml(pkg: {
  name: string;
  publisher: string;
  version: string;
  displayName: string;
  description: string;
}): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="${pkg.name}" Version="${pkg.version}" Publisher="${pkg.publisher}" />
    <DisplayName>${pkg.displayName}</DisplayName>
    <Description xml:space="preserve">${pkg.description}</Description>
    <Categories>Other,Formatters,Visualization</Categories>
    <Tags>svg,xml,preview,optimizer</Tags>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code" />
  </Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
  </Assets>
</PackageManifest>
`;
}

async function buildVsCodeExtension(): Promise<void> {
  const extSourceDir = path.join(ROOT_DIR, 'extension');
  const outRoot = path.join(ROOT_DIR, 'dist-extension');
  const unpackedDir = path.join(outRoot, 'unpacked');

  fs.rmSync(outRoot, { recursive: true, force: true });
  fs.mkdirSync(path.join(unpackedDir, 'dist', 'webview'), { recursive: true });

  console.log('[vite-plus builder] Mode: VS Code extension -> dist-extension/');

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

  // 3. Stage extension manifest and docs (keeping package clean per .vscodeignore)
  const pkgRaw = fs.readFileSync(path.join(extSourceDir, 'package.json'), 'utf8');
  const pkg = JSON.parse(pkgRaw) as {
    name: string;
    publisher: string;
    version: string;
    displayName: string;
    description: string;
  };

  fs.writeFileSync(path.join(unpackedDir, 'package.json'), pkgRaw, 'utf8');
  fs.copyFileSync(
    path.join(extSourceDir, '.vscodeignore'),
    path.join(unpackedDir, '.vscodeignore'),
  );
  const readmeSrc = path.join(ROOT_DIR, 'README.md');
  if (fs.existsSync(readmeSrc)) {
    fs.copyFileSync(readmeSrc, path.join(unpackedDir, 'README.md'));
  }

  // 4. Package ready-to-install .vsix OPC archive
  const extensionAssets = collectFilesRecursive(unpackedDir, unpackedDir);
  const vsixFiles: ZipInputFile[] = [
    { path: '[Content_Types].xml', content: createVsixContentTypesXml() },
    { path: 'extension.vsixmanifest', content: createVsixManifestXml(pkg) },
    ...extensionAssets,
  ];
  const vsixBytes = buildZipArchive(vsixFiles);
  const vsixPath = path.join(outRoot, `${pkg.name}-${pkg.version}.vsix`);
  fs.writeFileSync(vsixPath, vsixBytes);

  console.log(
    `[vite-plus builder] Packaged ready-to-install extension: ${path.relative(ROOT_DIR, vsixPath)}`,
  );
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
