/**
 * Screen-space helpers for the canvas: element outlines and handles, selection rules over
 * path ids, and smart-guide snapping. Everything here works in stage pixels (relative to
 * the stage's top-left corner) unless a name says otherwise.
 */
import type { Box, Vec } from '../../shared/svgTransform';

export interface Point {
  x: number;
  y: number;
}

/** Linear part of `m` inverted and applied to a vector (ignores translation). */
export function inverseVector(m: DOMMatrixReadOnly, v: Vec): Vec {
  const p = new DOMPoint(v.x, v.y, 0, 0).matrixTransform(m.inverse());
  return { x: p.x, y: p.y };
}

export function applyVector(m: DOMMatrixReadOnly, v: Vec): Vec {
  const p = new DOMPoint(v.x, v.y, 0, 0).matrixTransform(m);
  return { x: p.x, y: p.y };
}

export function toLocal(m: DOMMatrixReadOnly, clientX: number, clientY: number): Point {
  const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
  return { x: p.x, y: p.y };
}

export function localBox(el: Element): Box | null {
  if (!(el instanceof SVGGraphicsElement)) return null;
  try {
    const b = el.getBBox();
    return { x: b.x, y: b.y, width: b.width, height: b.height };
  } catch {
    return null;
  }
}

/** A point at fractions (u, v) of a local box, mapped to stage pixels. */
export function boxPoint(
  box: Box,
  ctm: DOMMatrixReadOnly,
  stage: DOMRect,
  u: number,
  v: number,
): Point {
  const p = new DOMPoint(box.x + box.width * u, box.y + box.height * v).matrixTransform(ctm);
  return { x: p.x - stage.left, y: p.y - stage.top };
}

