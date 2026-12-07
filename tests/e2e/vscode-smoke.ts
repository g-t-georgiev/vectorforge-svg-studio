/**
 * Smoke test of the extension in a real VS Code window.
 *
 * Launches the downloaded VS Code (the one `test:extension` uses) with the built extension
 * and remote debugging, then drives it over the DevTools protocol (see cdp.ts): the
 * "make default editor" prompt, rendering under the real webview CSP, a canvas drag,
 * undo/redo through VS Code, typing, save, PNG/SVG export through VS Code's save dialog,
 * and the dark, light and high-contrast themes. Screenshots go to test-results/vscode-smoke/.
 *
 * Run: bun run test:smoke   (builds the extension first)
 */
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { downloadAndUnzipVSCode } from '@vscode/test-electron';
import {
  CdpSession,
  click,
  contentContext,
  drag,
  evaluateIn,
  listTargets,
  press,
  typeText,
} from './cdp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const EXTENSION = path.join(ROOT, 'dist-extension', 'unpacked');
const OUT = path.join(ROOT, 'test-results', 'vscode-smoke');
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const VIEW_TYPE = 'vectorforge.svgStudio';

const SAMPLE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect id="back" x="10" y="10" width="80" height="80" fill="#cbd5e1"/>
  <circle id="dot" cx="50" cy="50" r="15" fill="#2563eb"/>
