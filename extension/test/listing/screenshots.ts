/**
 * Screenshots for the Marketplace and Open VSX listing (extension/README.md), taken in a
 * real VS Code window with the built extension: canvas editing, Layers, Properties and the
 * optimizer, on showcase.svg.
 *
 * Run: bun run screenshots:listing   (writes extension/store/; LISTING_OUT picks another folder)
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { click, press } from "../smoke/cdp.ts";
import { makeProfile, sleep, THEMES, VsCode, type Webview } from "../smoke/harness.ts";
import { pointIn, studioShowing, VIEW_TYPE } from "../smoke/studio.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const OUT = process.env.LISTING_OUT ?? join(root, "extension", "store");

/** Clicks the first studio button whose text is `label`. */
async function clickButton(studio: Webview, label: string) {
  await studio.eval(
    `[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(label)})?.click()`,
  );
  await sleep(700);
}

async function main() {
  const build = mkdtempSync(join(tmpdir(), "listing-build-"));
  execFileSync("bun", ["scripts/build-extension.ts", "--out", build], {
    cwd: root,
    stdio: "ignore",
  });
  mkdirSync(OUT, { recursive: true });
  const workspace = mkdtempSync(join(tmpdir(), "listing-workspace-"));
  copyFileSync(new URL("showcase.svg", import.meta.url), join(workspace, "sunrise.svg"));

  const vs = await VsCode.launch({
    extension: join(build, "unpacked"),
    profile: makeProfile(THEMES[0], { "workbench.editorAssociations": { "*.svg": VIEW_TYPE } }),
    workspace,
    screenshots: OUT,
  });
  try {
    await vs.tidy();
    await vs.quickOpen("sunrise.svg");
    const studio = await studioShowing(vs, "far-ridge");
    await sleep(1500);

    // 1. Canvas editing: a selected shape with its handles, its source highlighted.
    await click(vs.page, await pointIn(studio, "#sun"));
    await sleep(700);
    await vs.screenshot("listing-canvas");

    // 2. Layers, with a path inside a group picked from its row.
    await clickButton(studio, "Inspector");
    await clickButton(studio, "Layers");
    await studio.eval(
      `[...document.querySelectorAll('[role=treeitem]')].find((r) => r.textContent.includes('#far-ridge'))?.click()`,
    );
    await sleep(700);
    await vs.screenshot("listing-layers");

    // 3. Properties of the same path.
    await clickButton(studio, "Properties");
    await vs.screenshot("listing-properties");

    // 4. The optimizer: presets, passes and their savings.
    await clickButton(studio, "Optimize");
    await press(vs.page, "Escape");
    await sleep(500);
    await vs.screenshot("listing-optimizer");

    await studio.release();
    console.log(`Screenshots: ${OUT}`);
  } finally {
    await vs.close();
  }
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
