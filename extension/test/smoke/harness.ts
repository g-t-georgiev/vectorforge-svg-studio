/**
 * The smoke test harness: a real VS Code window with the built extension, driven with real input
 * over the DevTools protocol (cdp.ts). `run.ts` starts one window per theme and runs every
 * `*.smoke.ts` scenario in it.
 *
 * Parallel-safe: each run builds the extension into its own temporary folder, and each window
 * gets a free DevTools port, its own profile and its own workspace, so two runs at once (other
 * checkouts, other agents) never drive each other's windows.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { downloadAndUnzipVSCode } from "@vscode/test-electron";
import {
  CdpSession,
  click,
  contentContext,
  evaluateIn,
  listTargets,
  press,
  typeText,
  type Modifier,
} from "./cdp.ts";

/** Ctrl, or Cmd on macOS. */
export const MOD: Modifier = process.platform === "darwin" ? "Meta" : "Control";

export interface Theme {
  /** Used in check names and screenshot file names. */
  label: string;
  /** `workbench.colorTheme`. */
  name: string;
  /** The class the workbench gets for this kind of theme. */
  workbenchClass: "vs-dark" | "vs" | "hc-black" | "hc-light";
  /** Whether text is light on dark. */
  dark: boolean;
}

/** Dark, light, and both high-contrast themes: high contrast needs borders and focus outlines. */
export const THEMES: Theme[] = [
  { label: "dark", name: "Default Dark Modern", workbenchClass: "vs-dark", dark: true },
  { label: "light", name: "Default Light Modern", workbenchClass: "vs", dark: false },
  { label: "hc-dark", name: "Default High Contrast", workbenchClass: "hc-black", dark: true },
  {
    label: "hc-light",
    name: "Default High Contrast Light",
    workbenchClass: "hc-light",
    dark: false,
  },
];

/** What a scenario gets: the window, the theme, and where to report. */
export interface SmokeContext {
  vs: VsCode;
  theme: Theme;
  /** The first theme runs everything; the others only what depends on the theme. */
  full: boolean;
  /** The workspace folder (on disk), with the scenarios' files in it. */
  workspace: string;
  check: (name: string, ok: boolean, detail?: string) => void;
  screenshot: (step: string) => Promise<void>;
}

/** A `*.smoke.ts` file's default export. */
export interface Scenario {
  name: string;
  /** User settings the window needs, e.g. `workbench.editorAssociations` for a custom editor. */
  settings?: Record<string, unknown>;
  /** Files to put in the workspace before the window opens: relative path → content. */
  files?: Record<string, string>;
  run(context: SmokeContext): Promise<void>;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Polls `probe` until it returns something truthy; errors count as "not yet". */
export async function waitFor<T>(
  probe: () => Promise<T | null | undefined | false>,
  ms = 20_000,
): Promise<T> {
  const start = Date.now();
  for (;;) {
    try {
      const value = await probe();
      if (value) return value;
    } catch {
      // Targets come and go while VS Code starts; keep probing.
    }
    if (Date.now() - start > ms) throw new Error(`timed out after ${ms} ms`);
    await sleep(250);
  }
}

/** A port nothing listens on: a fixed DevTools port would let two runs drive one window. */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}