</svg>
`;

interface Result {
  name: string;
  ok: boolean;
  detail?: string;
}
const results: Result[] = [];

function check(name: string, ok: boolean, detail?: string) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor<T>(
  probe: () => Promise<T | null | undefined | false>,
  timeoutMs = 20000,
): Promise<T> {
  const start = Date.now();
  for (;;) {
    try {
      const value = await probe();
      if (value) return value;
    } catch {
      // Targets come and go while VS Code starts; keep probing.
    }
    if (Date.now() - start > timeoutMs) throw new Error('timed out');
    await sleep(250);
  }
}

interface Studio {
  session: CdpSession;
  ctx: number;
  /** Offset of the studio's frame in the workbench window. */
  origin: { x: number; y: number };
  logs: string[];
}

class VsCode {
  private constructor(
    private readonly child: ChildProcess,
    readonly page: CdpSession,
    readonly pageCtx: number,
    readonly port: number,
  ) {}

  static async launch(port: number, profile: string, workspace: string, file: string) {
    const executablePath = await downloadAndUnzipVSCode('stable');
    const child = spawn(
      executablePath,
      [
        `--remote-debugging-port=${port}`,
        `--extensionDevelopmentPath=${EXTENSION}`,
        `--user-data-dir=${profile}`,
        `--extensions-dir=${path.join(profile, 'extensions')}`,
        '--disable-extensions',
        '--skip-welcome',
        '--skip-release-notes',
        '--disable-workspace-trust',
        '--new-window',
        workspace,
        file,
      ],
      { stdio: 'ignore' },
    );
    const target = await waitFor(
      async () => (await listTargets(port)).find((t) => t.type === 'page'),
      60000,
    );
    const page = await CdpSession.connect(target.webSocketDebuggerUrl);
    await page.send('Runtime.enable');
    const ctx = await contentContext(page);
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 1400,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    return new VsCode(child, page, ctx, port);
  }

  /** Runs an expression in the workbench window. */
  workbench<T = any>(expression: string): Promise<T> {
    return evaluateIn(this.page, this.pageCtx, expression);
  }

  async studio(timeoutMs = 30000): Promise<Studio> {
    return waitFor(async () => {
      for (const target of (await listTargets(this.port)).filter((t) => t.type === 'iframe')) {
        const session = await CdpSession.connect(target.webSocketDebuggerUrl);
        const logs: string[] = [];
        session.on('Log.entryAdded', (p) => logs.push(`${p.entry.level}: ${p.entry.text}`));
        await session.send('Log.enable');
        const ctx = await contentContext(session);
        const ok = await evaluateIn(
          session,
          ctx,
          `!!document.querySelector('.vf-studio [role=application]')`,
        );
        if (!ok) {
          session.close();
          continue;
        }
        const id = new URL(target.url).searchParams.get('id');
        const outer = await this.workbench<{ x: number; y: number } | null>(`(() => {
          const frame = [...document.querySelectorAll('iframe')].find((f) => f.src.includes(${JSON.stringify(id)}));
          const r = frame?.getBoundingClientRect();
          return r ? { x: r.left, y: r.top } : null;
        })()`);
        const { frameTree } = await session.send('Page.getFrameTree');
        const outerWorld = await session.send('Page.createIsolatedWorld', {
          frameId: frameTree.frame.id,
        });
        const inner = await evaluateIn(
          session,
          outerWorld.executionContextId,
          `(() => { const r = document.getElementById('active-frame')?.getBoundingClientRect(); return r ? { x: r.left, y: r.top } : { x: 0, y: 0 }; })()`,
        );
        if (!outer) return null;
        return { session, ctx, origin: { x: outer.x + inner.x, y: outer.y + inner.y }, logs };
      }
      return null;
    }, timeoutMs);
  }

  async screenshot(name: string) {
    const { data } = await this.page.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
  }

  async runCommand(title: string) {
    await press(this.page, 'p', [MOD, 'Shift']);
    await sleep(500);
    await typeText(this.page, title);
    await sleep(700);
    await press(this.page, 'Enter');
  }

  async close() {
    this.page.close();
    this.child.kill();
    await sleep(1500);
  }
}

async function inStudio<T = any>(studio: Studio, expression: string): Promise<T> {
  return evaluateIn(studio.session, studio.ctx, expression);
}

async function codeText(studio: Studio): Promise<string> {
  return inStudio(
    studio,
    `[...document.querySelectorAll('.cm-content .cm-line')].map((l) => l.textContent).join('\\n')`,
  );
}

/** Center of an element in the studio, in workbench window coordinates. */
async function centerOf(studio: Studio, selector: string): Promise<{ x: number; y: number }> {
  const r = await inStudio<{ x: number; y: number }>(
    studio,
    `(() => {
      const stage = document.querySelector('[role=application]');
      const shadow = [...stage.querySelectorAll('div')].map((d) => d.shadowRoot).find(Boolean);
      const el = shadow?.querySelector(${JSON.stringify(selector)}) ?? document.querySelector(${JSON.stringify(selector)});
      const b = el.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    })()`,
  );
  return { x: studio.origin.x + r.x, y: studio.origin.y + r.y };
}

function profileFor(theme: string, associate: boolean): string {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'vf-smoke-profile-'));
  fs.mkdirSync(path.join(profile, 'User'), { recursive: true });
  const settings: Record<string, unknown> = {
    'workbench.colorTheme': theme,
    // VS Code's own save dialog instead of the OS one, so it can be driven.
    'files.simpleDialog.enable': true,
    'workbench.startupEditor': 'none',
    'window.restoreWindows': 'none',
    'security.workspace.trust.enabled': false,
    'update.mode': 'none',
    'telemetry.telemetryLevel': 'off',
    'chat.disableAIFeatures': true,
    'workbench.secondarySideBar.defaultVisibility': 'hidden',
  };
  if (associate) settings['workbench.editorAssociations'] = { '*.svg': VIEW_TYPE };
  fs.writeFileSync(path.join(profile, 'User', 'settings.json'), JSON.stringify(settings, null, 2));
  return profile;
}

const dotLine = (t: string) =>
  t
    .split('\n')
    .find((l) => l.includes('id="dot"'))
    ?.trim();

async function run(label: string, theme: string, port: number, full: boolean) {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'vf-smoke-ws-'));
  const file = path.join(workspace, 'sample.svg');
  fs.writeFileSync(file, SAMPLE);
  // The full run starts like a fresh install: no association, so the prompt can be tested.
  const profile = profileFor(theme, !full);
  let vscode: VsCode | null = null;
  try {
    vscode = await VsCode.launch(port, profile, workspace, file);
    const vs = vscode;

    if (full) {
      // Fresh install: Image Preview opens .svg; opening the studio offers to become default.
      await sleep(4000);
      await vs.runCommand('SVG Studio: Open Split Preview');
      const toast = await waitFor(
        () =>
          vs.workbench<boolean>(
            `[...document.querySelectorAll('.notification-toast')].some((t) => t.textContent.includes('SVG Studio by default'))`,
          ),
        20000,
      ).catch(() => false);
      check('offers to become the default .svg editor', toast);
      await vs.screenshot(`${label}-0-default-prompt`);
      if (toast) {
        const button = await vs.workbench<{ x: number; y: number }>(`(() => {
          const b = [...document.querySelectorAll('.notification-toast .monaco-button')].find((x) => x.textContent.includes('Make Default'));
          const r = b.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        })()`);
        await click(vs.page, button);
        const saved = await waitFor(async () => {
          const s = fs.readFileSync(path.join(profile, 'User', 'settings.json'), 'utf8');
          return s.includes(VIEW_TYPE);
        }, 10000).catch(() => false);
        check('"Make Default" writes the editor association', saved);
      }
    }

    let studio = await vs.studio();
    await sleep(1000);
    await vs.screenshot(`${label}-1-open`);

    const theming = await inStudio(
      studio,
      `(() => {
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
      })()`,
    );
    check(
      `[${label}] studio and live canvas render`,
      theming.shapes === 2,
      JSON.stringify(theming),
    );
    check(
      `[${label}] colors follow the VS Code theme`,
      !!theming.themeBg && theming.studioBg !== 'rgba(0, 0, 0, 0)',
      `${theming.body}: studio ${theming.studioBg}, theme ${theming.themeBg}, tag ${theming.tagColor}`,
    );

    if (full) {
      // Canvas drag with real mouse input.
      const from = await centerOf(studio, 'circle');
      await drag(vs.page, from, { x: from.x + 60, y: from.y + 30 }, 10);
      await sleep(900);
      const afterDrag = await codeText(studio);
      check('canvas drag edits the document', !afterDrag.includes('cx="50"'), dotLine(afterDrag));
      const dirty = await vs.workbench<number>(`document.querySelectorAll('.tab.dirty').length`);
      check('VS Code marks the document dirty', dirty > 0);
      await vs.screenshot(`${label}-2-dragged`);

      await press(vs.page, 'z', [MOD]);
      await sleep(900);
      const afterUndo = await codeText(studio);
      check(
        'Ctrl+Z from the canvas undoes the drag in one step',
        afterUndo.includes('cx="50" cy="50"'),
        dotLine(afterUndo),
      );
      if (process.platform === 'darwin') await press(vs.page, 'z', ['Meta', 'Shift']);
      else await press(vs.page, 'y', ['Control']);
      await sleep(900);
      const afterRedo = await codeText(studio);
      check('redo re-applies it', afterRedo === afterDrag, dotLine(afterRedo));

      // Typing in the code editor, then undo.
      await click(vs.page, await centerOf(studio, '.cm-content .cm-line:last-child'));
      await press(vs.page, 'End', [MOD]);
      await typeText(vs.page, '<!--typed-->');
      await sleep(700);
      check(
        'typing in the code editor reaches the document',
        (await codeText(studio)).includes('<!--typed-->'),
      );
      await press(vs.page, 'z', [MOD]);
      await sleep(900);
      check(
        'Ctrl+Z in the code editor undoes the typing',
        !(await codeText(studio)).includes('<!--typed-->'),
      );

      // Save.
      await press(vs.page, 's', [MOD]);
      await sleep(1200);
      const onDisk = fs.readFileSync(file, 'utf8');
      check(
        'Ctrl+S saves the canvas edit',
        onDisk.includes('id="dot"') && !onDisk.includes('cx="50"'),
        dotLine(onDisk),
      );
      check('the rest of the file is unchanged', onDisk.split('\n')[1] === SAMPLE.split('\n')[1]);

      // Export through VS Code's save dialog (simple dialog: Enter accepts the proposal).
      for (const [title, expected] of [
        ['Export PNG at 2x', 'sample@2x.png'],
        ['Export SVG copy', 'sample-copy.svg'],
      ] as const) {
        await click(vs.page, await centerOf(studio, `button[title="${title}"]`));
        const proposed = await waitFor(
          () =>
            vs.workbench<string>(
              `(() => { const i = document.querySelector('.quick-input-widget input'); return i && i.offsetParent ? i.value : ''; })()`,
            ),
          10000,
        ).catch(() => '');
        await vs.screenshot(`${label}-3-${expected}`);
        await press(vs.page, 'Enter');
        const target = path.join(workspace, expected);
        const written = await waitFor(async () => fs.existsSync(target), 10000).catch(() => false);
        check(
          `${title} saves ${expected} via VS Code's dialog`,
          written,
          `proposed ${path.basename(proposed) || 'nothing'}`,
        );
        await press(vs.page, 'Escape');
      }
      const png = path.join(workspace, 'sample@2x.png');
      if (fs.existsSync(png)) {
        check(
          'the exported PNG is a PNG',
          fs.readFileSync(png).subarray(1, 4).toString() === 'PNG',
        );
      }
      check(
        'the source file was not overwritten by an export',
        fs.readFileSync(file, 'utf8') === onDisk,
      );

      // Multi-selection: select all, group, ungroup. VS Code binds these keys too (Select
      // All, Go to Line, Source Control); the canvas must keep them to itself. A click on
      // the back rectangle (clear of the tool rail and the circle) focuses the canvas.
      const corner = await inStudio<{ x: number; y: number }>(
        studio,
        `(() => { const stage = document.querySelector('[role=application]'); const back = [...stage.querySelectorAll('div')].map((d) => d.shadowRoot).find(Boolean).querySelector('#back'); const r = back.getBoundingClientRect(); return { x: r.right - r.width * 0.1, y: r.bottom - r.height * 0.1 }; })()`,
      );
      await click(vs.page, { x: studio.origin.x + corner.x, y: studio.origin.y + corner.y });
      await press(vs.page, 'a', [MOD]);
      await sleep(300);
      const selected = await inStudio<string>(
        studio,
        `document.body.innerText.match(/[0-9]+ elements/)?.[0] ?? ''`,
      );
      check('Ctrl+A on the canvas selects both shapes', selected === '2 elements', selected);
      await press(vs.page, 'g', [MOD]);
      await sleep(900);
      const grouped = await codeText(studio);
      const quickInput = await vs.workbench<boolean>(
        `(() => { const w = document.querySelector('.quick-input-widget'); return !!w && w.offsetParent !== null; })()`,
      );
      check(
        'Ctrl+G groups the selection (and VS Code does not open Go to Line)',
        /<g>\s*<rect id="back"[^]*<circle id="dot"[^]*<\/g>/.test(grouped) && !quickInput,
        quickInput ? 'quick input opened' : grouped.replace(/\s+/g, ' ').slice(0, 160),
      );
      await press(vs.page, 'g', [MOD, 'Shift']);
      await sleep(900);
      const ungrouped = await codeText(studio);
      const scm = await vs.workbench<boolean>(
        `!!document.querySelector('.part.sidebar')?.offsetParent && /source control/i.test(document.querySelector('.part.sidebar .composite.title')?.textContent ?? '')`,
      );
      check(
        'Ctrl+Shift+G ungroups (and VS Code does not switch to Source Control)',
        !ungrouped.includes('<g>') && ungrouped.includes('<rect id="back"') && !scm,
        scm ? 'Source Control opened' : ungrouped.replace(/\s+/g, ' ').slice(0, 160),
      );
      await vs.screenshot(`${label}-3-multi`);

      // Text tool: T, click, type, Enter. The letters typed into the field (t, v) are also
      // tool keys; they must reach the field, not the canvas or VS Code.
      await press(vs.page, 't');
      await click(vs.page, { x: studio.origin.x + corner.x, y: studio.origin.y + corner.y });
      await sleep(300);
      await typeText(vs.page, 'Tv label & more');
      await press(vs.page, 'Enter');
      await sleep(900);
      const withText = await codeText(studio);
      check(
        'the Text tool places typed text',
        /<text [^>]*font-size="[0-9.]+"[^>]*>Tv label &amp; more<\/text>/.test(withText),
        withText.match(/<text[^]*?<\/text>/)?.[0] ?? withText.replace(/\s+/g, ' ').slice(-160),
      );
      await vs.screenshot(`${label}-3-text`);
      await press(vs.page, 'z', [MOD]);
      await sleep(900);
      check('undo removes the new text in one step', !(await codeText(studio)).includes('<text'));

      // Gradient tool: G, then a drag across the back rectangle gives it a new gradient
      // (and <defs>, which the sample does not have); one undo removes both.
      await press(vs.page, 'g');
      const at = { x: studio.origin.x + corner.x, y: studio.origin.y + corner.y };
      await drag(vs.page, { x: at.x - 60, y: at.y }, { x: at.x, y: at.y - 20 }, 8);
      await sleep(900);
      const withGradient = await codeText(studio);
      check(
        'the Gradient tool adds a gradient by dragging across a shape',
        /<defs>\s*<linearGradient id="linear-gradient-1"[^]*<stop offset="0" stop-color="#cbd5e1"\/>[^]*<\/defs>/.test(
          withGradient,
        ) && withGradient.includes('fill="url(#linear-gradient-1)"'),
        withGradient.replace(/\s+/g, ' ').slice(0, 220),
      );
      await vs.screenshot(`${label}-3-gradient`);
      await press(vs.page, 'z', [MOD]);
      await sleep(900);
      const undone = await codeText(studio);
      check(
        'undo removes the gradient in one step',
        !undone.includes('<defs>') && undone.includes('fill="#cbd5e1"'),
      );
      await press(vs.page, 'Escape');

      // Boolean operations: select both shapes, Alt+Shift+U unites them into the back
      // rectangle (a path keeping its id and fill); one undo brings the circle back.
      await click(vs.page, { x: studio.origin.x + corner.x, y: studio.origin.y + corner.y });
      await press(vs.page, 'a', [MOD]);
      await sleep(300);
      await press(vs.page, 'u', ['Alt', 'Shift']);
      await sleep(900);
      const united = await codeText(studio);
      check(
        'Alt+Shift+U unites the selected shapes into one path',
        // The circle lies inside the rectangle, so the outline is the rectangle's.
        united.includes('<path id="back" fill="#cbd5e1" d="M10 10H90V90H10Z"/>') &&
          !united.includes('<circle'),
        united.replace(/\s+/g, ' ').slice(0, 200),
      );
      await vs.screenshot(`${label}-3-union`);
      await press(vs.page, 'z', [MOD]);
      await sleep(900);
      check(
        'undo restores the shapes in one step',
        (await codeText(studio)).includes('<circle id="dot"'),
      );
      await press(vs.page, 'Escape');

      // Lock and canvas-only hide live in workspace storage, not in the file: lock and hide
      // the circle in Layers, reload the webview, and both are still set.
      const layerButton = (label: string) => `(() => {
        const row = (b) => { let n = b; for (let i = 0; i < 5 && n; i++, n = n.parentElement) { const t = n.textContent; if (t.includes('dot') && !t.includes('back')) return true; } return false; };
        return [...document.querySelectorAll('button[aria-label="${label}"]')].find(row) ?? null;
      })()`;
      // Opens the inspector (Layers is its first tab) unless the layer rows are showing.
      const showLayers = () =>
        inStudio(
          studio,
          `(() => { if (document.querySelector('button[aria-label$=" element"]')) return; [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Inspector')?.click(); })()`,
        ).then(() => sleep(500));
      const textBefore = await codeText(studio);
      await showLayers();
      await inStudio(studio, `${layerButton('Lock element')}?.click()`);
      await inStudio(studio, `${layerButton('Hide element')}?.click()`);
      await sleep(900);
      const set = await inStudio<{ locked: boolean; hidden: boolean }>(
        studio,
        `({ locked: !!${layerButton('Unlock element')}, hidden: !!${layerButton('Show element')} })`,
      );
      check('Layers locks and hides the circle', set.locked && set.hidden, JSON.stringify(set));
      studio.session.close();
      await vs.runCommand('Developer: Reload Webviews');
      // Let the old frame go before looking for the reloaded one.
      await sleep(3000);
      studio = await vs.studio();
      await sleep(1000);
      await showLayers();
      const kept = await inStudio<{ locked: boolean; hidden: boolean }>(
        studio,
        `({ locked: !!${layerButton('Unlock element')}, hidden: !!${layerButton('Show element')} })`,
      );
      check(
        'lock and hide are kept for the document after the webview reloads',
        kept.locked && kept.hidden,
        JSON.stringify(kept),
      );
      check('locking and hiding leave the file unchanged', (await codeText(studio)) === textBefore);
      await vs.screenshot(`${label}-3-flags-kept`);
      await inStudio(studio, `${layerButton('Unlock element')}?.click()`);
      await inStudio(studio, `${layerButton('Show element')}?.click()`);
      await sleep(600);
    }

    if (full) {
      // The in-app manual: opens, follows a jump, and reopens at the same place.
      await click(vs.page, await centerOf(studio, 'button[aria-label="Open the manual"]'));
      await sleep(500);
      const opened = await inStudio<{ chapters: number; select: boolean } | null>(
        studio,
        `(() => { const d = document.querySelector('[role=dialog][aria-label=Manual]'); return d ? { chapters: d.querySelectorAll('section[data-anchor=chapter]').length, select: !!d.querySelector('select') } : null; })()`,
      );
      check(
        'the manual opens in the studio',
        !!opened && opened.chapters >= 8,
        JSON.stringify(opened),
      );
      await inStudio(
        studio,
        `(() => { const d = document.querySelector('[role=dialog][aria-label=Manual]'); const s = d.querySelector('select'); if (s) { s.value = 'layers-lock-hide'; s.dispatchEvent(new Event('change', { bubbles: true })); } else { [...d.querySelectorAll('nav button')].find((b) => b.textContent.endsWith('Layers')).click(); } })()`,
      );
      // Wait for the smooth scroll to settle (two equal readings in a row).
      const manualScrollTop = () =>
        inStudio<number>(
          studio,
          `document.querySelector('[role=dialog][aria-label=Manual] [tabindex="-1"]').scrollTop`,
        );
      let before = -1;
      for (let i = 0; i < 30; i++) {
        await sleep(200);
        const now = await manualScrollTop();
        if (now === before) break;
        before = now;
      }
      await vs.screenshot(`${label}-4-manual`);
      await click(vs.page, await centerOf(studio, 'button[aria-label="Close the manual"]'));
      await sleep(300);
      await click(vs.page, await centerOf(studio, 'button[aria-label="Open the manual"]'));
      await sleep(500);
      const after = await inStudio<number>(
        studio,
        `document.querySelector('[role=dialog][aria-label=Manual] [tabindex="-1"]').scrollTop`,
      );
      check(
        'the manual reopens where the reader left off',
        before > 0 && Math.abs(after - before) < 2,
        `${Math.round(before)} -> ${Math.round(after)}`,
      );
      await press(vs.page, 'Escape');
    }

    const csp = studio.logs.filter((l) => /Content Security Policy|Refused to/i.test(l));
    check(`[${label}] no CSP violations`, csp.length === 0, csp.slice(0, 2).join(' | '));
    studio.session.close();
  } catch (error) {
    check(`[${label}] run completed`, false, String(error));
    await vscode?.screenshot(`${label}-error`).catch(() => undefined);
  } finally {
    await vscode?.close();
  }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  if (!fs.existsSync(path.join(EXTENSION, 'package.json'))) {
    throw new Error('Build the extension first: bun run build:extension');
  }
  await run('dark', 'Default Dark Modern', 9341, true);
  if (!process.env.SMOKE_DARK_ONLY) {
    await run('light', 'Default Light Modern', 9342, false);
    await run('high-contrast', 'Default High Contrast', 9343, false);
  }
  const failed = results.filter((r) => !r.ok);
  console.log(
    `\n${results.length - failed.length}/${results.length} checks passed. Screenshots: ${path.relative(ROOT, OUT)}`,
  );
  process.exit(failed.length > 0 ? 1 : 0);
}

void main();
