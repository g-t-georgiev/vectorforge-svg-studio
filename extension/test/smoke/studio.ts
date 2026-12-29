/**
 * What the studio's scenarios and the store screenshots share: finding the studio's webview,
 * reading it, and the input the template's cdp.ts does not have (drags, more keys).
 */
import type { CdpSession, Modifier } from "./cdp.ts";
import type { VsCode, Webview } from "./harness.ts";

export const VIEW_TYPE = "vectorforge.svgStudio";

interface Point {
  x: number;
  y: number;
}

const CODE_TEXT = `[...document.querySelectorAll(".cm-content .cm-line")].map((l) => l.textContent).join("\\n")`;

/** The studio showing a file whose code contains `text`. */
export function studioShowing(vs: VsCode, text: string): Promise<Webview> {
  return vs.webview(
    `document.querySelector(".vf-studio [role=application]") && ${CODE_TEXT}.includes(${JSON.stringify(text)})`,
  );
}

/** The document as the studio's code editor shows it. */
export function codeText(studio: Webview): Promise<string> {
  return studio.eval<string>(CODE_TEXT);
}

/**
 * A point in an element (its centre by default), in window coordinates. Looks on the canvas (a
 * shadow root) first, then in the studio around it.
 */
export async function pointIn(studio: Webview, selector: string, x = 0.5, y = 0.5): Promise<Point> {
  const at = await studio.eval<Point | null>(`(() => {
    const stage = document.querySelector("[role=application]");
    const canvas = [...stage.querySelectorAll("div")].map((d) => d.shadowRoot).find(Boolean);
    const selector = ${JSON.stringify(selector)};
    const r = (canvas?.querySelector(selector) ?? document.querySelector(selector))?.getBoundingClientRect();
    return r ? { x: r.left + r.width * ${x}, y: r.top + r.height * ${y} } : null;
  })()`);
  if (!at) throw new Error(`${selector} is not in the studio`);
  return { x: studio.origin.x + at.x, y: studio.origin.y + at.y };
}

/** Drags with the left button, in `steps` moves. */
export async function drag(session: CdpSession, from: Point, to: Point, steps = 8): Promise<void> {
  const mouse = (type: string, at: Point, buttons: number) =>
    session.send("Input.dispatchMouseEvent", {
      type,
      ...at,
      button: "left",
      buttons,
      clickCount: 1,
    });
  await mouse("mouseMoved", from, 0);
  await mouse("mousePressed", from, 1);
  for (let i = 1; i <= steps; i++) {
    const at = (a: number, b: number) => a + ((b - a) * i) / steps;
    await mouse("mouseMoved", { x: at(from.x, to.x), y: at(from.y, to.y) }, 1);
  }
  await mouse("mouseReleased", to, 0);
}

const MODIFIER_BITS: Record<Modifier, number> = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };

/** Presses a letter key with modifiers: the studio's shortcuts use more than cdp.ts lists. */
export async function pressLetter(
  session: CdpSession,
  letter: string,
  modifiers: Modifier[] = [],
): Promise<void> {
  const upper = letter.toUpperCase();
  const event = {
    key: modifiers.includes("Shift") ? upper : letter,
    code: `Key${upper}`,
    windowsVirtualKeyCode: upper.charCodeAt(0),
    nativeVirtualKeyCode: upper.charCodeAt(0),
    modifiers: modifiers.reduce((bits, m) => bits | MODIFIER_BITS[m], 0),
  };
  await session.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...event });
  await session.send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
}
