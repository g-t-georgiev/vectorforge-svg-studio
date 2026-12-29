/**
 * Drives a downloaded VS Code with the built extension over the DevTools protocol (see
 * cdp.ts). Shared by the smoke test (vscode-smoke.ts) and the Marketplace screenshots
 * (listing-screenshots.ts).
 */
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { downloadAndUnzipVSCode } from "@vscode/test-electron";
import { CdpSession, contentContext, evaluateIn, listTargets, press, typeText } from "./cdp";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const EXTENSION = path.join(ROOT, "dist-extension", "unpacked");
export const SMOKE_OUT = path.join(ROOT, "test-results", "vscode-smoke");
export const MOD = process.platform === "darwin" ? "Meta" : "Control";
export const VIEW_TYPE = "vectorforge.svgStudio";

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function waitFor<T>(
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
    if (Date.now() - start > timeoutMs) throw new Error("timed out");
    await sleep(250);
  }
}

export interface Studio {
  session: CdpSession;
  ctx: number;
  /** Offset of the studio's frame in the workbench window. */
  origin: { x: number; y: number };
  logs: string[];
}

export class VsCode {
  private readonly child: ChildProcess;
  readonly page: CdpSession;
  readonly pageCtx: number;
  readonly port: number;

  private constructor(child: ChildProcess, page: CdpSession, pageCtx: number, port: number) {
    this.child = child;
    this.page = page;
    this.pageCtx = pageCtx;
    this.port = port;
  }

  static async launch(port: number, profile: string, workspace: string, file: string) {
    const executablePath = await downloadAndUnzipVSCode("stable");
    const child = spawn(
      executablePath,
      [
        `--remote-debugging-port=${port}`,
        `--extensionDevelopmentPath=${EXTENSION}`,
        `--user-data-dir=${profile}`,
        `--extensions-dir=${path.join(profile, "extensions")}`,
        "--disable-extensions",
        "--skip-welcome",
        "--skip-release-notes",
        "--disable-workspace-trust",
        "--new-window",
        workspace,
        file,
      ],
      { stdio: "ignore" },
    );
    const target = await waitFor(
      async () => (await listTargets(port)).find((t) => t.type === "page"),
      60000,
    );
    const page = await CdpSession.connect(target.webSocketDebuggerUrl);
    await page.send("Runtime.enable");
    const ctx = await contentContext(page);
    await page.send("Emulation.setDeviceMetricsOverride", {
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
      for (const target of (await listTargets(this.port)).filter((t) => t.type === "iframe")) {
        const session = await CdpSession.connect(target.webSocketDebuggerUrl);
        const logs: string[] = [];
        session.on("Log.entryAdded", (p) => logs.push(`${p.entry.level}: ${p.entry.text}`));
        await session.send("Log.enable");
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
        const id = new URL(target.url).searchParams.get("id");
        const outer = await this.workbench<{ x: number; y: number } | null>(`(() => {
          const frame = [...document.querySelectorAll('iframe')].find((f) => f.src.includes(${JSON.stringify(id)}));
          const r = frame?.getBoundingClientRect();
          return r ? { x: r.left, y: r.top } : null;
        })()`);
        const { frameTree } = await session.send("Page.getFrameTree");
        const outerWorld = await session.send("Page.createIsolatedWorld", {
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

  /** Saves a screenshot of the window as <dir>/<name>.png (dir defaults to the smoke test's). */
  async screenshot(name: string, dir = SMOKE_OUT) {
    const { data } = await this.page.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(dir, `${name}.png`), Buffer.from(data, "base64"));
  }

  async runCommand(title: string) {
    await press(this.page, "p", [MOD, "Shift"]);
    await sleep(500);
    await typeText(this.page, title);
    await sleep(700);
    await press(this.page, "Enter");
  }

  async close() {
    this.page.close();
    this.child.kill();
    await sleep(1500);
  }
}

export async function inStudio<T = any>(studio: Studio, expression: string): Promise<T> {
  return evaluateIn(studio.session, studio.ctx, expression);
}

export async function codeText(studio: Studio): Promise<string> {
  return inStudio(
    studio,
    `[...document.querySelectorAll('.cm-content .cm-line')].map((l) => l.textContent).join('\\n')`,
  );
}

/** Center of an element in the studio, in workbench window coordinates. */
export async function centerOf(
  studio: Studio,
  selector: string,
): Promise<{ x: number; y: number }> {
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

export function profileFor(theme: string, associate: boolean): string {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "vf-smoke-profile-"));
  fs.mkdirSync(path.join(profile, "User"), { recursive: true });
  const settings: Record<string, unknown> = {
    "workbench.colorTheme": theme,
    // VS Code's own save dialog instead of the OS one, so it can be driven.
    "files.simpleDialog.enable": true,
    "workbench.startupEditor": "none",
    "window.restoreWindows": "none",
    "security.workspace.trust.enabled": false,
    "update.mode": "none",
    "telemetry.telemetryLevel": "off",
    "chat.disableAIFeatures": true,
    "workbench.secondarySideBar.defaultVisibility": "hidden",
  };
  if (associate) settings["workbench.editorAssociations"] = { "*.svg": VIEW_TYPE };
  fs.writeFileSync(path.join(profile, "User", "settings.json"), JSON.stringify(settings, null, 2));
  return profile;
}
