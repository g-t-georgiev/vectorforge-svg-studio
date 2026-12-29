/**
 * The studio in a real window. Every theme: it renders under the webview CSP in the theme's
 * colours. The first theme also covers the "make default editor" prompt, canvas edits with undo
 * and redo through VS Code, typing, clipboard, save, exports through VS Code's save dialog,
 * multi-selection, the Text and Gradient tools, booleans, lock and hide, and the manual.
 */
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { svgToDataUri } from "../../../src/shared/svgPreview.ts";
import { click, press, typeText } from "./cdp.ts";
import { MOD, type Scenario, sleep, waitFor } from "./harness.ts";
import { codeText, drag, pointIn, pressLetter, studioShowing } from "./studio.ts";

const SAMPLE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect id="back" x="10" y="10" width="80" height="80" fill="#cbd5e1"/>
  <circle id="dot" cx="50" cy="50" r="15" fill="#2563eb"/>
</svg>
`;

const dotLine = (t: string) =>
  t
    .split("\n")
    .find((l) => l.includes('id="dot"'))
    ?.trim();

const scenario: Scenario = {
  name: "studio",
  files: { "sample.svg": SAMPLE },
  async run({ vs, full, workspace, check, screenshot }) {
    const file = join(workspace, "sample.svg");
    // Like a fresh install: Image Preview opens .svg, and opening the studio offers to become
    // the default editor.
    await vs.quickOpen("sample.svg");
    await sleep(3000);
    await vs.command("SVG Studio: Open Split Preview");
    let offered = false;
    if (full) {
      offered = await waitFor(async () =>
        (await vs.notifications()).some((t) => t.includes("SVG Studio by default")),
      ).catch(() => false);
      check("offers to become the default .svg editor", offered);
      await screenshot("default-prompt");
      if (offered) {
        const button = await vs.workbench<{ x: number; y: number }>(`(() => {
          const b = [...document.querySelectorAll('.notification-toast .monaco-button')].find((x) => x.textContent.includes('Make Default'));
          const r = b.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        })()`);
        await click(vs.page, button);
        // The setting is in effect when the file opens in the studio from here on.
        await vs.command("View: Close All Editors");
        await vs.quickOpen("sample.svg");
      }
    }
    await vs.command("Notifications: Clear All Notifications");

    let studio = await studioShowing(vs, "dot");
    // In the full run the command was not used again: the file opened in the studio by itself.
    if (full) check('"Make Default" opens .svg files in the studio', offered);
    await sleep(1000);
    await screenshot("open");

    const theming = await studio.eval<{
      body: string;
      studioBg: string;
      themeBg: string;
      shapes: number;
      tagColor: string | null;
    }>(`(() => {
        const studio = document.querySelector('.vf-studio');
        const stage = document.querySelector('[role=application]');
        const shadow = [...stage.querySelectorAll('div')].map((d) => d.shadowRoot).find(Boolean);
        const tag = [...document.querySelectorAll('.cm-content span')].find((s) => s.textContent === 'circle');
        return {
          body: document.body.className,
          studioBg: getComputedStyle(studio).backgroundColor,
          themeBg: getComputedStyle(document.documentElement).getPropertyValue('--vscode-editor-background').trim(),
          shapes: shadow ? shadow.querySelectorAll('rect, circle').length : 0,
          tagColor: tag ? getComputedStyle(tag).color : null,
        };
      })()`);
    check("studio and live canvas render", theming.shapes === 2, JSON.stringify(theming));
    check(
      "colors follow the VS Code theme",
      !!theming.themeBg && theming.studioBg !== "rgba(0, 0, 0, 0)",
      `${theming.body}: studio ${theming.studioBg}, theme ${theming.themeBg}, tag ${theming.tagColor}`,
    );

    if (!full) return;

    // Canvas drag with real mouse input.
    const from = await pointIn(studio, "circle");
    await drag(vs.page, from, { x: from.x + 60, y: from.y + 30 }, 10);
    await sleep(900);
    const afterDrag = await codeText(studio);
    check("canvas drag edits the document", !afterDrag.includes('cx="50"'), dotLine(afterDrag));
    const dirty = await vs.unsavedTabs();
    check("VS Code marks the document dirty", dirty > 0);
    await screenshot("dragged");

    await press(vs.page, "z", [MOD]);
    await sleep(900);
    const afterUndo = await codeText(studio);
    check(
      "Ctrl+Z from the canvas undoes the drag in one step",
      afterUndo.includes('cx="50" cy="50"'),
      dotLine(afterUndo),
    );
    if (process.platform === "darwin") await press(vs.page, "Z", ["Meta", "Shift"]);
    else await press(vs.page, "y", ["Control"]);
    await sleep(900);
    const afterRedo = await codeText(studio);
    check("redo re-applies it", afterRedo === afterDrag, dotLine(afterRedo));

    // Typing in the code editor, then undo.
    await click(vs.page, await pointIn(studio, ".cm-content .cm-line:last-child"));
    await press(vs.page, "End", [MOD]);
    await typeText(vs.page, "<!--typed-->");
    await sleep(700);
    check(
      "typing in the code editor reaches the document",
      (await codeText(studio)).includes("<!--typed-->"),
    );
    await press(vs.page, "z", [MOD]);
    await sleep(900);
    check(
      "Ctrl+Z in the code editor undoes the typing",
      !(await codeText(studio)).includes("<!--typed-->"),
    );

    // Copy as data URI reaches the system clipboard from the webview: paste it back into
    // the code editor, compare, then undo the paste.
    const beforeCopy = await codeText(studio);
    await click(vs.page, await pointIn(studio, 'button[aria-label="Copy as data URI"]'));
    const copiedState = await waitFor(
      () =>
        studio.eval<boolean>(`!!document.querySelector('button[aria-label="Data URI copied"]')`),
      3000,
    ).catch(() => false);
    check("Copy as data URI shows its copied state", copiedState);
    await click(vs.page, await pointIn(studio, ".cm-content .cm-line:last-child"));
    await press(vs.page, "End", [MOD]);
    await pressLetter(vs.page, "v", [MOD]);
    await sleep(700);
    const pasted = await codeText(studio);
    check(
      "the copied data URI is the document as data:image/svg+xml",
      pasted.endsWith(svgToDataUri(beforeCopy)),
      pasted.slice(beforeCopy.length, beforeCopy.length + 60),
    );
    if (pasted !== beforeCopy) {
      await press(vs.page, "z", [MOD]);
      await sleep(900);
    }
    check("undo removes the pasted data URI", (await codeText(studio)) === beforeCopy);

    // Save.
    await press(vs.page, "s", [MOD]);
    await sleep(1200);
    const onDisk = readFileSync(file, "utf8");
    check(
      "Ctrl+S saves the canvas edit",
      onDisk.includes('id="dot"') && !onDisk.includes('cx="50"'),
      dotLine(onDisk),
    );
    check("the rest of the file is unchanged", onDisk.split("\n")[1] === SAMPLE.split("\n")[1]);

    // Export through VS Code's save dialog (simple dialog: Enter accepts the proposal).
    // The PNG scale list defaults to 2x; 4x is chosen through it before the second export.
    for (const [title, expected, scale] of [
      ["Export PNG at 2x", "sample@2x.png", null],
      ["Export PNG at 4x", "sample@4x.png", "4"],
      ["Export SVG copy", "sample-copy.svg", null],
    ] as const) {
      if (scale) {
        await studio.eval(`(() => {
            const select = document.querySelector('select[title="PNG export scale"]');
            Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, '${scale}');
            select.dispatchEvent(new Event('change', { bubbles: true }));
          })()`);
        await sleep(200);
      }
      await click(vs.page, await pointIn(studio, `button[title="${title}"]`));
      const proposed = await waitFor(
        () =>
          vs.workbench<string>(
            `(() => { const i = document.querySelector('.quick-input-widget input'); return i && i.offsetParent ? i.value : ''; })()`,
          ),
        10000,
      ).catch(() => "");
      await screenshot(expected);
      await press(vs.page, "Enter");
      const target = join(workspace, expected);
      const written = await waitFor(async () => existsSync(target), 10000).catch(() => false);
      check(
        `${title} saves ${expected} via VS Code's dialog`,
        written,
        `proposed ${basename(proposed) || "nothing"}`,
      );
      await press(vs.page, "Escape");
    }
    // SAMPLE has only a viewBox (100 x 100): 2x is 200 px, 4x is 400 px (IHDR width/height).
    for (const [name, side] of [
      ["sample@2x.png", 200],
      ["sample@4x.png", 400],
    ] as const) {
      const png = join(workspace, name);
      if (!existsSync(png)) continue;
      const bytes = readFileSync(png);
      const size = `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
      check(
        `${name} is a ${side}x${side} PNG`,
        bytes.subarray(1, 4).toString() === "PNG" && size === `${side}x${side}`,
        size,
      );
    }
    check(
      "the source file was not overwritten by an export",
      readFileSync(file, "utf8") === onDisk,
    );

    // Multi-selection: select all, group, ungroup. VS Code binds these keys too (Select
    // All, Go to Line, Source Control); the canvas must keep them to itself. A click on
    // the back rectangle (clear of the tool rail and the circle) focuses the canvas.
    const corner = await pointIn(studio, "#back", 0.9, 0.9);
    await click(vs.page, corner);
    await pressLetter(vs.page, "a", [MOD]);
    await sleep(300);
    const selected = await studio.eval<string>(
      `document.body.innerText.match(/[0-9]+ elements/)?.[0] ?? ''`,
    );
    check("Ctrl+A on the canvas selects both shapes", selected === "2 elements", selected);
    await pressLetter(vs.page, "g", [MOD]);
    await sleep(900);
    const grouped = await codeText(studio);
    const quickInput = await vs.workbench<boolean>(
      `(() => { const w = document.querySelector('.quick-input-widget'); return !!w && w.offsetParent !== null; })()`,
    );
    check(
      "Ctrl+G groups the selection (and VS Code does not open Go to Line)",
      /<g>\s*<rect id="back"[^]*<circle id="dot"[^]*<\/g>/.test(grouped) && !quickInput,
      quickInput ? "quick input opened" : grouped.replace(/\s+/g, " ").slice(0, 160),
    );
    await pressLetter(vs.page, "g", [MOD, "Shift"]);
    await sleep(900);
    const ungrouped = await codeText(studio);
    const scm = await vs.workbench<boolean>(
      `!!document.querySelector('.part.sidebar')?.offsetParent && /source control/i.test(document.querySelector('.part.sidebar .composite.title')?.textContent ?? '')`,
    );
    check(
      "Ctrl+Shift+G ungroups (and VS Code does not switch to Source Control)",
      !ungrouped.includes("<g>") && ungrouped.includes('<rect id="back"') && !scm,
      scm ? "Source Control opened" : ungrouped.replace(/\s+/g, " ").slice(0, 160),
    );
    await screenshot("multi");

    // Text tool: T, click, type, Enter. The letters typed into the field (t, v) are also
    // tool keys; they must reach the field, not the canvas or VS Code.
    await pressLetter(vs.page, "t");
    await click(vs.page, corner);
    await sleep(300);
    await typeText(vs.page, "Tv label & more");
    await press(vs.page, "Enter");
    await sleep(900);
    const withText = await codeText(studio);
    check(
      "the Text tool places typed text",
      /<text [^>]*font-size="[0-9.]+"[^>]*>Tv label &amp; more<\/text>/.test(withText),
      withText.match(/<text[^]*?<\/text>/)?.[0] ?? withText.replace(/\s+/g, " ").slice(-160),
    );
    await screenshot("text");
    await press(vs.page, "z", [MOD]);
    await sleep(900);
    check("undo removes the new text in one step", !(await codeText(studio)).includes("<text"));

    // Gradient tool: G, then a drag across the back rectangle gives it a new gradient
    // (and <defs>, which the sample does not have); one undo removes both.
    await pressLetter(vs.page, "g");
    await drag(vs.page, { x: corner.x - 60, y: corner.y }, { x: corner.x, y: corner.y - 20 }, 8);
    await sleep(900);
    const withGradient = await codeText(studio);
    check(
      "the Gradient tool adds a gradient by dragging across a shape",
      /<defs>\s*<linearGradient id="linear-gradient-1"[^]*<stop offset="0" stop-color="#cbd5e1"\/>[^]*<\/defs>/.test(
        withGradient,
      ) && withGradient.includes('fill="url(#linear-gradient-1)"'),
      withGradient.replace(/\s+/g, " ").slice(0, 220),
    );
    await screenshot("gradient");
    await press(vs.page, "z", [MOD]);
    await sleep(900);
    const undone = await codeText(studio);
    check(
      "undo removes the gradient in one step",
      !undone.includes("<defs>") && undone.includes('fill="#cbd5e1"'),
    );
    await press(vs.page, "Escape");

    // Boolean operations: select both shapes, Alt+Shift+U unites them into the back
    // rectangle (a path keeping its id and fill); one undo brings the circle back.
    await click(vs.page, corner);
    await pressLetter(vs.page, "a", [MOD]);
    await sleep(300);
    await pressLetter(vs.page, "u", ["Alt", "Shift"]);
    await sleep(900);
    const united = await codeText(studio);
    check(
      "Alt+Shift+U unites the selected shapes into one path",
      // The circle lies inside the rectangle, so the outline is the rectangle's.
      united.includes('<path id="back" fill="#cbd5e1" d="M10 10H90V90H10Z"/>') &&
        !united.includes("<circle"),
      united.replace(/\s+/g, " ").slice(0, 200),
    );
    await screenshot("union");
    await press(vs.page, "z", [MOD]);
    await sleep(900);
    check(
      "undo restores the shapes in one step",
      (await codeText(studio)).includes('<circle id="dot"'),
    );
    await press(vs.page, "Escape");

    // Lock and canvas-only hide live in workspace storage, not in the file: lock and hide
    // the circle in Layers, reload the webview, and both are still set.
    const layerButton = (label: string) => `(() => {
      const row = (b) => { let n = b; for (let i = 0; i < 5 && n; i++, n = n.parentElement) { const t = n.textContent; if (t.includes('dot') && !t.includes('back')) return true; } return false; };
      return [...document.querySelectorAll('button[aria-label="${label}"]')].find(row) ?? null;
    })()`;
    // Opens the inspector (Layers is its first tab) unless the layer rows are showing.
    const showLayers = () =>
      studio
        .eval(
          `(() => { if (document.querySelector('button[aria-label$=" element"]')) return; [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Inspector')?.click(); })()`,
        )
        .then(() => sleep(500));
    const textBefore = await codeText(studio);
    await showLayers();
    await studio.eval(`${layerButton("Lock element")}?.click()`);
    await studio.eval(`${layerButton("Hide element")}?.click()`);
    await sleep(900);
    const set = await studio.eval<{ locked: boolean; hidden: boolean }>(
      `({ locked: !!${layerButton("Unlock element")}, hidden: !!${layerButton("Show element")} })`,
    );
    check("Layers locks and hides the circle", set.locked && set.hidden, JSON.stringify(set));
    await studio.release();
    await vs.command("Developer: Reload Webviews");
    // Let the old frame go before looking for the reloaded one.
    await sleep(3000);
    studio = await studioShowing(vs, "dot");
    await sleep(1000);
    await showLayers();
    const kept = await studio.eval<{ locked: boolean; hidden: boolean }>(
      `({ locked: !!${layerButton("Unlock element")}, hidden: !!${layerButton("Show element")} })`,
    );
    check(
      "lock and hide are kept for the document after the webview reloads",
      kept.locked && kept.hidden,
      JSON.stringify(kept),
    );
    check("locking and hiding leave the file unchanged", (await codeText(studio)) === textBefore);
    await screenshot("flags-kept");
    await studio.eval(`${layerButton("Unlock element")}?.click()`);
    await studio.eval(`${layerButton("Show element")}?.click()`);
    await sleep(600);

    // The in-app manual: opens, follows a jump, and reopens at the same place.
    await click(vs.page, await pointIn(studio, 'button[aria-label="Open the manual"]'));
    await sleep(500);
    const opened = await studio.eval<{ chapters: number; select: boolean } | null>(
      `(() => { const d = document.querySelector('[role=dialog][aria-label=Manual]'); return d ? { chapters: d.querySelectorAll('section[data-anchor=chapter]').length, select: !!d.querySelector('select') } : null; })()`,
    );
    check(
      "the manual opens in the studio",
      !!opened && opened.chapters >= 8,
      JSON.stringify(opened),
    );
    await studio.eval(
      `(() => { const d = document.querySelector('[role=dialog][aria-label=Manual]'); const s = d.querySelector('select'); if (s) { s.value = 'layers-lock-hide'; s.dispatchEvent(new Event('change', { bubbles: true })); } else { [...d.querySelectorAll('nav button')].find((b) => b.textContent.endsWith('Layers')).click(); } })()`,
    );
    // Wait for the smooth scroll to settle (two equal readings in a row).
    const manualScrollTop = () =>
      studio.eval<number>(
        `document.querySelector('[role=dialog][aria-label=Manual] [tabindex="-1"]').scrollTop`,
      );
    let before = -1;
    for (let i = 0; i < 30; i++) {
      await sleep(200);
      const now = await manualScrollTop();
      if (now === before) break;
      before = now;
    }
    await screenshot("manual");
    await click(vs.page, await pointIn(studio, 'button[aria-label="Close the manual"]'));
    await sleep(300);
    await click(vs.page, await pointIn(studio, 'button[aria-label="Open the manual"]'));
    await sleep(500);
    const after = await studio.eval<number>(
      `document.querySelector('[role=dialog][aria-label=Manual] [tabindex="-1"]').scrollTop`,
    );
    check(
      "the manual reopens where the reader left off",
      before > 0 && Math.abs(after - before) < 2,
      `${Math.round(before)} -> ${Math.round(after)}`,
    );
    await press(vs.page, "Escape");

    // Leave nothing unsaved: closing the editors would ask.
    await press(vs.page, "s", [MOD]);
    await sleep(800);
  },
};

export default scenario;