/** Relative luminance (0 dark … 1 light) of a CSS `rgb()` colour. */
export function luminance(color: string): number {
  const [r, g, b] = (color.match(/[\d.]+/g) ?? ["0", "0", "0"]).map(Number);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/** A fresh profile: the theme, the scenarios' settings, and nothing that pops up. */
export function makeProfile(theme: Theme, settings: Record<string, unknown>): string {
  const profile = mkdtempSync(join(tmpdir(), "smoke-profile-"));
  mkdirSync(join(profile, "User"), { recursive: true });
  const all = {
    "workbench.colorTheme": theme.name,
    "workbench.startupEditor": "none",
    "window.restoreWindows": "none",
    "security.workspace.trust.enabled": false,
    "update.mode": "none",
    "telemetry.telemetryLevel": "off",
    "chat.disableAIFeatures": true,
    "workbench.secondarySideBar.defaultVisibility": "hidden",
    "workbench.tips.enabled": false,
    "extensions.ignoreRecommendations": true,
    "files.simpleDialog.enable": true,
    ...settings,
  };
  writeFileSync(join(profile, "User", "settings.json"), JSON.stringify(all, null, 2));
  return profile;
}

/** A webview's content frame, where it sits in the window, and what it logged. */
export class Webview {
  readonly session: CdpSession;
  readonly ctx: number;
  readonly origin: { x: number; y: number };
  readonly logs: string[];
  /** CSP violations as "directive blocked-URI", from DevTools issues and the page's events. */
  readonly csp: Set<string>;

  constructor(
    session: CdpSession,
    ctx: number,
    origin: { x: number; y: number },
    logs: string[],
    csp: Set<string>,
  ) {
    this.session = session;
    this.ctx = ctx;
    this.origin = origin;
    this.logs = logs;
    this.csp = csp;
  }

  /** Runs an expression in the webview's page. */
  eval<T>(expression: string): Promise<T> {
    return evaluateIn<T>(this.session, this.ctx, expression);
  }

  /**
   * Clicks the element `selector` matches (at `x`, `y` as fractions of its box; the right end by
   * default), with real mouse input through the window, so focus moves into the webview.
   */
  async click(vs: VsCode, selector: string, x = 0.98, y = 0.5): Promise<void> {
    const point = await this.eval<{ x: number; y: number } | null>(`(() => {
      const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect();
      return r ? { x: r.left + r.width * ${x}, y: r.top + r.height * ${y} } : null;
    })()`);
    if (!point) throw new Error(`${selector} is not in the webview`);
    await click(vs.page, { x: this.origin.x + point.x, y: this.origin.y + point.y });
  }

  /** Adds the violations the page saw to `csp` and detaches. */
  async release(): Promise<void> {
    const seen = await this.eval<string[]>(`window.__cspViolations ?? []`).catch(
      () => [] as string[], // A closed webview: its DevTools issues are already in.
    );
    for (const v of seen) this.csp.add(v);
    this.session.close();
  }
}

export class VsCode {
  readonly child: ChildProcess;
  readonly page: CdpSession;
  readonly pageCtx: number;
  readonly port: number;
  readonly screenshots: string;
  /** Every webview a scenario attached to, for the CSP and console checks at the end. */
  readonly webviews: Webview[] = [];

  private constructor(
    child: ChildProcess,
    page: CdpSession,
    pageCtx: number,
    port: number,
    screenshots: string,
  ) {
    this.child = child;
    this.page = page;
    this.pageCtx = pageCtx;
    this.port = port;
    this.screenshots = screenshots;
  }

  /** Starts stable VS Code (downloaded into .vscode-test, like the host tests) on `workspace`. */
  static async launch(options: {
    extension: string;
    profile: string;
    workspace: string;
    screenshots: string;
  }): Promise<VsCode> {
    const executable = await downloadAndUnzipVSCode(process.env.VSCODE_TEST_VERSION || "stable");
    const port = await freePort();
    const child = spawn(
      executable,
      [
        `--remote-debugging-port=${port}`,
        `--extensionDevelopmentPath=${options.extension}`,
        `--user-data-dir=${options.profile}`,
        `--extensions-dir=${join(options.profile, "extensions")}`,
        "--disable-extensions",
        "--skip-welcome",
        "--skip-release-notes",
        "--disable-workspace-trust",
        "--new-window",
        options.workspace,
      ],
      { stdio: "ignore" },
    );
    const target = await waitFor(
      async () => (await listTargets(port)).find((t) => t.type === "page"),
      60_000,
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
    const vs = new VsCode(child, page, ctx, port, options.screenshots);
    await waitFor(() => vs.workbench<boolean>(`!!document.querySelector(".monaco-workbench")`));
    return vs;
  }

  /** Runs an expression in the workbench page. */
  workbench<T>(expression: string): Promise<T> {
    return evaluateIn<T>(this.page, this.pageCtx, expression);
  }

  async screenshot(name: string): Promise<void> {
    const { data } = await this.page.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(this.screenshots, `${name}.png`), Buffer.from(data as string, "base64"));
  }

  /** Runs a command from the Command Palette by its title. */
  async command(title: string): Promise<void> {
    await press(this.page, "P", [MOD, "Shift"]);
    await sleep(600);
    await typeText(this.page, title);
    await sleep(900);
    await press(this.page, "Enter");
    await sleep(600);
  }

  /** Opens a workspace file with Quick Open. */
  async quickOpen(file: string): Promise<void> {
    await press(this.page, "p", [MOD]);
    await sleep(600);
    await typeText(this.page, file);
    await sleep(900);
    await press(this.page, "Enter");
  }

  /**
   * A stable layout before reading coordinates: no side bar, no panel, no notifications ("some
   * extensions are disabled" and the like cover the editor).
   */
  async tidy(): Promise<void> {
    const classes = () =>
      this.workbench<string>(`document.querySelector(".monaco-workbench")?.className ?? ""`);
    // Only what is showing: the palette runs its closest match for a command that is hidden, and
    // that can be the toggle that opens it. Right after start the palette can miss a command, so
    // try again until both are closed.
    for (let attempt = 0; attempt < 4; attempt++) {
      const now = await classes();
      if (now.includes("nosidebar") && now.includes("nopanel")) break;
      if (!now.includes("nosidebar")) await this.command("View: Close Primary Side Bar");
      if (!now.includes("nopanel")) await this.command("View: Hide Panel");
      await sleep(500);
    }
    await this.command("Notifications: Clear All Notifications");
    const after = await classes();
    if (!after.includes("nosidebar") || !after.includes("nopanel"))
      throw new Error(`the side bar or panel is still open: ${after}`);
  }

  /** Number of tabs with unsaved changes. */
  unsavedTabs(): Promise<number> {
    return this.workbench<number>(`document.querySelectorAll(".tab.dirty").length`);
  }

  /** The texts of the notification toasts on screen. */
  notifications(): Promise<string[]> {
    return this.workbench<string[]>(
      `[...document.querySelectorAll(".notification-toast .notification-list-item-message")].map((t) => t.textContent ?? "")`,
    );
  }

  /**
   * The webview whose page makes `predicate` (a JS expression) true, attached for evaluation,
   * input and CSP checks.
   */
  webview(predicate: string, ms = 30_000): Promise<Webview> {
    return waitFor(async () => {
      for (const target of (await listTargets(this.port)).filter((t) => t.type === "iframe")) {
        const session = await CdpSession.connect(target.webSocketDebuggerUrl);
        const logs: string[] = [];
        session.on("Log.entryAdded", (p) => logs.push(`${p.entry.level}: ${p.entry.text}`));
        session.on("Runtime.consoleAPICalled", (p) =>
          logs.push(`${p.type}: ${p.args.map((a: { value?: unknown }) => a.value).join(" ")}`),
        );
        await session.send("Log.enable");
        const ctx = await contentContext(session);
        if (!(await evaluateIn<boolean>(session, ctx, `!!(${predicate})`))) {
          session.close();
          continue;
        }
        const csp = new Set<string>();
        session.on("Audits.issueAdded", (p) => {
          const d = p.issue.details?.contentSecurityPolicyIssueDetails;
          if (p.issue.code !== "ContentSecurityPolicyIssue" || !d) return;
          csp.add(`${d.violatedDirective} ${d.blockedURL ?? d.contentSecurityPolicyViolationType}`);
        });
        // Replays the issues from before we attached, such as the first load.
        await session.send("Audits.enable");
        await evaluateIn(
          session,
          ctx,
          `(() => {
            window.__cspViolations = [];
            document.addEventListener("securitypolicyviolation", (e) =>
              window.__cspViolations.push(\`\${e.effectiveDirective} \${e.blockedURI || "(inline)"}\`),
            );
            return true;
          })()`,
        );
        // The content frame's offset: the webview's iframe in the workbench, then its inner
        // frame in the webview's host page.
        const id = new URL(target.url).searchParams.get("id");
        const outer = await this.workbench<{ x: number; y: number } | null>(`(() => {
          const frame = [...document.querySelectorAll("iframe")].find((f) => f.src.includes(${JSON.stringify(id)}));
          const r = frame?.getBoundingClientRect();
          return r && r.width > 0 ? { x: r.left, y: r.top } : null;
        })()`);
        if (!outer) {
          session.close();
          continue;
        }
        const { frameTree } = await session.send("Page.getFrameTree");
        const host = await session.send("Page.createIsolatedWorld", {
          frameId: frameTree.frame.id,
        });
        const inner = await evaluateIn<{ x: number; y: number }>(
          session,
          host.executionContextId,
          `(() => { const r = document.getElementById("active-frame")?.getBoundingClientRect(); return r ? { x: r.left, y: r.top } : { x: 0, y: 0 }; })()`,
        );
        const webview = new Webview(
          session,
          ctx,
          { x: outer.x + inner.x, y: outer.y + inner.y },
          logs,
          csp,
        );
        this.webviews.push(webview);
        return webview;
      }
      return null;
    }, ms);
  }

  async close(): Promise<void> {
    this.page.close();
    this.child.kill();
    await sleep(1500);
  }
}
