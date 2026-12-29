/**
 * A minimal Chrome DevTools Protocol client for driving VS Code (Electron).
 *
 * VS Code renders webviews in out-of-process iframes that Playwright's Electron driver does
 * not attach to, but they are listed as CDP targets. This client evaluates inside the
 * webview's inner frame and sends real input events to the workbench window, which
 * Chromium routes into the iframe exactly like user input.
 */

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

export class CdpSession {
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private listeners = new Map<string, Array<(params: any) => void>>();

  private readonly socket: WebSocket;

  private constructor(socket: WebSocket) {
    this.socket = socket;
    socket.addEventListener("message", (event) => {
      const msg = JSON.parse(String(event.data));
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
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error(`cannot connect to ${url}`)), {
        once: true,
      });
    });
    return new CdpSession(socket);
  }

  send<T = any>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const id = this.nextId++;
    this.socket.send(JSON.stringify({ id, method, params }));
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    });
  }

  on(method: string, listener: (params: any) => void) {
    this.listeners.set(method, [...(this.listeners.get(method) ?? []), listener]);
  }

  close() {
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

/** Runs `expression` in a frame's own world and returns its JSON value. */
export async function evaluateIn(session: CdpSession, contextId: number, expression: string) {
  const result = await session.send("Runtime.evaluate", {
    expression,
    contextId,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description ?? "evaluation failed");
  }
  return result.result.value;
}

/** An execution context for the innermost frame of a webview iframe target (the content). */
export async function contentContext(session: CdpSession): Promise<number> {
  await session.send("Page.enable");
  const { frameTree } = await session.send("Page.getFrameTree");
  let frame = frameTree;
  while (frame.childFrames?.length) frame = frame.childFrames[0];
  const world = await session.send("Page.createIsolatedWorld", {
    frameId: frame.frame.id,
    worldName: "vf-smoke",
    grantUniveralAccess: true,
  });
  return world.executionContextId;
}

const KEYS: Record<string, { code: string; key: string; keyCode: number }> = {
  a: { code: "KeyA", key: "a", keyCode: 65 },
  g: { code: "KeyG", key: "g", keyCode: 71 },
  z: { code: "KeyZ", key: "z", keyCode: 90 },
  p: { code: "KeyP", key: "p", keyCode: 80 },
  y: { code: "KeyY", key: "y", keyCode: 89 },
  s: { code: "KeyS", key: "s", keyCode: 83 },
  t: { code: "KeyT", key: "t", keyCode: 84 },
  u: { code: "KeyU", key: "u", keyCode: 85 },
  v: { code: "KeyV", key: "v", keyCode: 86 },
  Enter: { code: "Enter", key: "Enter", keyCode: 13 },
  End: { code: "End", key: "End", keyCode: 35 },
  Escape: { code: "Escape", key: "Escape", keyCode: 27 },
};

const MODIFIERS = { Alt: 1, Control: 2, Meta: 4, Shift: 8 } as const;

/** Presses a key with modifiers, e.g. press(session, 'z', ['Control']). */
export async function press(
  session: CdpSession,
  name: keyof typeof KEYS,
  modifiers: Array<keyof typeof MODIFIERS> = [],
) {
  const k = KEYS[name];
  const mask = modifiers.reduce((m, mod) => m | MODIFIERS[mod], 0);
  const base = { modifiers: mask, code: k.code, key: k.key, windowsVirtualKeyCode: k.keyCode };
  const text = mask === 0 && name === "Enter" ? "\r" : undefined;
  await session.send("Input.dispatchKeyEvent", { type: "keyDown", ...base, text });
  await session.send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
}

export async function typeText(session: CdpSession, text: string) {
  await session.send("Input.insertText", { text });
}

export async function drag(
  session: CdpSession,
  from: { x: number; y: number },
  to: { x: number; y: number },
  steps = 8,
) {
  const mouse = (type: string, x: number, y: number, buttons: number) =>
    session.send("Input.dispatchMouseEvent", {
      type,
      x,
      y,
      button: "left",
      buttons,
      clickCount: type === "mouseMoved" ? 0 : 1,
    });
  await mouse("mouseMoved", from.x, from.y, 0);
  await mouse("mousePressed", from.x, from.y, 1);
  for (let i = 1; i <= steps; i++) {
    await mouse(
      "mouseMoved",
      from.x + ((to.x - from.x) * i) / steps,
      from.y + ((to.y - from.y) * i) / steps,
      1,
    );
  }
  await mouse("mouseReleased", to.x, to.y, 0);
}

export async function click(session: CdpSession, at: { x: number; y: number }) {
  await drag(session, at, at, 1);
}
