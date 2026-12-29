/**
 * A small Chrome DevTools Protocol client for driving VS Code (Electron).
 *
 * VS Code renders webviews in out-of-process iframes that Playwright's Electron driver does not
 * attach to, but they are listed as CDP targets. This evaluates inside a webview's content frame
 * and sends real input events to the workbench window, which Chromium routes into the focused
 * frame exactly like user input.
 */

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

// oxlint-disable-next-line typescript/no-explicit-any -- protocol results are untyped JSON
export type Json = any;

export class CdpSession {
  private readonly socket: WebSocket;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly listeners = new Map<string, ((params: Json) => void)[]>();

  private constructor(socket: WebSocket) {
    this.socket = socket;
    socket.addEventListener("message", (event) => {
      const msg = JSON.parse(String(event.data)) as Json;
      if (msg.id !== undefined) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) p?.reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else p?.resolve(msg.result);
      } else if (msg.method) {
        for (const listener of this.listeners.get(msg.method) ?? []) listener(msg.params);
      }
    });
  }

  static async connect(url: string): Promise<CdpSession> {
    const socket = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
      setTimeout(() => reject(new Error(`no connection to ${url}`)), 10_000);
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error(`cannot connect to ${url}`)), {
        once: true,
      });
    });
    return new CdpSession(socket);
  }

  /** Sends a command; a target that goes away mid-call never answers, so give up after `ms`. */
  send(method: string, params: Record<string, unknown> = {}, ms = 15_000): Promise<Json> {
    const id = this.nextId++;
    this.socket.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method} got no answer in ${ms} ms`));
      }, ms);
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
    });
  }

  on(method: string, listener: (params: Json) => void): void {
    this.listeners.set(method, [...(this.listeners.get(method) ?? []), listener]);
  }

  close(): void {
    this.socket.close();
  }
}

export interface CdpTarget {
  id: string;
  type: string;
  url: string;
  webSocketDebuggerUrl: string;
}

export async function listTargets(port: number): Promise<CdpTarget[]> {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`);
  return (await res.json()) as CdpTarget[];
}

/** Runs `expression` in an execution context and returns its JSON value. */
export async function evaluateIn<T = Json>(
  session: CdpSession,
  contextId: number,
  expression: string,
): Promise<T> {
  const result = await session.send("Runtime.evaluate", {
    expression,
    contextId,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails)
    throw new Error(result.exceptionDetails.exception?.description ?? "evaluation failed");
  return result.result.value as T;
}

/** An execution context in the innermost frame of a target: a webview's content. */
export async function contentContext(session: CdpSession): Promise<number> {
  await session.send("Page.enable");
  const { frameTree } = await session.send("Page.getFrameTree");
  let frame = frameTree;
  while (frame.childFrames?.length) frame = frame.childFrames[0];
  const world = await session.send("Page.createIsolatedWorld", {
    frameId: frame.frame.id,
    worldName: "smoke",
    grantUniveralAccess: true,
  });
  return world.executionContextId as number;
}

/**
 * Every key a smoke test may press. A key missing here can't be sent, so add it before using
 * it (with its `code` and Windows virtual key code).
 */
const KEYS = {
  a: { code: "KeyA", key: "a", keyCode: 65 },
  p: { code: "KeyP", key: "p", keyCode: 80 },
  P: { code: "KeyP", key: "P", keyCode: 80 },
  s: { code: "KeyS", key: "s", keyCode: 83 },
  y: { code: "KeyY", key: "y", keyCode: 89 },
  z: { code: "KeyZ", key: "z", keyCode: 90 },
  Z: { code: "KeyZ", key: "Z", keyCode: 90 },
  Enter: { code: "Enter", key: "Enter", keyCode: 13 },
  End: { code: "End", key: "End", keyCode: 35 },
  Escape: { code: "Escape", key: "Escape", keyCode: 27 },
} as const;
export type Key = keyof typeof KEYS;

const MODIFIERS = { Alt: 1, Control: 2, Meta: 4, Shift: 8 } as const;
export type Modifier = keyof typeof MODIFIERS;

/** Presses a key with modifiers, e.g. press(session, "z", ["Control"]). */
export async function press(
  session: CdpSession,
  name: Key,
  modifiers: Modifier[] = [],
): Promise<void> {
  const k = KEYS[name];
  const mask = modifiers.reduce((m, mod) => m | MODIFIERS[mod], 0);
  const base = { modifiers: mask, code: k.code, key: k.key, windowsVirtualKeyCode: k.keyCode };
  const text = mask === 0 && name === "Enter" ? "\r" : undefined;
  await session.send("Input.dispatchKeyEvent", { type: "keyDown", ...base, text });
  await session.send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
}

/** Types text as one input (an IME commit), into whatever has focus. */
export async function typeText(session: CdpSession, text: string): Promise<void> {
  await session.send("Input.insertText", { text });
}

export async function click(session: CdpSession, at: { x: number; y: number }): Promise<void> {
  const mouse = (type: string, buttons: number) =>
    session.send("Input.dispatchMouseEvent", {
      type,
      x: at.x,
      y: at.y,
      button: "left",
      buttons,
      clickCount: type === "mouseMoved" ? 0 : 1,
    });
  await mouse("mouseMoved", 0);
  await mouse("mousePressed", 1);
  await mouse("mouseReleased", 0);
}
