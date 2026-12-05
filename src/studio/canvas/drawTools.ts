/**
 * Geometry for the drawing tools, in the user space of the element the new shape goes
 * into. Pure functions, so the canvas only translates pointer positions.
 */
import { formatNumber } from '../../shared/svgNumber';

export type DrawTool = 'select' | 'rect' | 'ellipse' | 'line' | 'pen' | 'text' | 'gradient';

export interface Point {
  x: number;
  y: number;
}

/** Defaults for new shapes; filled shapes get a fill, open strokes a stroke. */
export const DRAW_FILL = '#60a5fa';
export const DRAW_STROKE = '#2563eb';
/** New text: a font every platform has, and a size of about this many screen pixels. */
export const TEXT_FONT_FAMILY = 'sans-serif';
export const TEXT_SCREEN_PX = 24;

/** A tidy font size (user units) that shows at about TEXT_SCREEN_PX at `scale` px per unit. */
export function textSizeFor(scale: number): number {
  const raw = TEXT_SCREEN_PX / Math.max(scale, 1e-6);
  const step = raw >= 10 ? 1 : raw >= 1 ? 0.5 : 0.01;
  return Math.max(0.01, Math.round(raw / step) * step);
}

export interface NewShape {
  tag: string;
  attrs: Record<string, string>;
}

const f = formatNumber;

/**
 * The shape for a drag from `a` to `b`. `constrain` (Shift) makes squares/circles and
 * snaps lines to 45°; `fromCenter` (Alt) grows boxes around `a`. Returns null for a drag
 * smaller than `minSize`.
 */
export function shapeFromDrag(
  tool: 'rect' | 'ellipse' | 'line',
  a: Point,
  b: Point,
  options: { constrain: boolean; fromCenter: boolean; minSize: number; strokeWidth: number },
): NewShape | null {
  if (tool === 'line') {
    let end = b;
    if (options.constrain) {
      const angle = Math.round(Math.atan2(b.y - a.y, b.x - a.x) / (Math.PI / 4)) * (Math.PI / 4);
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      end = { x: a.x + Math.cos(angle) * len, y: a.y + Math.sin(angle) * len };
    }
    if (Math.hypot(end.x - a.x, end.y - a.y) < options.minSize) return null;
    return {
      tag: 'line',
      attrs: {
        x1: f(a.x),
        y1: f(a.y),
        x2: f(end.x),
        y2: f(end.y),
        stroke: DRAW_STROKE,
        'stroke-width': f(options.strokeWidth),
        'stroke-linecap': 'round',
      },
    };
  }

  let dx = b.x - a.x;
  let dy = b.y - a.y;
  if (options.constrain) {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    dx = Math.sign(dx || 1) * side;
    dy = Math.sign(dy || 1) * side;
  }
  const x1 = options.fromCenter ? a.x - dx : a.x;
  const y1 = options.fromCenter ? a.y - dy : a.y;
  const x2 = a.x + dx;
  const y2 = a.y + dy;
  const x = Math.min(x1, x2);
  const y = Math.min(y1, y2);
  const width = Math.abs(x2 - x1);
  const height = Math.abs(y2 - y1);
  if (width < options.minSize || height < options.minSize) return null;

  if (tool === 'rect') {
    return {
      tag: 'rect',
      attrs: { x: f(x), y: f(y), width: f(width), height: f(height), fill: DRAW_FILL },
    };
  }
  const cx = x + width / 2;
  const cy = y + height / 2;
  if (f(width) === f(height)) {
    return { tag: 'circle', attrs: { cx: f(cx), cy: f(cy), r: f(width / 2), fill: DRAW_FILL } };
  }
  return {
    tag: 'ellipse',
    attrs: { cx: f(cx), cy: f(cy), rx: f(width / 2), ry: f(height / 2), fill: DRAW_FILL },
  };
}

/** A pen anchor; `out` is its outgoing handle, the incoming one mirrors it (smooth). */
export interface PenAnchor {
  p: Point;
  out: Point | null;
}

const mirror = (handle: Point, about: Point): Point => ({
  x: 2 * about.x - handle.x,
  y: 2 * about.y - handle.y,
});

function segment(from: PenAnchor, to: PenAnchor): string {
  const c1 = from.out;
  const c2 = to.out ? mirror(to.out, to.p) : null;
  if (!c1 && !c2) return `L${f(to.p.x)} ${f(to.p.y)}`;
  const a = c1 ?? from.p;
  const b = c2 ?? to.p;
  return `C${f(a.x)} ${f(a.y)} ${f(b.x)} ${f(b.y)} ${f(to.p.x)} ${f(to.p.y)}`;
}

/**
 * Path data for pen anchors: lines between plain anchors, cubic curves where an anchor
 * has a handle. `closed` returns to the first anchor and closes; `cursor` appends a
 * rubber-band segment to the pointer while drawing.
 */
export function penPathData(
  anchors: readonly PenAnchor[],
  closed: boolean,
  cursor?: Point | null,
): string {
  if (anchors.length === 0) return '';
  const parts = [`M${f(anchors[0].p.x)} ${f(anchors[0].p.y)}`];
  for (let i = 1; i < anchors.length; i++) parts.push(segment(anchors[i - 1], anchors[i]));
  if (closed && anchors.length > 2) {
    parts.push(segment(anchors[anchors.length - 1], anchors[0]), 'Z');
  } else if (cursor) {
    parts.push(segment(anchors[anchors.length - 1], { p: cursor, out: null }));
  }
  return parts.join(' ');
}

/** Drops anchors that repeat the previous one (the extra clicks of a double-click). */
export function dedupeAnchors(anchors: readonly PenAnchor[], epsilon: number): PenAnchor[] {
  return anchors.filter(
    (a, i) =>
      i === 0 ||
      Math.hypot(a.p.x - anchors[i - 1].p.x, a.p.y - anchors[i - 1].p.y) > epsilon ||
      a.out !== null,
  );
}