export function polygonPoints(points: Point[]): string {
  return points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

/** Resize handles as fractions of the box; the key doubles as the handle's id. */
export const RESIZE_HANDLES = [
  { key: 'nw', u: 0, v: 0 },
  { key: 'n', u: 0.5, v: 0 },
  { key: 'ne', u: 1, v: 0 },
  { key: 'e', u: 1, v: 0.5 },
  { key: 'se', u: 1, v: 1 },
  { key: 's', u: 0.5, v: 1 },
  { key: 'sw', u: 0, v: 1 },
  { key: 'w', u: 0, v: 0.5 },
] as const;

export type ResizeHandleKey = (typeof RESIZE_HANDLES)[number]['key'];

/**
 * The new local box while dragging a resize handle to `p` (local coordinates). The
 * opposite side stays put; with `keepAspect` the box scales uniformly. Sides never cross
 * (the box keeps a minimum size instead of flipping).
 */
export function resizeBox(
  from: Box,
  handle: ResizeHandleKey,
  p: Point,
  keepAspect: boolean,
  minSize: number,
): Box {
  const spec = RESIZE_HANDLES.find((h) => h.key === handle)!;
  let x1 = from.x;
  let y1 = from.y;
  let x2 = from.x + from.width;
  let y2 = from.y + from.height;
  if (spec.u === 0) x1 = Math.min(p.x, x2 - minSize);
  if (spec.u === 1) x2 = Math.max(p.x, x1 + minSize);
  if (spec.v === 0) y1 = Math.min(p.y, y2 - minSize);
  if (spec.v === 1) y2 = Math.max(p.y, y1 + minSize);

  if (keepAspect && from.width > 0 && from.height > 0) {
    const corner = spec.u !== 0.5 && spec.v !== 0.5;
    const sxRaw = (x2 - x1) / from.width;
    const syRaw = (y2 - y1) / from.height;
    const s = corner ? Math.max(sxRaw, syRaw) : spec.u === 0.5 ? syRaw : sxRaw;
    const w = from.width * s;
    const h = from.height * s;
    // Anchor: the opposite corner/edge; for edge handles keep the other axis centered.
    if (spec.u === 0) x1 = x2 - w;
    else if (spec.u === 1) x2 = x1 + w;
    else {
      const cx = from.x + from.width / 2;
      x1 = cx - w / 2;
      x2 = cx + w / 2;
    }
    if (spec.v === 0) y1 = y2 - h;
    else if (spec.v === 1) y2 = y1 + h;
    else {
      const cy = from.y + from.height / 2;
      y1 = cy - h / 2;
      y2 = cy + h / 2;
    }
  }
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

/** Parent path id ('0.3.1' -> '0.3'); the root '0' has none. */
export function parentId(id: string): string | null {
  const i = id.lastIndexOf('.');
  return i === -1 ? null : id.slice(0, i);
}

/** Ids from the root's child down to `id`: '0.3.1.2' -> ['0.3', '0.3.1', '0.3.1.2']. */
export function idChain(id: string): string[] {
  const parts = id.split('.');
  const out: string[] = [];
  for (let i = 2; i <= parts.length; i++) out.push(parts.slice(0, i).join('.'));
  return out;
}

/**
 * Which element a click on `hit` (the innermost element under the pointer) selects:
 * - Ctrl/Cmd-click: the innermost element.
 * - Inside the current selection: keep it (so dragging moves the selected group).
 * - Within the current selection's group: the sibling at the same depth.
 * - Otherwise: the top-level element (a direct child of the root <svg>).
 * Double-click then drills into groups one level at a time (see drillDown).
 */
export function chooseSelection(hit: string, selected: string | null, direct: boolean): string {
  if (direct) return hit;
  const chain = idChain(hit);
  if (selected && chain.includes(selected)) return selected;
  const scope = selected ? parentId(selected) : null;
  if (selected && scope && scope !== '0' && hit.startsWith(`${scope}.`)) {
    const depth = selected.split('.').length;
    return chain.find((id) => id.split('.').length === depth) ?? chain[0];
  }
  return chain[0] ?? hit;
}

/** The next element below `selected` on the way to `hit`, or `hit` itself. */
export function drillDown(hit: string, selected: string | null): string {
  const chain = idChain(hit);
  const at = selected ? chain.indexOf(selected) : -1;
  return chain[Math.min(at + 1, chain.length - 1)] ?? hit;
}

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Guide {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Smart guides: shifts a moving box (stage pixels) so one of its left/center/right edges
 * lines up with a target's, and likewise vertically, when within `threshold` pixels.
 */
export function snapMove(
  moving: Rect,
  targets: readonly Rect[],
  threshold: number,
): { dx: number; dy: number; guides: Guide[] } {
  const xs = (r: Rect) => [r.left, (r.left + r.right) / 2, r.right];
  const ys = (r: Rect) => [r.top, (r.top + r.bottom) / 2, r.bottom];

  let bestX: { delta: number; at: number; target: Rect } | null = null;
  let bestY: { delta: number; at: number; target: Rect } | null = null;
  for (const t of targets) {
    for (const mx of xs(moving)) {
      for (const tx of xs(t)) {
        const delta = tx - mx;
        if (Math.abs(delta) <= threshold && (!bestX || Math.abs(delta) < Math.abs(bestX.delta))) {
          bestX = { delta, at: tx, target: t };
        }
      }
    }
    for (const my of ys(moving)) {
      for (const ty of ys(t)) {
        const delta = ty - my;
        if (Math.abs(delta) <= threshold && (!bestY || Math.abs(delta) < Math.abs(bestY.delta))) {
          bestY = { delta, at: ty, target: t };
        }
      }
    }
  }

  const dx = bestX?.delta ?? 0;
  const dy = bestY?.delta ?? 0;
  const guides: Guide[] = [];
  if (bestX) {
    const top = Math.min(moving.top + dy, bestX.target.top);
    const bottom = Math.max(moving.bottom + dy, bestX.target.bottom);
    guides.push({ x1: bestX.at, y1: top, x2: bestX.at, y2: bottom });
  }
  if (bestY) {
    const left = Math.min(moving.left + dx, bestY.target.left);
    const right = Math.max(moving.right + dx, bestY.target.right);
    guides.push({ x1: left, y1: bestY.at, x2: right, y2: bestY.at });
  }
  return { dx, dy, guides };
}
