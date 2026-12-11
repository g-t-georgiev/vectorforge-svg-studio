/**
 * Screenshots for the Marketplace and Open VSX listing (extension/README.md), taken in a
 * real VS Code window with the built extension: canvas editing, Layers, Properties and the
 * optimizer, on tests/e2e/fixtures/showcase.svg.
 *
 * Run: bun run screenshots:listing   (builds the extension first; writes extension/media/)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { click, press } from './cdp';
import {
  centerOf,
  EXTENSION,
  inStudio,
  profileFor,
  ROOT,
  sleep,
  VsCode,
  type Studio,
} from './vscodeHarness';

const OUT = process.env.LISTING_OUT ?? path.join(ROOT, 'extension', 'media');
const FIXTURE = path.join(ROOT, 'tests', 'e2e', 'fixtures', 'showcase.svg');

/** Clicks the first studio button whose text is `label`. */
async function clickButton(studio: Studio, label: string) {
  await inStudio(
    studio,
    `[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(label)})?.click()`,
  );
  await sleep(700);
}

async function main() {
  if (!fs.existsSync(path.join(EXTENSION, 'package.json'))) {
    throw new Error('Build the extension first: bun run build:extension');
  }
  fs.mkdirSync(OUT, { recursive: true });
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'vf-listing-ws-'));
  const file = path.join(workspace, 'sunrise.svg');
  fs.copyFileSync(FIXTURE, file);

  const vs = await VsCode.launch(9351, profileFor('Default Dark Modern', true), workspace, file);
  try {
    (await vs.studio()).session.close();
    await sleep(1500);
    // More room for the studio, and no "extensions are disabled" notice (the harness
    // starts VS Code with --disable-extensions).
    await vs.runCommand('View: Close Primary Side Bar');
    await sleep(800);
    await vs.runCommand('Notifications: Clear All Notifications');
    await sleep(800);
    // The studio moved when the side bar closed: find it again for its new position.
    const studio = await vs.studio();

    // 1. Canvas editing: a selected shape with its handles, its source highlighted.
    await click(vs.page, await centerOf(studio, '#sun'));
    await sleep(700);
    await vs.screenshot('listing-canvas', OUT);

    // 2. Layers, with a path inside a group picked from its row.
    await clickButton(studio, 'Inspector');
    await clickButton(studio, 'Layers');
    await inStudio(
      studio,
      `[...document.querySelectorAll('[role=treeitem]')].find((r) => r.textContent.includes('#far-ridge'))?.click()`,
    );
    await sleep(700);
    await vs.screenshot('listing-layers', OUT);

    // 3. Properties of the same path.
    await clickButton(studio, 'Properties');
    await vs.screenshot('listing-properties', OUT);

    // 4. The optimizer: presets, passes and their savings.
    await clickButton(studio, 'Optimize');
    await press(vs.page, 'Escape');
    await sleep(500);
    await vs.screenshot('listing-optimizer', OUT);

    studio.session.close();
    console.log(`Screenshots: ${path.relative(ROOT, OUT)}`);
  } finally {
    await vs.close();
  }
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
